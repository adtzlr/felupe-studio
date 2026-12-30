// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Command } from "../core/commands";
import {
  CurvesCache,
  LOADING,
  type MaterialCurves,
} from "../core/materialcurves";
import type { FitResult } from "../core/materialfit";
import { MaterialCurvesCard } from "./MaterialCurvesCard";

afterEach(cleanup);

const commands = [
  {
    command: "model.settings",
    units: { length: "mm", force: "N" },
  } as Command,
  {
    command: "material.add",
    name: "rubber",
    model: "NeoHooke",
    parameters: { mu: 1 },
  } as Command,
  {
    command: "material.add",
    name: "steel",
    model: "LinearElasticLargeStrain",
    parameters: { E: 210000, nu: 0.3 },
  } as Command,
];

const result: MaterialCurves = {
  incompressible: true,
  curves: [
    {
      load_case: "ux",
      label: "Uniaxial",
      stretch: [0.7, 1, 2.5],
      force: [-0.9, 0, 2.3],
    },
    {
      load_case: "ps",
      label: "Planar shear",
      stretch: [1, 2.5],
      force: [0, 2.4],
    },
    { load_case: "bx", label: "Biaxial", error: "Biaxial deformation failed." },
  ],
};

describe("the force-stretch curves of a material (#644)", () => {
  it("show the load cases of a hyperelastic material", async () => {
    const evaluate = vi.fn(async () => result);
    render(
      <MaterialCurvesCard
        name="rubber"
        commands={commands}
        curves={new CurvesCache(evaluate)}
      />,
    );
    expect(screen.getByText("Evaluating…")).toBeTruthy();
    const chart = await screen.findByRole("img");
    expect(chart.getAttribute("aria-label")).toBe(
      "Force per undeformed area N/A [MPa] over the stretch l/L: Uniaxial, Planar shear",
    );
    expect(chart.querySelectorAll("path.curve")).toHaveLength(2);
    expect(screen.getByText("Incompressible")).toBeTruthy();
    const legend = screen.getByRole("list", { name: "Load cases" });
    expect(legend.textContent).toContain(
      "Biaxial: Biaxial deformation failed.",
    );
    expect(evaluate).toHaveBeenCalledWith(commands[1], {
      load_cases: ["ux", "ps", "bx"],
      resolution: "default",
    });
  });

  it("are evaluated for the checked load cases and the resolution (#704)", async () => {
    const evaluate = vi.fn(async () => result);
    const measured = [
      {
        name: "shear",
        load_case: "ps" as const,
        stretch: [1, 2],
        stress: [0, 1],
      },
    ];
    render(
      <MaterialCurvesCard
        name="rubber"
        commands={commands}
        curves={new CurvesCache(evaluate)}
        measured={measured}
      />,
    );
    await screen.findByRole("img");
    const group = screen.getByRole("group", { name: "Load cases" });
    const box = (label: string) =>
      within(group).getByLabelText(label) as HTMLInputElement;
    expect(
      [box("Uniaxial"), box("Planar shear"), box("Biaxial")].map(
        (b) => b.checked,
      ),
    ).toEqual([true, true, true]);
    // without planar shear and its measurement, at the fine resolution
    fireEvent.click(box("Planar shear"));
    fireEvent.click(box("Biaxial"));
    const resolution = screen.getByLabelText("Resolution") as HTMLSelectElement;
    expect(resolution.value).toBe("default");
    fireEvent.change(resolution, { target: { value: "fine" } });
    await waitFor(() =>
      expect(evaluate).toHaveBeenLastCalledWith(commands[1], {
        ranges: { ps: [1, 2] },
        load_cases: ["ux"],
        resolution: "fine",
      }),
    );
    expect(document.querySelectorAll("g.measured circle")).toHaveLength(0);
    // the last load case stays checked
    expect(box("Uniaxial").disabled).toBe(true);
  });

  it("show the measurements of the project as points (ADR 0029)", async () => {
    const evaluate = vi.fn(async () => result);
    const measured = [
      {
        name: "tension",
        load_case: "ux" as const,
        stretch: [1, 2, 3.5],
        stress: [0, 1.5, 3],
      },
    ];
    render(
      <MaterialCurvesCard
        name="rubber"
        commands={commands}
        curves={new CurvesCache(evaluate)}
        measured={measured}
      />,
    );
    const chart = await screen.findByRole("img");
    expect(chart.getAttribute("aria-label")).toContain(
      "Uniaxial, Planar shear, tension",
    );
    const points = chart.querySelectorAll("g.measured.load-case-ux circle");
    expect(points).toHaveLength(3);
    // the stretch 3.5 of the measurement is in the chart
    expect(chart.textContent).toContain("3.5");
    const legend = screen.getByRole("list", { name: "Load cases" });
    expect(legend.textContent).toContain("tension");
    // the curves cover the stretches of the measurements
    expect(evaluate).toHaveBeenCalledWith(commands[1], {
      ranges: { ux: [1, 3.5] },
      load_cases: ["ux", "ps", "bx"],
      resolution: "default",
    });
    // a measurement without its command is not fitted on
    expect(screen.queryByRole("group", { name: "Fit to measurements" })).toBe(
      null,
    );
  });

  it("show the error of the evaluation", async () => {
    const evaluate = vi.fn(async () => {
      throw new Error(
        "Traceback …\nValueError: All stretches must be greater than 0.",
      );
    });
    render(
      <MaterialCurvesCard
        name="rubber"
        commands={commands}
        curves={new CurvesCache(evaluate)}
      />,
    );
    expect(
      await screen.findByText(
        "Curves not evaluated: ValueError: All stretches must be greater than 0.",
      ),
    ).toBeTruthy();
  });

  it("are not shown of other materials or without a runtime", () => {
    const evaluate = vi.fn(async () => result);
    const { container } = render(
      <>
        <MaterialCurvesCard
          name="steel"
          commands={commands}
          curves={new CurvesCache(evaluate)}
        />
        <MaterialCurvesCard name="rubber" commands={commands} />
      </>,
    );
    expect(container.innerHTML).toBe("");
    expect(evaluate).not.toHaveBeenCalled();
  });
});

