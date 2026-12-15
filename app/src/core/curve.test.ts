import { describe, expect, it } from "vitest";
import type { Command } from "./resolved";
import {
  axisTicks,
  axisValue,
  curveChoices,
  curveCsv,
  curveQuantities,
  curveOf,
  DEFAULT_CURVE,
  defaultSeries,
  factorOf,
  factorText,
  finitePoints,
  fixedRange,
  hasCurve,
  linePath,
  loadCurves,
  curveSettings,
  withCurveSettings,
  logTicks,
  monotonic,
  nearest,
  niceTicks,
  plotted,
  plottedPoints,
  saveCurves,
  scale,
  selectCurve,
  seriesLabel,
  seriesName,
  seriesOf,
  seriesValues,
} from "./curve";
import { startProgress } from "./jobs";
import type { Finished } from "./results";

const result = {
  substeps: 4,
  time: 1,
  x: [
    [0, 0, 0],
    [0.1, 0.5, 0],
    [0.2, 1, 0],
    [0.3, 1.5, 0],
  ],
  y: [
    [0, 0, 0],
    [1, 0.1, 0],
    [null, 0.2, 0],
    [3, 0.3, 0],
  ],
};

describe("force-displacement curve", () => {
  it("takes the points of a component", () => {
    expect(hasCurve(result)).toBe(true);
    expect(hasCurve({ substeps: 1, time: 0 })).toBe(false);
    expect(hasCurve(undefined)).toBe(false);
    const points = curveOf(result, "ux", "Fx");
    // the substeps count from 0 (#656)
    expect(points[2]).toEqual({ substep: 2, u: 0.2, f: null });
    expect(curveOf(result, "uy", "Fy")[3]).toEqual({
      substep: 3,
      u: 1.5,
      f: 0.3,
    });
    expect(finitePoints(points).map((p) => p.substep)).toEqual([0, 1, 3]);
  });

  it("finds round ticks", () => {
    expect(niceTicks(0, 1)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(niceTicks(0, 0.5011)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6]);
    expect(niceTicks(-3, 7)).toEqual([-4, -2, 0, 2, 4, 6, 8]);
    expect(niceTicks(0, 1234)).toEqual([
      0, 200, 400, 600, 800, 1000, 1200, 1400,
    ]);
    expect(niceTicks(0, 0.3)).toEqual([0, 0.1, 0.2, 0.3]);
    // a range of zero width is widened
    expect(niceTicks(0, 0)).toEqual([-1, -0.5, 0, 0.5, 1]);
    expect(niceTicks(NaN, 1)).toEqual([0, 1]);
  });

  it("draws a path broken at non-finite values", () => {
    const x = scale([0, 1], [0, 100]);
    const y = scale([0, 10], [100, 0]);
    expect(y(5)).toBe(50);
    expect(scale([1, 1], [0, 10])(5)).toBe(0);
    expect(linePath(curveOf(result, "ux", "Fx"), x, y)).toBe(
      "M0.0,100.0L10.0,90.0M30.0,70.0",
    );
    // the nearest finite point to a pixel position
    expect(nearest(curveOf(result, "ux", "Fx"), 19, x)).toBe(1);
    expect(nearest(curveOf(result, "ux", "Fx"), 21, x)).toBe(3);
    expect(nearest([], 0, x)).toBeUndefined();
  });

  it("exports all components as CSV", () => {
    const run: Finished = {
      state: "finished",
      commands: [
        { command: "job.add", name: "job_1", steps: ["load", "hold"] },
      ] as unknown as Command[],
      progress: { ...startProgress(), plan: { job_1: [3, 1] } },
      results: { job_1: result },
    };
    expect(curveCsv(run, "job_1").split("\n")).toEqual([
      "substep,step,u_x,u_y,u_z,F_x,F_y,F_z",
      "0,load,0,0,0,0,0,0",
      "1,load,0.1,0.5,0,1,0.1,0",
      "2,load,0.2,1,0,,0.2,0",
      "3,hold,0.3,1.5,0,3,0.3,0",
      "",
    ]);
    // the clipboard (#500): the same data with tabs, a spreadsheet pastes it into cells
    expect(curveCsv(run, "job_1", undefined, "\t").split("\n")).toEqual([
      "substep\tstep\tu_x\tu_y\tu_z\tF_x\tF_y\tF_z",
      "0\tload\t0\t0\t0\t0\t0\t0",
      "1\tload\t0.1\t0.5\t0\t1\t0.1\t0",
      "2\tload\t0.2\t1\t0\t\t0.2\t0",
      "3\thold\t0.3\t1.5\t0\t3\t0.3\t0",
      "",
    ]);
    // a tab or a line break in the name of a step does not split the cells
    const named: typeof run = {
      ...run,
      commands: [
        { command: "job.add", name: "job_1", steps: ["a\tb", "c\nd"] },
      ] as unknown as Command[],
    };
    expect(curveCsv(named, "job_1", undefined, "\t").split("\n")[1]).toBe(
      "0\ta b\t0\t0\t0\t0\t0\t0",
    );
    // a 2D model has two components (#175)
    const planar = {
      ...result,
      x: result.x.map((x) => x.slice(0, 2)),
      y: result.y.map((y) => y.slice(0, 2)),
    };
    expect(
      curveCsv({ ...run, results: { job_1: planar } }, "job_1").split("\n"),
    ).toEqual([
      "substep,step,u_x,u_y,F_x,F_y",
      "0,load,0,0,0,0",
      "1,load,0.1,0.5,1,0.1",
      "2,load,0.2,1,,0.2",
      "3,hold,0.3,1.5,3,0.3",
      "",
    ]);
    expect(seriesOf(planar)).toEqual(["ux", "uy", "Fx", "Fy", "substep"]);
    expect(seriesOf(result)).toHaveLength(7);
  });

  it("shows the moment over the rotation of a rotation point (#98)", () => {
    const commands = [
      { command: "point.add", name: "turn", coordinates: [4, 0, 0] },
      {
        command: "mpc.add",
        name: "glue",
        points: "right",
        center: "plate",
        constrained: ["x", "y", "z"],
        rotation: "turn",
      },
      {
        command: "boundary.add",
        name: "twist",
        pointset: "turn",
        constrained: ["x"],
      },
      { command: "job.add", name: "job_1", steps: ["load"], curve: "twist" },
      { command: "job.add", name: "job_2", steps: ["load"], curve: "move" },
    ] as unknown as Command[];
    expect(curveQuantities(commands, "job_1")).toMatchObject({
      title: "Moment–rotation",
      u: "φ",
      f: "M",
    });
    expect(curveQuantities(commands, "job_2").title).toBe("Force–displacement");
    const run: Finished = {
      state: "finished",
      commands,
      progress: { ...startProgress(), plan: { job_1: [4] } },
      results: { job_1: result },
    };
    // rotations are always in rad
    expect(curveCsv(run, "job_1").split("\n")[0]).toBe(
      "substep,step,phi_x [rad],phi_y [rad],phi_z [rad],M_x,M_y,M_z",
    );
    // with the units of the model (#132)
    const settings = {
      command: "model.settings",
      name: "settings",
      units: { length: "mm", force: "N" },
    } as Command;
    expect(
      curveCsv({ ...run, commands: [settings, ...commands] }, "job_1"),
    ).toMatch(/^substep,step,phi_x \[rad\],.*,M_z \[N mm\]\n/);
  });

  it("shows a Cartesian constraint in its directions 1, 2 and 3 (#421)", () => {
    const support = {
      command: "cartesian.add",
      name: "support",
      points: "bottom",
      e1: [0, 0, 1],
      constrained: ["3", "2"],
    };
    const commands = [
      support,
      { command: "job.add", name: "job_1", steps: ["load"], curve: "support" },
    ] as unknown as Command[];
    const q = curveQuantities(commands, "job_1");
    expect(q.components).toEqual(["1", "2", "3"]);
    expect(seriesLabel("Fy", q)).toMatchObject({ symbol: "F", component: "2" });
    expect(seriesName("uz", q)).toBe("u3");
    // a support that does not move: its first constrained direction over the
    // substeps, also in the job panel
    expect(defaultSeries(result, q)).toEqual(["substep", "Fy"]);
    // moved by its value or by a ramp: the force over the displacement
    const moved = (changes: object, ramp?: object) =>
      curveQuantities(
        [
          { ...support, ...changes },
          ...(ramp
            ? [
                {
                  command: "step.add",
                  name: "load",
                  ramp: { num: 1, items: [ramp] },
                },
              ]
            : []),
          commands[1],
        ] as unknown as Command[],
        "job_1",
      ).preferred;
    // its first constrained direction that moves (#422)
    expect(moved({ value: [0, 0.1] })).toEqual(["uz", "Fz"]);
    expect(moved({}, { target: "support", end: 0.2 })).toEqual(["uy", "Fy"]);
    expect(moved({}, { target: "other", end: 0.2 })).toEqual(["substep", "Fy"]);
    // the largest displacement of other curves
    expect(defaultSeries(result, curveQuantities(commands, "job_2"))).toEqual([
      "uy",
      "Fy",
    ]);
    const run: Finished = {
      state: "finished",
      commands,
      progress: { ...startProgress(), plan: { job_1: [4] } },
      results: { job_1: result },
    };
    expect(curveCsv(run, "job_1").split("\n")[0]).toBe(
      "substep,step,u_1,u_2,u_3,F_1,F_2,F_3",
    );
  });

  it("shows a cylindrical constraint in its directions r, θ and z (#422)", () => {
    const twist = {
      command: "cylindrical.add",
      name: "twist",
      points: "end",
      axis: [1, 0, 0],
      constrained: ["r", "theta", "z"],
    };
    const commands = [
      twist,
      {
        command: "step.add",
        name: "load",
        ramp: { num: 1, items: [{ target: "twist", end: [0, 0.5, 0] }] },
      },
      { command: "job.add", name: "job_1", steps: ["load"], curve: "twist" },
    ] as unknown as Command[];
    const q = curveQuantities(commands, "job_1");
    expect(q.components).toEqual(["r", "θ", "z"]);
    expect(seriesLabel("Fy", q)).toMatchObject({ symbol: "F", component: "θ" });
    // the force around the axis over the arc length, which the ramp moves
    expect(defaultSeries(result, q)).toEqual(["uy", "Fy"]);
    const run: Finished = {
      state: "finished",
      commands,
      progress: { ...startProgress(), plan: { job_1: [4] } },
      results: { job_1: result },
    };
    expect(curveCsv(run, "job_1").split("\n")[0]).toBe(
      "substep,step,u_r,u_theta,u_z,F_r,F_theta,F_z",
    );
  });

  it("has the units of the model (#132)", () => {
    const commands = [
      {
        command: "model.settings",
        name: "settings",
        units: { length: "m", force: "kN" },
      },
      { command: "job.add", name: "job_1", steps: ["load"], curve: "move" },
    ] as unknown as Command[];
    expect(curveQuantities(commands, "job_1")).toMatchObject({
      uUnit: "m",
      fUnit: "kN",
    });
    expect(curveQuantities(commands.slice(1), "job_1")).toMatchObject({
      uUnit: undefined,
      fUnit: undefined,
    });
    const run: Finished = {
      state: "finished",
      commands,
      progress: { ...startProgress(), plan: { job_1: [4] } },
      results: { job_1: result },
    };
    expect(curveCsv(run, "job_1").split("\n")[0]).toBe(
      "substep,step,u_x [m],u_y [m],u_z [m],F_x [kN],F_y [kN],F_z [kN]",
    );
  });
});

