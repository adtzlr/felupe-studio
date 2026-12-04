import { describe, expect, it } from "vitest";
import { startProgress } from "../core/jobs";
import type { Command } from "../core/resolved";
import type { Finished, ResultView } from "../core/results";
import { widestReadouts } from "./ResultsControls";

/** A job of two steps of 2 and 3 substeps, with a tiny force of round-off. */
const run: Finished = {
  state: "finished",
  progress: { ...startProgress(), plan: { job_1: [2, 3] } },
  results: {
    job_1: {
      substeps: 5,
      time: 0.1,
      x: [0, 0.25, 0.5, 0.75, 1].map((u) => [u, 0, 0]),
      y: [0, -2.381e-10, 12.5, 25, 50].map((f) => [f, 0, 0]),
    },
  },
  commands: [
    { command: "job.add", name: "job_1", steps: ["load", "unload_slowly"] },
  ] as Command[],
};

const view: ResultView = {
  job: "job_1",
  substep: 1,
  quantity: "displacement",
  scale: 1,
  undeformed: false,
  curve: false,
};

describe("widestReadouts (#577)", () => {
  it("takes the longest texts of the readouts over all substeps", () => {
    expect(widestReadouts(run, view)).toEqual({
      step: "unload_slowly: 1 of 3",
      values: "ux = 0.25, Fx = -2.381e-10",
    });
  });

  it("does not depend on the shown substep", () => {
    const widest = widestReadouts(run, view);
    for (let substep = 1; substep <= 5; substep++)
      expect(widestReadouts(run, { ...view, substep })).toEqual(widest);
  });

  it("follows the chosen series of the curve", () => {
    expect(widestReadouts(run, { ...view, curveY: "Fy" }).values).toBe(
      "ux = 0.25, Fy = 0",
    );
  });
});