describe("the curves of a time-dependent material (#683)", () => {
  const viscoelastic = [
    commands[0],
    {
      command: "material.add",
      name: "rubber",
      model: "FiniteStrainViscoelastic",
      parameters: { mu: 1, eta: 10 },
    } as Command,
  ];

  it("are evaluated in the cycles of the chosen loading, without a fit", async () => {
    const evaluate = vi.fn(async () => ({ ...result, loading: LOADING }));
    const measured = [
      {
        name: "tension",
        load_case: "ux" as const,
        stretch: [1, 2],
        stress: [0, 1.5],
        measurement: { command: "measurement.import", name: "tension" },
      },
    ];
    render(
      <MaterialCurvesCard
        name="rubber"
        commands={viscoelastic}
        curves={new CurvesCache(evaluate)}
        measured={measured}
        fit={vi.fn()}
      />,
    );
    await screen.findByRole("img");
    // uniaxial by default
    const options = { ranges: { ux: [1, 2] }, load_cases: ["ux"] };
    expect(evaluate).toHaveBeenCalledWith(viscoelastic[1], {
      ...options,
      loading: LOADING,
      resolution: "default",
    });
    const group = screen.getByRole("group", { name: "Loading" });
    const field = (label: string) =>
      within(group).getByLabelText(label) as HTMLInputElement;
    expect(field("Amplitude").value).toBe("constant");
    expect(field("Min. stretch").value).toBe("0.7");
    expect(field("Max. stretch").value).toBe("2.5");
    expect(field("Stretch rate [1/s]").value).toBe("0.1");
    // a time-dependent material is not fitted
    expect(screen.queryByRole("group", { name: "Fitted parameters" })).toBe(
      null,
    );
    // cycles of increasing amplitudes up to 3 at the stretch rate 2
    fireEvent.change(field("Amplitude"), { target: { value: "increasing" } });
    fireEvent.change(field("Max. stretch"), { target: { value: "3" } });
    fireEvent.change(field("Stretch rate [1/s]"), { target: { value: "2" } });
    const loading = {
      rate: 2,
      amplitude: "increasing",
      minimum: 0.7,
      maximum: 3,
    };
    await waitFor(() =>
      expect(evaluate).toHaveBeenLastCalledWith(viscoelastic[1], {
        ...options,
        loading,
        resolution: "default",
      }),
    );
    // a value that makes no loading is not taken
    const enter = (label: string, value: string) => {
      fireEvent.input(field(label), { target: { value } });
      fireEvent.change(field(label));
    };
    const calls = evaluate.mock.calls.length;
    enter("Stretch rate [1/s]", "0");
    enter("Min. stretch", "1.2");
    enter("Max. stretch", "0.5");
    expect(field("Stretch rate [1/s]").value).toBe("2");
    expect(field("Min. stretch").value).toBe("0.7");
    expect(field("Max. stretch").value).toBe("3");
    expect(evaluate).toHaveBeenCalledTimes(calls);
  });

  it("keep a typed value of the loading while other curves are evaluated", async () => {
    const curves = new CurvesCache(vi.fn(async () => result));
    const card = () => (
      <MaterialCurvesCard
        name="rubber"
        commands={viscoelastic}
        curves={curves}
      />
    );
    const { rerender } = render(card());
    await screen.findByRole("img");
    const rate = screen.getByLabelText("Stretch rate [1/s]");
    fireEvent.input(rate, { target: { value: "2" } });
    rerender(card());
    expect((rate as HTMLInputElement).value).toBe("2");
  });

  it("of a material that is not time-dependent have no loading", async () => {
    render(
      <MaterialCurvesCard
        name="rubber"
        commands={commands}
        curves={new CurvesCache(vi.fn(async () => result))}
      />,
    );
    await screen.findByRole("img");
    expect(screen.queryByRole("group", { name: "Loading" })).toBe(null);
  });
});