describe("axes of the curve (#197)", () => {
  const q = curveQuantities([], "job_1");

  it("plots any component over any other, or over the substep", () => {
    expect(defaultSeries(result)).toEqual(["uy", "Fy"]);
    // of equal displacements, the one with the largest force (#222)
    const sheared = {
      ...result,
      x: [[40, 0, 40]],
      y: [[3000, 80, -18000]],
    };
    expect(defaultSeries(sheared)).toEqual(["uz", "Fz"]);
    expect(defaultSeries({ ...sheared, y: [[3000, 0, 1]] })).toEqual([
      "ux",
      "Fx",
    ]);
    // the component that changes most, not the largest one of the last substep: a
    // second job moves there and back in x after a first one moved it by 3 in y
    // (the engine mount, FElupe ex07)
    const there = {
      ...result,
      x: [
        [0, 3, 0],
        [8, 3, 0],
        [-8, 3, 0],
        [0, 3, 0],
      ],
      y: [
        [0, 10, 0],
        [40, 12, 0],
        [-40, 9, 0],
        [0, 10, 0],
      ],
    };
    expect(defaultSeries(there)).toEqual(["ux", "Fx"]);
    expect(curveOf(result, "ux", "uy")[3]).toEqual({
      substep: 3,
      u: 0.3,
      f: 1.5,
    });
    expect(curveOf(result, "substep", "Fx").map((p) => p.u)).toEqual([
      0, 1, 2, 3,
    ]);
    expect(curveOf(result, "Fz", "Fx")[2]).toEqual({
      substep: 2,
      u: 0,
      f: null,
    });
    expect(seriesName("uz", q)).toBe("uz");
    expect(seriesName("substep", q)).toBe("Substep");
    expect(seriesLabel("Fy", q)).toMatchObject({
      quantity: "Force",
      symbol: "F",
    });
    // the values of the axes at a substep, without the substep and a missing one
    expect(seriesValues(result, 1, ["ux", "Fx"], q)).toMatchObject([
      { label: { symbol: "u", component: "x" }, value: 0.1 },
      { label: { symbol: "F", component: "x" }, value: 1 },
    ]);
    expect(seriesValues(result, 2, ["substep", "Fx"], q)).toEqual([]);
    expect(seriesValues(result, 1, ["uy", "uy"], q)).toHaveLength(1);
  });

  it("negates values and takes logarithms of absolute values", () => {
    const log = { scale: "log", negate: false } as const;
    expect(plotted(-2, { scale: "linear", negate: true })).toBe(2);
    expect(plotted(-100, log)).toBe(2);
    expect(plotted(0, log)).toBeNull();
    expect(plotted(null, DEFAULT_CURVE.x)).toBeNull();
    const points = plottedPoints(curveOf(result, "ux", "Fx"), {
      x: log,
      y: { scale: "linear", negate: true },
    });
    expect(points[0]).toEqual({ substep: 0, u: null, f: -0 });
    expect(points[3].f).toBe(-3);
  });

  it("multiplies the values by the factor of the axis (#628)", () => {
    const half = { scale: "linear", negate: true, factor: 2 } as const;
    expect(factorOf(half)).toBe(2);
    expect(axisValue(-3, half)).toBe(6);
    expect(plotted(-3, half)).toBe(6);
    expect(plotted(-50, { ...half, scale: "log" })).toBe(2);
    expect(factorText(half)).toBe("2 × ");
    expect(factorText({ ...half, factor: 1 / 3 })).toBe("0.333333 × ");
    // none, zero or not a number is a factor of 1
    for (const factor of [undefined, 0, Number.NaN, Infinity]) {
      const axis = { scale: "linear", negate: false, factor } as const;
      expect(factorOf(axis)).toBe(1);
      expect(factorText(axis)).toBe("");
    }
  });

  it("has ticks of the values, of a fixed range, or of powers of ten", () => {
    expect(axisTicks([0.1, 0.3], DEFAULT_CURVE.x)).toEqual({
      domain: [0, 0.3],
      ticks: [0, 0.1, 0.2, 0.3],
    });
    expect(
      axisTicks([0.1, 0.3], {
        scale: "linear",
        negate: false,
        min: 0.1,
        max: 0.2,
      }),
    ).toEqual({
      domain: [0.1, 0.2],
      ticks: [0.1, 0.12, 0.14, 0.16, 0.18, 0.2],
    });
    expect(logTicks(-2.5, 1.2)).toEqual([-3, -2, -1, 0, 1, 2]);
    expect(logTicks(0, 0)).toEqual([0, 1]);
    expect(logTicks(-20, 0)).toEqual([-20, -16, -12, -8, -4, 0]);
    const log = { scale: "log", negate: false } as const;
    expect(axisTicks([-1, 0.5], log)).toEqual({
      domain: [-1, 1],
      ticks: [-1, 0, 1],
    });
    expect(axisTicks([], log).ticks).toEqual([0, 1]);
    expect(axisTicks([], { ...log, min: 0.01, max: 10 })).toEqual({
      domain: [-2, 1],
      ticks: [-2, -1, 0, 1],
    });
    // a fixed range needs min < max, and positive limits on a log scale
    expect(fixedRange({ ...log, min: 0, max: 10 })).toBeUndefined();
    expect(fixedRange({ ...log, min: 2, max: 1 })).toBeUndefined();
    expect(
      fixedRange({ scale: "linear", negate: false, min: -1, max: 1 }),
    ).toEqual([-1, 1]);
  });

  it("finds the nearest point in the plane if the curve turns back", () => {
    const x = scale([0, 1], [0, 100]);
    const y = scale([0, 1], [100, 0]);
    const loop = [
      { substep: 1, u: 0, f: 0 },
      { substep: 2, u: 1, f: 0 },
      { substep: 3, u: 1, f: 1 },
      { substep: 4, u: 0.1, f: 1 },
    ];
    expect(monotonic(loop)).toBe(false);
    expect(monotonic(curveOf(result, "ux", "Fx"))).toBe(true);
    // at the top left: the last point, not the first one (nearer by x only)
    expect(nearest(loop, 5, x, 5, y)).toBe(3);
    expect(nearest(loop, 5, x)).toBe(0);
  });

  it("keeps the options of the axes in the browser", () => {
    const storage = new Map<string, string>();
    const fake = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
    } as unknown as Storage;
    expect(loadCurves(fake).defaults).toEqual(DEFAULT_CURVE);
    const settings = {
      x: { scale: "log", negate: false, min: 0.1, max: 10 },
      y: { scale: "linear", negate: true, factor: 2 },
    } as const;
    saveCurves({ defaults: settings, curves: {} }, fake);
    expect(loadCurves(fake).defaults).toEqual(settings);
    // a factor of 1, zero or a text is none (#628)
    storage.set(
      "felupe-studio.curve",
      '{"defaults": {"x": {"factor": 1}, "y": {"factor": "2"}}}',
    );
    expect(loadCurves(fake).defaults).toEqual(DEFAULT_CURVE);
    storage.set("felupe-studio.curve", '{"x": {"scale": "cubic", "min": 1}}');
    expect(loadCurves(fake).defaults).toEqual(DEFAULT_CURVE);
    storage.set("felupe-studio.curve", "not json");
    expect(loadCurves(fake)).toEqual({ defaults: DEFAULT_CURVE, curves: {} });
  });

  it("keeps the options per curve by its name (#472)", () => {
    const storage = new Map<string, string>();
    const fake = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
    } as unknown as Storage;
    const log = {
      ...DEFAULT_CURVE,
      y: { scale: "log", negate: true },
    } as const;
    // the options of before are the defaults of the curves without their own
    storage.set("felupe-studio.curve", JSON.stringify(DEFAULT_CURVE));
    let store = loadCurves(fake);
    store = withCurveSettings(store, "plate", log);
    saveCurves(store, fake);
    store = loadCurves(fake);
    expect(curveSettings(store, "plate")).toEqual(log);
    expect(curveSettings(store, "move")).toEqual(DEFAULT_CURVE);
    expect(curveSettings(store, "constructor")).toEqual(DEFAULT_CURVE);
  });
});

