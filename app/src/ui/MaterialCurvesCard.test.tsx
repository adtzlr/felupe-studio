// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Command } from "../core/commands";
import { CurvesCache, type MaterialCurves } from "../core/materialcurves";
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
    expect(evaluate).toHaveBeenCalledWith(commands[1]);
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
