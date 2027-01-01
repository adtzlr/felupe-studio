// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CONTOUR } from "../core/contour";
import { REPORT_MODEL, REPORT_RATIO } from "../viewer/reportView";
import type { Picture } from "../viewer/snapshot";
import type { Capture, Shown } from "../viewer/viewer";
import {
  modelCaption,
  type PictureHost,
  pictureLayout,
  REPORT_METHOD,
  reportViews,
  resultCaption,
  resultShots,
  stepEnds,
  takePictures,
} from "./reportPictures";

describe("the pictures of a report (#631)", () => {
  it("takes the results at the end of every step", () => {
    // counted from 0
    expect(stepEnds([6, 6, 6, 3, 6], 27)).toEqual([5, 11, 17, 20, 26]);
    // a job that did not run again, or results of a file: the last substep
    expect(stepEnds(undefined, 7)).toEqual([6]);
    expect(stepEnds([6], 7)).toEqual([6]);
    expect(stepEnds(undefined, 0)).toEqual([]);
  });

  it("takes the quantities that the results have, per step", () => {
    const shots = resultShots([
      {
        name: "cycle",
        steps: ["load", "unload"],
        plan: [6, 6],
        substeps: 12,
        quantities: ["displacement", "strain_max", "stress_mises"],
      },
    ]);
    expect(shots.map((s) => [s.step, s.substep, s.quantity])).toEqual([
      ["load", 5, "displacement"],
      ["load", 5, "strain_max"],
      ["load", 5, "stress_mises"],
      ["unload", 11, "displacement"],
      ["unload", 11, "strain_max"],
      ["unload", 11, "stress_mises"],
    ]);
    expect(resultCaption(shots[2], "iso")).toBe(
      "cycle · step 1 load (substep 5) · Von Mises stress · 3D",
    );
    expect(modelCaption("xz")).toBe("Model · XZ");
  });

  it("has the views of the camera, only XY of a planar model", () => {
    expect(reportViews(false)).toEqual(["xy", "xz", "yz", "iso"]);
    expect(reportViews(true)).toEqual(["xy"]);
  });

  it("sets the overlays in a row below the model, in the same width", () => {
    const width = REPORT_MODEL.width * REPORT_RATIO;
    const triad = { width: 60, height: 60 };
    const bar = { width: 300, height: 40 };
    const layout = pictureLayout({ width: 400, height: 300 }, [triad, bar]);
    expect(layout.width).toBe(width);
    expect(layout.model).toEqual({ x: (width - 400) / 2, y: 10 });
    expect(layout.height).toBe(10 + 300 + 10 + 60);
    // the row is centered, with a gap of 40
    expect(layout.row).toEqual([
      { x: (width - 400) / 2, y: 320 },
      { x: (width - 400) / 2 + 100, y: 330 },
    ]);
    // only wider parts widen the picture
    expect(pictureLayout({ width: 2000, height: 300 }, []).width).toBe(2000);
  });
});

/** A view that shows what it is told, drawn at once. */
function fakeHost(planar = false) {
  const shown: Shown = { ready: true };
  const capture = (label: string): Capture => ({
    from: vi.fn(async () => ({ label }) as unknown as Picture),
    shown: () => shown,
  });
  const calls: string[] = [];
  const host: PictureHost = {
    model: capture("model"),
    results: capture("results"),
    planar,
    shots: resultShots([
      {
        name: "job",
        steps: ["load", "unload"],
        plan: [2, 2],
        substeps: 4,
        quantities: ["displacement", "stress_mises"],
      },
    ]),
    showModel: () => calls.push("model"),
    showResults: (view) => {
      calls.push(`${view.job}/${view.substep}/${view.quantity}`);
      Object.assign(shown, view);
    },
    contour: DEFAULT_CONTOUR,
    setContour: (contour) => {
      calls.push(`values ${contour.values}`);
      shown.method = contour.values;
    },
    borrowTheme: (theme) => calls.push(`theme ${theme ?? "chosen"}`),
    restore: () => calls.push("restore"),
    progress: vi.fn(),
    cancelled: () => false,
    timeout: 1000,
  };
  return { host, calls };
}

describe("taking the pictures of a report (#631)", () => {
  it("drives the views in the light theme and shows them as before", async () => {
    const { host, calls } = fakeHost();
    const compose = vi.fn(
      (p: Picture) => (p as unknown as { label: string }).label,
    );
    const taken = await takePictures(host, compose);
    expect(calls).toEqual([
      "theme light",
      "model",
      `values ${REPORT_METHOD}`,
      "job/1/displacement",
      "job/1/stress_mises",
      "job/3/displacement",
      "job/3/stress_mises",
      `values ${DEFAULT_CONTOUR.values}`,
      "theme chosen",
      "restore",
    ]);
    expect(taken.taken).toBe(20);
    expect(taken.total).toBe(20);
    expect(taken.model.map((p) => p.caption)).toEqual([
      "Model · XY",
      "Model · XZ",
      "Model · YZ",
      "Model · 3D",
    ]);
    expect(taken.pictures.job).toHaveLength(16);
    expect(taken.pictures.job[0]).toEqual({
      src: "results",
      caption: "job · step 1 load (substep 1) · Displacement (magnitude) · XY",
    });
    expect(host.progress).toHaveBeenLastCalledWith(20, 20);
  });

  it("takes a view again until it is drawn", async () => {
    const { host } = fakeHost(true);
    let attempts = 0;
    const compose = () => (++attempts < 3 ? undefined : "drawn");
    const taken = await takePictures({ ...host, shots: [] }, compose);
    expect(attempts).toBe(3);
    expect(taken.model).toEqual([{ src: "drawn", caption: "Model · XY" }]);
  });

  it("stops when the user stops, and shows the views as before", async () => {
    const { host, calls } = fakeHost();
    let count = 0;
    const taken = await takePictures(
      { ...host, cancelled: () => count >= 6 },
      () => `picture ${++count}`,
    );
    expect(taken.taken).toBe(6);
    expect(taken.total).toBe(20);
    expect(calls.slice(-2)).toEqual(["theme chosen", "restore"]);
  });

  it("has no pictures of a model without a view", async () => {
    const { host } = fakeHost();
    const taken = await takePictures(
      {
        ...host,
        shots: [],
        model: { shown: () => ({ ready: false }) },
        timeout: 100,
      },
      () => "x",
    );
    expect(taken).toMatchObject({ model: [], taken: 0, total: 0 });
  });
});