describe("the curves of the control points (#472)", () => {
  const plate = {
    x: [
      [0, 0, 0],
      [0.5, 0, 0],
    ],
    y: [
      [0, 0, 0],
      [8, 0, 0],
    ],
  };
  const turn = {
    x: [
      [0, 0, 0],
      [0, 0, 0.2],
    ],
    y: [
      [0, 0, 0],
      [0, 0, 3],
    ],
    rotation: true,
  };
  const load = {
    x: [
      [0, 0, 0],
      [0, 0, -0.4],
    ],
    y: [
      [0, 0, 0],
      [0, 0, 0],
    ],
  };
  const commands = [
    { command: "job.add", name: "job_1", steps: ["s"], curve: "move" },
  ] as Command[];
  const points = { substeps: 2, time: 1, points: { plate, turn, load } };
  const both = { ...result, points: points.points };

  it("takes the curve boundary by default, else the first control point", () => {
    expect(selectCurve(both)?.point).toBeUndefined();
    expect(selectCurve(both)?.result).toBe(both);
    expect(selectCurve(points)?.point).toBe("plate");
    expect(selectCurve(points)?.result.x).toEqual(plate.x);
    expect(selectCurve(both, "turn")?.point).toBe("turn");
    // an unknown control point is the default
    expect(selectCurve(both, "nothing")?.point).toBeUndefined();
    expect(selectCurve({ substeps: 1, time: 0 })).toBeUndefined();
    expect(selectCurve(undefined)).toBeUndefined();
  });

  it("has a curve with control points only", () => {
    expect(hasCurve(points)).toBe(true);
    expect(hasCurve({ substeps: 1, time: 0, points: {} })).toBe(false);
  });

  it("lists the curves to choose from", () => {
    expect(curveChoices(commands, "job_1", both)).toEqual([
      { value: "", label: "move" },
      { value: "plate", label: "plate" },
      { value: "turn", label: "turn" },
      { value: "load", label: "load (displacement only)" },
    ]);
    // a job without a curve boundary has the control points only
    expect(curveChoices(commands, "job_1", points).map((c) => c.value)).toEqual(
      ["plate", "turn", "load"],
    );
  });

  it("lists the bodies of a contact between bodies (#494)", () => {
    const body = { ...plate, body: true };
    const bodies = { ...both, points: { plate, rubber: body } };
    expect(curveChoices(commands, "job_1", bodies)).toEqual([
      { value: "", label: "move" },
      { value: "plate", label: "plate" },
      { value: "rubber", label: "rubber (body)" },
    ]);
    expect(selectCurve(bodies, "rubber")?.point).toBe("rubber");
    expect(selectCurve(bodies, "rubber")?.result.x).toEqual(plate.x);
    expect(selectCurve(bodies, "rubber")?.rotation).toBe(false);
  });

  it("shows the force, the moment or the displacement of a point", () => {
    const force = curveQuantities(commands, "job_1", selectCurve(points));
    expect(force.title).toBe("Force–displacement");
    const moment = curveQuantities(
      commands,
      "job_1",
      selectCurve(points, "turn"),
    );
    expect(moment.title).toBe("Moment–rotation");
    const selected = selectCurve(points, "load");
    const free = curveQuantities(commands, "job_1", selected);
    expect(defaultSeries(selected!.result, free)).toEqual(["substep", "uz"]);
    expect(defaultSeries(selectCurve(points)!.result, force)).toEqual([
      "ux",
      "Fx",
    ]);
  });

  it("exports the chosen curve as CSV", () => {
    const run: Finished = {
      state: "finished",
      commands,
      progress: { ...startProgress(), plan: { job_1: [2] } },
      results: { job_1: both },
    };
    expect(curveCsv(run, "job_1", "turn").split("\n")[0]).toBe(
      "substep,step,phi_x [rad],phi_y [rad],phi_z [rad],M_x,M_y,M_z",
    );
    expect(curveCsv(run, "job_1", "plate").split("\n")[2]).toMatch(
      /^1,.*,0\.5,0,0,8,0,0$/,
    );
    expect(curveCsv(run, "job_1").split("\n")[0]).toBe(
      "substep,step,u_x,u_y,u_z,F_x,F_y,F_z",
    );
  });
});