describe("the fit of a material on measurements (#646)", () => {
  const fitted = [
    ...commands.slice(0, 1),
    { command: "parameter.add", name: "c01", value: 0.1 } as Command,
    {
      command: "material.add",
      name: "rubber",
      model: "MooneyRivlin",
      parameters: { C10: 0.4, C01: "c01", bulk: 5000 },
    } as Command,
  ];
  const measured = [
    {
      name: "tension",
      load_case: "ux" as const,
      stretch: [1, 2],
      stress: [0, 1.5],
      measurement: { command: "measurement.import", name: "tension" },
    },
    {
      name: "shear",
      load_case: "ps" as const,
      stretch: [1, 1.5],
      stress: [0, 0.8],
      measurement: { command: "measurement.import", name: "shear" },
    },
  ];
  const fitResult: FitResult = {
    values: { C10: 0.5 },
    std: { C10: 0.01 },
    rms: 0.0123,
    relative: false,
    points: { ux: 2, ps: 2 },
    success: true,
    message: "converged",
  };

  const show = (fit = vi.fn(async () => fitResult)) => {
    const evaluate = vi.fn(async () => result);
    const onApply = vi.fn();
    render(
      <MaterialCurvesCard
        name="rubber"
        commands={fitted}
        curves={new CurvesCache(evaluate)}
        measured={measured}
        fit={fit}
        onApply={onApply}
      />,
    );
    return { evaluate, fit, onApply };
  };

  it("fits the checked parameters on the checked measurements", async () => {
    const { evaluate, fit, onApply } = show();
    await screen.findByRole("img");
    const parameters = screen.getByRole("group", { name: "Fitted parameters" });
    const boxes = parameters.querySelectorAll("input");
    // C10 is fitted, C01 of an expression and the bulk modulus are held
    expect([...boxes].map((b) => [b.checked, b.disabled])).toEqual([
      [true, false],
      [false, true],
      [false, false],
    ]);
    fireEvent.click(screen.getByRole("checkbox", { name: /^shear/ }));
    fireEvent.click(screen.getByLabelText("Relative residuals"));
    fireEvent.click(screen.getByRole("button", { name: "Fit parameters" }));
    // the material with the values of its expressions
    expect(fit).toHaveBeenCalledWith(
      expect.objectContaining({
        parameters: { C10: 0.4, C01: 0.1, bulk: 5000 },
      }),
      [measured[0].measurement],
      ["C10"],
      true,
    );
    // the fitted values and the dashed curves of them
    expect(await screen.findByText("0.5")).toBeTruthy();
    expect(
      screen.getByText(/RMS of the residuals 0.0123 MPa of 4 points/),
    ).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelectorAll("path.curve.preview")).toHaveLength(2),
    );
    expect(evaluate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        parameters: { C10: 0.5, C01: 0.1, bulk: 5000 },
      }),
      {
        ranges: { ux: [1, 2], ps: [1, 1.5] },
        load_cases: ["ux", "ps", "bx"],
        resolution: "default",
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    // the command keeps its expressions
    expect(onApply).toHaveBeenCalledWith({
      ...fitted[2],
      parameters: { C10: 0.5, C01: "c01", bulk: 5000 },
    });
    expect(screen.queryByRole("button", { name: "Apply" })).toBe(null);
    expect(document.querySelectorAll("path.curve.preview")).toHaveLength(0);
  });

  it("is not fitted without a parameter, and shows its error", async () => {
    const fit = vi.fn(async (): Promise<FitResult> => {
      throw new Error("Traceback …\nValueError: The measurement is empty.");
    });
    show(fit);
    await screen.findByRole("img");
    const button = screen.getByRole("button", { name: "Fit parameters" });
    fireEvent.click(screen.getByRole("checkbox", { name: "C₁₀" }));
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.title).toBe("Choose at least one parameter to fit.");
    fireEvent.click(button);
    expect(fit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "C₁₀" }));
    fireEvent.click(button);
    expect(
      await screen.findByText(
        "Not fitted: ValueError: The measurement is empty.",
      ),
    ).toBeTruthy();
  });
});
