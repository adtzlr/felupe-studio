import { describe, expect, it } from "vitest";
import type { Command } from "../core/resolved";
import type { Symmetry } from "../core/symmetry";
import {
  boundaryLines,
  boundarySymbols,
  direction,
  emptyPlanes,
  expand,
  loadcaseParts,
  modelSize,
  strokes,
  thinned,
} from "./boundaries";
import { AXIS_COLORS, FADED, VIEW_COLORS } from "./palette";
import fixture from "./boundaries.fixture.json";

type Case = {
  loadcase: Record<string, unknown>;
  boundaries: Record<
    string,
    { points: number[]; components: number[]; value: number }
  >;
};

describe("boundaries of load cases like fem.dof", () => {
  for (const [mesh, data] of Object.entries(fixture) as unknown as [
    string,
    { points: number[]; cases: Case[] },
  ][]) {
    const nodes = [Float64Array.from(data.points)];
    const index = new Map<string, number>();
    for (let p = 0; p < data.points.length; p += 3) {
      index.set(data.points.slice(p, p + 3).join(" "), p / 3);
    }
    for (const { loadcase, boundaries } of data.cases) {
      it(`${mesh}: ${JSON.stringify(loadcase)}`, () => {
        const command = {
          command: "loadcase.add",
          name: "lc",
          ...loadcase,
        } as unknown as Extract<Command, { command: "loadcase.add" }>;
        const symbols = boundarySymbols([command], nodes);
        const byName = new Map(symbols.map((s) => [s.name, s]));
        for (const [key, expected] of Object.entries(boundaries)) {
          const symbol = byName.get(`lc/${key}`);
          if (expected.points.length === 0) {
            expect(symbol).toBeUndefined();
            continue;
          }
          expect(symbol, key).toBeDefined();
          const points: number[] = [];
          for (let p = 0; p < symbol!.points.length; p += 3) {
            points.push(
              index.get([...symbol!.points.subarray(p, p + 3)].join(" "))!,
            );
          }
          expect(
            points.sort((a, b) => a - b),
            key,
          ).toEqual(expected.points);
          expect(symbol!.components, key).toEqual(expected.components);
          // -0 of a move of 0 backwards is 0
          expect(symbol!.values[0] + 0, key).toBe(expected.value + 0);
        }
        // no other boundaries
        expect(
          loadcaseParts(command, nodes)
            .map((p) => p.key)
            .sort(),
        ).toEqual(Object.keys(boundaries).sort());
      });
    }
  }
});

describe("symmetry planes like fem.dof.symmetry (#186)", () => {
  for (const [mesh, data] of Object.entries(fixture) as unknown as [
    string,
    {
      points: number[];
      symmetries: {
        symmetry: Record<string, unknown>;
        boundaries: Case["boundaries"];
      }[];
    },
  ][]) {
    const nodes = [Float64Array.from(data.points)];
    const index = new Map<string, number>();
    for (let p = 0; p < data.points.length; p += 3) {
      index.set(data.points.slice(p, p + 3).join(" "), p / 3);
    }
    for (const { symmetry, boundaries } of data.symmetries) {
      it(`${mesh}: ${JSON.stringify(symmetry)}`, () => {
        const command = {
          command: "symmetry.add",
          name: "sym",
          ...symmetry,
        } as unknown as Command;
        const symbols = boundarySymbols([command], nodes);
        const empty = Object.entries(boundaries)
          .filter(([, b]) => b.points.length === 0)
          .map(
            ([key]) =>
              `${key.slice(3)} = ${(symmetry[key.slice(3)] as number) ?? 0}`,
          );
        expect(emptyPlanes(command as Symmetry, nodes)).toEqual(empty);
        expect(symbols.map((s) => s.name).sort()).toEqual(
          Object.entries(boundaries)
            .filter(([, b]) => b.points.length > 0)
            .map(([key]) => `sym/${key}`)
            .sort(),
        );
        for (const symbol of symbols) {
          const expected = boundaries[symbol.name.slice(4)];
          const points: number[] = [];
          for (let p = 0; p < symbol.points.length; p += 3) {
            points.push(
              index.get([...symbol.points.subarray(p, p + 3)].join(" "))!,
            );
          }
          expect(points.sort((a, b) => a - b)).toEqual(expected.points);
          expect(symbol.components).toEqual(expected.components);
          expect(symbol.values).toEqual([0]);
        }
      });
    }
  }
});

