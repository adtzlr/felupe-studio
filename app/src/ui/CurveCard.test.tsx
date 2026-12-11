// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/preact";
import { useState } from "preact/hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Command } from "../core/resolved";
import { startProgress } from "../core/jobs";
import type { Finished, ResultView } from "../core/results";
import { curveCsv } from "../core/curve";
import { CurveCard } from "./CurveCard";

// a compression test: negative displacements and forces in z
const run: Finished = {
  state: "finished",
  commands: [
    {
      command: "job.add",
      name: "job_1",
      steps: ["step_1"],
      curve: "move",
    } as Command,
  ],
  progress: { ...startProgress(), plan: { job_1: [4] } },
  results: {
    job_1: {
      substeps: 4,
      time: 1,
      x: [
        [0, 0, 0],
        [0.01, 0, -0.1],
        [0.02, 0, -1],
        [0.03, 0, -10],
      ],
      y: [
        [0, 0, 0],
        [0, 0, -0.5],
        [0, 0, -5],
        [0, 0, -50],
      ],
    },
  },
};

function Card({ initial }: { initial?: Partial<ResultView> }) {
  const [view, setView] = useState<ResultView>({
    job: "job_1",
    substep: 4,
    quantity: "displacement",
    scale: 1,
    undeformed: true,
    curve: true,
    ...initial,
  });
  return (
    <CurveCard run={run} view={view} onChange={setView} saveFile={vi.fn()} />
  );
}

const card = () =>
  screen.getByRole("region", { name: "Force-displacement curve" });
const ticks = (axis: "x" | "y") =>
  [...card().querySelectorAll(".ticks text:not(.axis-label)")]
    .filter((t) =>
      axis === "x"
        ? t.getAttribute("text-anchor") === "middle"
        : t.getAttribute("text-anchor") === "end",
    )
    .map((t) => t.textContent);
