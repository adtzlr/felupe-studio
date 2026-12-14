// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";
import fixture from "../../../tests/data/two_sections.json";
import type { Command, CommandList } from "../core/resolved";
import { type JobProgress, startProgress } from "../core/jobs";
import { ModelStore } from "../core/store";
import { JobPanel } from "./JobPanel";

afterEach(cleanup);

const commands = (fixture as CommandList).commands;

/** The lines of the panel of a running job. */
function lines(
  progress: Partial<JobProgress>,
  job: { cutback?: object; maxiter?: number; solver?: object } = {},
) {
  const run = {
    state: "running" as const,
    progress: { ...startProgress(), ...progress },
    commands: commands.map((c) =>
      c.command === "job.add" ? { ...c, ...job } : c,
    ) as Command[],
    live: { jobs: {} },
  };
  render(
    <JobPanel
      run={run}
      store={new ModelStore(fixture as CommandList)}
      onDismiss={() => {}}
    />,
  );
  const panel = screen.getByRole("region", { name: "Job" });
  const texts = [...panel.querySelectorAll(".job-line")].map(
    (line) => line.textContent,
  );
  cleanup();
  return texts;
}

describe("the panel of a running job", () => {
  const substep = {
    jobs: ["job_1"],
    job: "job_1",
    step: 1,
    steps: 1,
    substep: 3,
    substeps: 4,
  };

  it("has the same lines before, during and between the iterations", () => {
    expect(lines({})).toEqual(["Preparing model…", " "]);
    expect(lines(substep)).toEqual(["Step 1 of 1 · substep 3 of 4", " "]);
    expect(lines({ ...substep, iteration: 2, fnorm: 1.5e-7 })).toEqual([
      "Step 1 of 1 · substep 3 of 4",
      "Newton iteration 2 of 16 · residuals 1.50e-7",
    ]);
    // the maximum iterations of the job (#133)
    expect(
      lines({ ...substep, iteration: 2, fnorm: null }, { maxiter: 30 }),
    ).toEqual(["Step 1 of 1 · substep 3 of 4", "Newton iteration 2 of 30"]);
    // the linear solver of the job, if it is not the default (#203)
    expect(
      lines(
        { ...substep, iteration: 1, fnorm: 0.5 },
        { solver: { type: "iterative", method: "cg" } },
      ),
    ).toEqual([
      "Step 1 of 1 · substep 3 of 4",
      "Newton iteration 1 of 16 · residuals 5.00e-1 · cg, rtol 1e-4",
    ]);
  });

  it("has a line for the retries of a cutback from the start", () => {
    expect(lines({}, { cutback: {} })).toEqual([
      "Preparing model…",
      " ",
      "Cutback: no retries",
    ]);
    expect(
      lines(
        { ...substep, failed: ["Step 1, substep 3: NewtonConvergenceError"] },
        { cutback: { factor: 0.25 } },
      ),
    ).toEqual([
      "Step 1 of 1 · substep 3 of 4",
      " ",
      "Cutback: 1 attempt retried with smaller increments",
    ]);
  });
});

describe("the panel of a substep that a cutback recovers (#647)", () => {
  const recovering = {
    jobs: ["job_1"],
    job: "job_1",
    step: 1,
    steps: 1,
    substep: 3,
    substeps: 4,
    done: 2,
    total: 4,
    recovering: {
      load_factor: 0.375,
      increment: 0.015625,
      cutbacks: 5,
      left: 4,
    },
  };

  it("shows the reached load factor of the substep in the bar and its line", () => {
    const run = {
      state: "running" as const,
      progress: { ...startProgress(), ...recovering },
      commands: commands.map((c) =>
        c.command === "job.add" ? { ...c, cutback: {} } : c,
      ) as Command[],
      live: { jobs: {} },
    };
    render(
      <JobPanel
        run={run}
        store={new ModelStore(fixture as CommandList)}
        onDismiss={() => {}}
      />,
    );
    // 2 of 4 substeps converged, the third one at 37.5 %: a gray part of 9.375 %
    const bar = screen.getByRole("progressbar", { name: "Progress" });
    expect(bar.getAttribute("aria-valuenow")).toBe("50");
    const reached = bar.querySelector<HTMLElement>(".reached")!;
    expect(parseFloat(reached.style.width)).toBeCloseTo(9.375);
    const substep = screen.getByRole("progressbar", {
      name: "Progress of the substep",
    });
    expect(substep.getAttribute("aria-valuenow")).toBe("37");
    expect(substep.getAttribute("aria-valuetext")).toBe(
      "Substep 3: 37 %, increment 1/64, 4 left down to the smallest increment",
    );
    const line = substep.closest("p")!;
    expect(line.textContent).toBe("Cutback: 37 %  · increment 1/64");
    expect(line.className).toContain("muted");
    expect(line.title).toBe(
      "Substep 3 is recovered by smaller increments: 5 cutbacks so far, 4 left " +
        "down to the smallest increment.",
    );
  });

  it("warns when at most one cutback is left", () => {
    render(
      <JobPanel
        run={{
          state: "running" as const,
          progress: {
            ...startProgress(),
            ...recovering,
            recovering: {
              load_factor: 0.6,
              increment: 0.003,
              cutbacks: 9,
              left: 0,
            },
          },
          commands: commands.map((c) =>
            c.command === "job.add" ? { ...c, cutback: {} } : c,
          ) as Command[],
          live: { jobs: {} },
        }}
        store={new ModelStore(fixture as CommandList)}
        onDismiss={() => {}}
      />,
    );
    const line = screen
      .getByRole("progressbar", { name: "Progress of the substep" })
      .closest("p")!;
    expect(line.textContent).toBe("Cutback: 60 %  · increment 0.3 %");
    expect(line.className).toContain("warning");
    expect(line.title).toBe(
      "Substep 3 is recovered by smaller increments: 9 cutbacks so far, none " +
        "left down to the smallest increment.",
    );
  });
});

describe("the panel of a finished job", () => {
  /** The panel of a run of the jobs with these results. */
  function finished(roundoff?: number | null) {
    const run = {
      state: "finished" as const,
      progress: startProgress(),
      commands,
      results: {
        job_1: {
          substeps: 5,
          time: 1.5,
          ...(roundoff !== undefined && { roundoff }),
        },
      },
      live: { jobs: {} },
    };
    render(
      <JobPanel
        run={run}
        store={new ModelStore(fixture as CommandList)}
        onDismiss={() => {}}
      />,
    );
    return screen.getByRole("region", { name: "Job" });
  }

  it("has no note of the precision in double precision", () => {
    expect(finished().textContent).not.toContain("precision");
  });

  it("estimates the round-off of a model in single precision (#297)", () => {
    expect(finished(0.0065).textContent).toContain(
      "Single precision: round-off 0.65 % of the reaction forces",
    );
    cleanup();
    expect(screen.queryByRole("note")).toBeNull();
    const panel = finished(0.43);
    const note = screen.getByRole("note");
    expect(panel.contains(note) && note.classList.contains("warning")).toBe(
      true,
    );
    expect(note.textContent).toContain("up to 43 % of the reaction forces");
  });
});