describe("boundary symbols", () => {
  const nodes = [Float64Array.from(fixture.corner.points)];
  const commands = [
    { command: "pointset.add", name: "left", select: { axis: "x", value: 0 } },
    { command: "pointset.add", name: "right", select: { axis: "x", value: 2 } },
    { command: "pointset.add", name: "ids", select: { ids: [0, 1] } },
    {
      command: "boundary.add",
      name: "fixed",
      pointset: "left",
      constrained: ["x", "y", "z"],
    },
    {
      command: "boundary.add",
      name: "move",
      pointset: "right",
      constrained: ["x"],
    },
    {
      command: "boundary.add",
      name: "pulled",
      pointset: "right",
      constrained: ["y", "z"],
      value: 0.1,
    },
    {
      command: "boundary.add",
      name: "by_ids",
      pointset: "ids",
      constrained: ["x"],
    },
    {
      command: "loadcase.add",
      name: "tension",
      type: "uniaxial",
      symmetry: false,
    },
    {
      command: "step.add",
      name: "load",
      ramp: {
        num: 2,
        items: [
          { target: "move", end: 0.5 },
          { target: "tension", end: 0.5 },
        ],
      },
    },
    {
      command: "step.add",
      name: "unload",
      ramp: { num: 2, items: [{ target: "move", end: -0.25 }] },
    },
  ] as unknown as Command[];

  it("has the points, components and final values of the boundaries", () => {
    const symbols = boundarySymbols(commands, nodes);
    const get = (name: string) => symbols.find((s) => s.name === name)!;
    expect(get("fixed")).toMatchObject({
      owner: "fixed",
      components: [0, 1, 2],
      values: [0, 0, 0],
    });
    expect(get("fixed").points.length / 3).toBe(6);
    // the last step that ramps a boundary gives its value
    expect(get("move").values).toEqual([-0.25]);
    expect(get("pulled").values).toEqual([0.1, 0.1]);
    expect(get("tension/move")).toMatchObject({
      owner: "tension",
      values: [0.5],
    });
    // a column of a table (#684): its last row, once the table is read
    const table = [
      ...commands,
      {
        command: "step.add",
        name: "history",
        ramp: {
          table: { file: "history.csv" },
          items: [{ target: "move", column: 2 }],
        },
      },
    ] as unknown as Command[];
    const value = (tables?: Map<string, Map<string, number>>) =>
      boundarySymbols(table, nodes, tables).find((s) => s.name === "move")!
        .values;
    expect(value()).toEqual([-0.25]);
    expect(value(new Map([["history", new Map([["move", 0.75]])]]))).toEqual([
      0.75,
    ]);
    // point sets of point ids are not drawn
    expect(symbols.find((s) => s.name === "by_ids")).toBeUndefined();
    expect(boundarySymbols(commands, [])).toEqual([]);
    // a boundary of a control point is drawn at the control point (#95)
    const control = boundarySymbols(
      [
        ...commands,
        { command: "point.add", name: "c", coordinates: [5, 0.5, 0.5] },
        {
          command: "boundary.add",
          name: "pin",
          pointset: "c",
          constrained: ["x"],
        },
      ] as Command[],
      nodes,
    ).find((s) => s.name === "pin")!;
    expect([...control.points]).toEqual([5, 0.5, 0.5]);
  });

  it("has no components in z in a 2D model (#175)", () => {
    const plate = [Float64Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0])];
    const symbols = (analysis: string, type: string) =>
      boundarySymbols(
        [
          { command: "model.settings", analysis },
          { command: "loadcase.add", name: "lc", type, symmetry: true },
        ] as Command[],
        plate,
      ).map((s) => [s.name, s.components]);
    // the symmetry plane z = 0 has all nodes of a 2D mesh
    expect(symbols("3d", "uniaxial")).toContainEqual(["lc/symz", [2]]);
    expect(symbols("plane-strain", "uniaxial")).toEqual([
      ["lc/symx", [0]],
      ["lc/symy", [1]],
      ["lc/move", [0]],
    ]);
    // the top of a shear has only the component in z (the thickness)
    expect(symbols("axisymmetric", "shear").map(([name]) => name)).toEqual([
      "lc/bottom",
      "lc/compression_bottom",
      "lc/compression_top",
      "lc/move",
    ]);
    // the rotation about z of a rotation point
    const turned = boundarySymbols(
      [
        { command: "model.settings", analysis: "plane-strain" },
        {
          command: "pointset.add",
          name: "end",
          select: { axis: "x", value: 1 },
        },
        { command: "point.add", name: "pin", coordinates: [2, 0.5, 0] },
        { command: "point.add", name: "pivot", coordinates: [2, 0.6, 0] },
        {
          command: "boundary.add",
          name: "turn",
          pointset: "pivot",
          constrained: ["z"],
        },
        {
          command: "boundary.add",
          name: "hold",
          pointset: "pin",
          constrained: ["x", "y", "z"],
        },
        {
          command: "mpc.add",
          name: "glue",
          points: "end",
          center: "pin",
          constrained: ["x", "y"],
          rotation: "pivot",
        },
      ] as Command[],
      plate,
    ).map((s) => [s.name, s.components]);
    expect(turned).toEqual([
      ["turn", [2]],
      ["hold", [0, 1]],
    ]);
  });

  it("draws strokes and directions", () => {
    const symbols = boundarySymbols(commands, nodes);
    const fixed = symbols.find((s) => s.name === "fixed")!;
    const segments = strokes(fixed, 1, 0.2);
    expect(segments.length).toBe(2 * fixed.points.length);
    expect(
      [...segments.subarray(0, 6)].map((v) => Number(v.toFixed(6))),
    ).toEqual([
      fixed.points[0],
      fixed.points[1] - 0.1,
      fixed.points[2],
      fixed.points[0],
      fixed.points[1] + 0.1,
      fixed.points[2],
    ]);
    const pulled = symbols.find((s) => s.name === "pulled")!;
    const d = direction(pulled);
    expect(d[0]).toBe(0);
    expect(d[1]).toBeCloseTo(Math.SQRT1_2);
    expect(direction({ ...pulled, components: [0], values: [-1] })).toEqual([
      -1, 0, 0,
    ]);
    // a value per constrained component (#225): the direction of the sum
    const diagonal = direction({
      ...pulled,
      components: [0, 2],
      values: [0.5, -0.5],
    });
    expect(diagonal[0]).toBeCloseTo(Math.SQRT1_2);
    expect(diagonal[1]).toBe(0);
    expect(diagonal[2]).toBeCloseTo(-Math.SQRT1_2);
    // in the direction of the values, not of their signs
    const steep = direction({ ...pulled, components: [1, 2], values: [5, -2] });
    expect(steep[1]).toBeCloseTo(5 / Math.sqrt(29));
    expect(steep[2]).toBeCloseTo(-2 / Math.sqrt(29));
    // one value for all components, and a list of one per component
    expect(expand(0.5, 2)).toEqual([0.5, 0.5]);
    expect(expand([0.5, -0.1], 2)).toEqual([0.5, -0.1]);
    expect(modelSize(nodes)).toBeCloseTo(Math.sqrt(6));
    const many = new Float64Array(3 * 1000).map((_, i) => i);
    expect(thinned(many).length).toBe(900);
    expect(thinned(many, 2000)).toBe(many);
  });

  it.each(["dark", "light"] as const)(
    "groups the lines by color, hides owners and highlights the selected (%s)",
    (theme) => {
      const view = VIEW_COLORS[theme];
      const symbols = boundarySymbols(commands, nodes);
      const lines = boundaryLines(symbols, { size: 10, colors: view });
      const colors = lines.map((l) => l.color);
      // strokes of fixed components in the colors of the axes (in both themes),
      // arrows in the color of the markers of the theme (#375)
      expect(colors).toEqual(
        expect.arrayContaining([...AXIS_COLORS, view.marker]),
      );
      expect(new Set(colors).size).toBe(colors.length);
      const hidden = boundaryLines(symbols, {
        size: 10,
        hidden: new Set(["fixed", "move", "pulled", "tension"]),
        colors: view,
      });
      expect(hidden).toEqual([]);
      const chosen = boundaryLines(symbols, {
        size: 10,
        hidden: new Set(["move", "pulled", "tension"]),
        selected: "fixed",
        colors: view,
      });
      expect(chosen).toHaveLength(1);
      expect(chosen[0]).toMatchObject({ color: view.highlight, width: 3 });
      // three components at six points, a stroke of two points each
      expect(chosen[0].positions.length).toBe(3 * 6 * 6);
    },
  );

  it("fades the owners that are off in the selected step (#393)", () => {
    const view = VIEW_COLORS.dark;
    const symbols = boundarySymbols(commands, nodes);
    const all = boundaryLines(symbols, { size: 10, colors: view });
    expect(all.every((l) => l.opacity === undefined)).toBe(true);
    const lines = boundaryLines(symbols, {
      size: 10,
      colors: view,
      faded: new Set(["fixed"]),
    });
    // the strokes of the fixed components apart from those of the others
    const faded = lines.filter((l) => l.opacity === FADED);
    expect(faded.map((l) => l.color)).toEqual([...AXIS_COLORS]);
    expect(faded.reduce((n, l) => n + l.positions.length, 0)).toBe(3 * 6 * 6);
    const count = (list: typeof lines) =>
      list.reduce((n, l) => n + l.positions.length, 0);
    expect(count(lines)).toBe(count(all));
  });
});