const labels = () =>
  [...card().querySelectorAll(".axis-label")].map((l) => l.textContent);

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe("the axes of the curve card (#197)", () => {
  it("plots the largest component by default, any other on request", () => {
    render(<Card />);
    expect(card().textContent).toContain("Force–displacement · move");
    expect(labels()).toEqual(["Displacement uz", "Force Fz"]);
    const x = within(card()).getByLabelText(
      "Horizontal axis",
    ) as HTMLSelectElement;
    expect(x.value).toBe("uz");
    expect([...x.options].map((o) => o.textContent)).toEqual([
      "ux",
      "uy",
      "uz",
      "Fx",
      "Fy",
      "Fz",
      "Substep",
    ]);
    fireEvent.change(x, { target: { value: "ux" } });
    fireEvent.change(within(card()).getByLabelText("Vertical axis"), {
      target: { value: "uz" },
    });
    expect(card().textContent).toContain("Displacement–displacement");
    expect(labels()).toEqual(["Displacement ux", "Displacement uz"]);
  });

  it("negates values, uses log scales and fixed ranges, and keeps them", () => {
    const { unmount } = render(<Card />);
    fireEvent.click(
      within(card()).getByRole("button", { name: "Curve settings" }),
    );
    const popover = screen.getByRole("dialog", { name: "Curve settings" });
    const [horizontal, vertical] = within(popover).getAllByRole("group");
    expect(horizontal.textContent).toContain("Horizontal axis · uz");
    // a compression as positive values, on log scales
    fireEvent.click(within(horizontal).getByLabelText("Negate"));
    fireEvent.click(within(vertical).getByLabelText("Negate"));
    expect(labels()).toEqual(["Displacement −uz", "Force −Fz"]);
    expect(ticks("y").at(-1)).toBe("50");
    fireEvent.click(within(horizontal).getByLabelText("Log"));
    fireEvent.click(within(vertical).getByLabelText("Log"));
    expect(labels()).toEqual(["Displacement −uz (log)", "Force −Fz (log)"]);
    expect(ticks("x")).toEqual(["0.1", "1", "10"]);
    expect(ticks("y")).toEqual(["0.1", "1", "10", "100"]);
    // the zero of the first substep is left out
    expect(card().textContent).toContain("zeros are left out");
    // a fixed range starts with the shown one
    fireEvent.click(within(vertical).getByLabelText("Fixed range"));
    const min = within(vertical).getByLabelText("Min") as HTMLInputElement;
    const max = within(vertical).getByLabelText("Max") as HTMLInputElement;
    expect([min.value, max.value]).toEqual(["0.1", "100"]);
    fireEvent.input(min, { target: { value: "1" } });
    fireEvent.input(max, { target: { value: "10" } });
    expect(ticks("y")).toEqual(["1", "10"]);
    // a log scale needs positive limits
    fireEvent.input(min, { target: { value: "0" } });
    expect(within(vertical).getByText(/limits are positive/)).toBeTruthy();
    expect(ticks("y")).toEqual(["0.1", "1", "10", "100"]);
    // the table has the negated values
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(within(card()).getByRole("button", { name: "Table" }));
    const rows = within(card()).getAllByRole("row");
    expect(rows[0].textContent).toBe("Substep−uz−Fz");
    expect(rows[4].textContent).toBe("41050");
    // kept in the browser
    unmount();
    render(<Card />);
    expect(labels()).toEqual(["Displacement −uz (log)", "Force −Fz (log)"]);
    const button = within(card()).getByRole("button", {
      name: "Curve settings",
    });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Curve settings" })).getByRole(
        "button",
        { name: "Defaults" },
      ),
    );
    expect(labels()).toEqual(["Displacement uz", "Force Fz"]);
  });

  it("multiplies the values of an axis by its factor, and keeps it (#628)", () => {
    const { unmount } = render(<Card />);
    fireEvent.click(
      within(card()).getByRole("button", { name: "Curve settings" }),
    );
    const popover = screen.getByRole("dialog", { name: "Curve settings" });
    const vertical = within(popover).getAllByRole("group")[1];
    const factor = within(vertical).getByLabelText(
      "Factor",
    ) as HTMLInputElement;
    expect(factor.placeholder).toBe("1");
    // twice the force of a half model, negated: a compression as positive values
    fireEvent.input(factor, { target: { value: "2" } });
    fireEvent.click(within(vertical).getByLabelText("Negate"));
    expect(labels()).toEqual(["Displacement uz", "2 × Force −Fz"]);
    expect(ticks("y").at(-1)).toBe("100");
    // a factor of zero or a text is an error of the field, the factor stays
    fireEvent.input(factor, { target: { value: "0" } });
    expect(
      within(vertical).getByText("A number other than zero."),
    ).toBeTruthy();
    expect(labels()).toEqual(["Displacement uz", "2 × Force −Fz"]);
    fireEvent.input(factor, { target: { value: "2" } });
    // a fixed range is of the scaled values, and off it keeps the factor
    fireEvent.click(within(vertical).getByLabelText("Fixed range"));
    expect(
      (within(vertical).getByLabelText("Max") as HTMLInputElement).value,
    ).toBe("100");
    fireEvent.click(within(vertical).getByLabelText("Fixed range"));
    expect(labels()).toEqual(["Displacement uz", "2 × Force −Fz"]);
    // the table and the hover have the scaled values
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(within(card()).getByRole("button", { name: "Table" }));
    const rows = within(card()).getAllByRole("row");
    expect(rows[0].textContent).toBe("Substepuz2 × −Fz");
    expect(rows[4].textContent).toBe("4-10100");
    fireEvent.click(within(card()).getByRole("button", { name: "Table" }));
    const svg = within(card()).getByRole("img");
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 336, height: 200 }) as DOMRect;
    fireEvent.pointerMove(svg, { clientX: 20, clientY: 20 });
    expect(card().querySelector(".curve-tooltip")!.textContent).toContain(
      "2 × −Fz = 100",
    );
    // kept in the browser; 1 or an empty field is no factor
    unmount();
    render(<Card />);
    expect(labels()).toEqual(["Displacement uz", "2 × Force −Fz"]);
    fireEvent.click(
      within(card()).getByRole("button", { name: "Curve settings" }),
    );
    const again = within(
      screen.getByRole("dialog", { name: "Curve settings" }),
    ).getAllByRole("group")[1];
    fireEvent.input(within(again).getByLabelText("Factor"), {
      target: { value: "" },
    });
    expect(labels()).toEqual(["Displacement uz", "Force −Fz"]);
  });

  it("shows the values of both axes when hovering", () => {
    render(<Card initial={{ curveX: "substep", curveY: "Fz" }} />);
    const svg = within(card()).getByRole("img");
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 336, height: 200 }) as DOMRect;
    // the last substep at the right
    fireEvent.pointerMove(svg, { clientX: 320, clientY: 100 });
    const tooltip = card().querySelector(".curve-tooltip")!;
    expect(tooltip.textContent).toContain("Fz = -50");
    expect(tooltip.textContent).toContain("Substep 4 · step_1");
    expect(tooltip.textContent).not.toContain("uz");
  });
});

describe("the curve of a control point (#472)", () => {
  const points = {
    plate: {
      x: [
        [0, 0, 0],
        [0.5, 0, 0],
      ],
      y: [
        [0, 0, 0],
        [8, 0, 0],
      ],
    },
  };
  const shown: ResultView = {
    job: "job_1",
    substep: 2,
    quantity: "displacement",
    scale: 1,
    undeformed: true,
    curve: true,
  };
  const withPoints: Finished = {
    ...run,
    results: { job_1: { ...run.results.job_1, points } },
  };

  function Choice({ saved }: { saved: (name: string, text: string) => void }) {
    const [view, setView] = useState<ResultView>(shown);
    return (
      <CurveCard
        run={withPoints}
        view={view}
        onChange={setView}
        saveFile={saved}
      />
    );
  }

  it("is chosen in the curve card, also for the CSV", () => {
    const saved = vi.fn();
    render(<Choice saved={saved} />);
    const choice = within(card()).getByLabelText("Curve of");
    expect(
      [...(choice as HTMLSelectElement).options].map((o) => o.text),
    ).toEqual(["move", "plate"]);
    fireEvent.click(within(card()).getByRole("button", { name: "CSV" }));
    expect(saved.mock.calls[0][0]).toBe("job_1.csv");
    fireEvent.change(choice, { target: { value: "plate" } });
    expect(within(card()).getByRole("heading").textContent).toContain("plate");
    fireEvent.click(within(card()).getByRole("button", { name: "CSV" }));
    expect(saved.mock.calls[1][0]).toBe("job_1_plate.csv");
    expect(saved.mock.calls[1][1]).toContain("\n2,");
  });

  it("has the full name of the curve in the title of the select and of the heading (#511)", () => {
    render(<Choice saved={vi.fn()} />);
    const choice = within(card()).getByLabelText("Curve of");
    expect(choice.getAttribute("title")).toBe("move");
    fireEvent.change(choice, { target: { value: "plate" } });
    expect(choice.getAttribute("title")).toBe("plate");
    expect(within(card()).getByRole("heading").getAttribute("title")).toContain(
      "plate",
    );
  });

  it("is the only curve of a job without a curve boundary: no other choice", () => {
    const only: Finished = {
      ...run,
      results: { job_1: { substeps: 2, time: 1, points } },
    };
    render(
      <CurveCard
        run={only}
        view={shown}
        onChange={vi.fn()}
        saveFile={vi.fn()}
      />,
    );
    const choice = within(card()).getByLabelText("Curve of");
    expect((choice as HTMLSelectElement).disabled).toBe(true);
    expect(within(card()).getByRole("heading").textContent).toContain("plate");
  });

  it("keeps the options of the axes per curve", () => {
    render(<Choice saved={vi.fn()} />);
    const negate = () => {
      fireEvent.click(
        within(card()).getByRole("button", { name: "Curve settings" }),
      );
      const [horizontal] = within(
        screen.getByRole("dialog", { name: "Curve settings" }),
      ).getAllByRole("group");
      fireEvent.click(within(horizontal).getByLabelText("Negate"));
      fireEvent.keyDown(document, { key: "Escape" });
    };
    // negated for the curve boundary 'move' only
    negate();
    expect(labels()[0]).toBe("Displacement −uz");
    fireEvent.change(within(card()).getByLabelText("Curve of"), {
      target: { value: "plate" },
    });
    expect(labels()[0]).toBe("Displacement ux");
    fireEvent.change(within(card()).getByLabelText("Curve of"), {
      target: { value: "" },
    });
    expect(labels()[0]).toBe("Displacement −uz");
  });

  it("shows the choice without a control point, disabled", () => {
    render(<Card />);
    const choice = within(card()).getByLabelText(
      "Curve of",
    ) as HTMLSelectElement;
    expect(choice.disabled).toBe(true);
    expect([...choice.options].map((o) => o.text)).toEqual(["move"]);
  });
});

describe("the copy of the curve to the clipboard (#500)", () => {
  const clipboard = (writeText: (text: string) => Promise<void>) =>
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

  it("copies the data of the CSV with tabs", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    clipboard(writeText);
    const saved = vi.fn();
    render(
      <CurveCard
        run={run}
        view={shown()}
        onChange={vi.fn()}
        saveFile={saved}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy the curve" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const text = writeText.mock.calls[0][0];
    expect(text).toBe(curveCsv(run, "job_1", undefined, "\t"));
    expect(text.split("\n")[0]).toBe(
      "substep\tstep\tu_x\tu_y\tu_z\tF_x\tF_y\tF_z",
    );
    // the same data as the file, with another separator
    fireEvent.click(screen.getByRole("button", { name: "CSV" }));
    expect(saved.mock.calls[0][1].replaceAll(",", "\t")).toBe(text);
    // the symbol shows that it was copied
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Copied the curve"),
    );
  });

  it("copies the curve of the chosen control point", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    clipboard(writeText);
    const points = {
      plate: {
        x: [
          [0, 0, 0],
          [0.5, 0, 0],
        ],
        y: [
          [0, 0, 0],
          [8, 0, 0],
        ],
      },
    };
    const withPoints: Finished = {
      ...run,
      results: { job_1: { ...run.results.job_1, points } },
    };
    render(
      <CurveCard
        run={withPoints}
        view={{ ...shown(), curveOf: "plate" }}
        onChange={vi.fn()}
        saveFile={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy the curve" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText.mock.calls[0][0]).toBe(
      curveCsv(withPoints, "job_1", "plate", "\t"),
    );
  });

  it("says that the clipboard is not available", async () => {
    clipboard(async () => {
      throw new Error("denied");
    });
    render(
      <CurveCard
        run={run}
        view={shown()}
        onChange={vi.fn()}
        saveFile={vi.fn()}
      />,
    );
    const button = screen.getByRole("button", { name: "Copy the curve" });
    fireEvent.click(button);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "The clipboard is not available here",
      ),
    );
    expect(button.getAttribute("title")).toBe(
      "The clipboard is not available here",
    );
  });
});

function shown(): ResultView {
  return {
    job: "job_1",
    substep: 4,
    quantity: "displacement",
    scale: 1,
    undeformed: true,
    curve: true,
  };
}
