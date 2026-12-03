import { describe, expect, it } from "vitest";
import type { Command, PointSetAdd } from "../core/resolved";
import type { MeshSurface } from "../worker/protocol";
import {
  boundOf,
  centerOf,
  controlName,
  exactNode,
  missingPoints,
  nodesName,
  outerPoints,
  outlined,
  planeName,
  planeSelect,
  selectedPoints,
  selectsNothing,
  tolerance,
} from "./pointsets";

// nodes of two meshes sharing the points at x = 1
const left = Float64Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]);
const right = Float64Array.from([1, 0, 0, 2, 0, 0, 1, 1, 0, 2, 1, 0]);

describe("point sets", () => {
  it("select the nodes of a coordinate without duplicates", () => {
    const points = selectedPoints({ axis: "x", value: 1 }, [left, right]);
    expect([...points]).toEqual([1, 0, 0, 1, 1, 0]);
    expect(selectedPoints({ ids: [0, 1] }, [left])).toHaveLength(0);
  });

  it("select the nodes at a bound of the meshes (#181)", () => {
    const select = (bound: "min" | "max", axis: "x" | "y") => [
      ...selectedPoints({ bound, axis }, [left, right]),
    ];
    expect(select("max", "x")).toEqual([2, 0, 0, 2, 1, 0]);
    expect(select("min", "x")).toEqual([0, 0, 0, 0, 1, 0]);
    expect(select("max", "y")).toEqual([0, 1, 0, 1, 1, 0, 2, 1, 0]);
    // without meshes nothing
    expect(selectedPoints({ bound: "max", axis: "x" }, [])).toHaveLength(0);
  });

  it("select the points on the outer surface (#222)", () => {
    // a square of two triangles in the xy-plane with a point inside (0.5, 0.5),
    // which is a point of the surface but not of the mesh (a subdivided face)
    const square: MeshSurface = {
      positions: Float32Array.from([
        0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0.5, 0.5, 0, 0.5, 0, 0,
      ]),
      triangles: Uint32Array.from([
        0, 5, 4, 5, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4,
      ]),
      edges: new Uint32Array(),
      owners: new Uint32Array(5),
      isNode: Uint8Array.from([1, 1, 1, 1, 0, 1]),
      cells: 1,
    };
    // a 3D surface: all of its nodes; a 2D model: the nodes of the outline
    expect(outerPoints([square], false)[0]).toHaveLength(15);
    const [outline] = outerPoints([square], true);
    expect(outline).toHaveLength(15);
    // the inner point of a 2D cell with a bubble is not on the outline
    const bubble = { ...square, isNode: Uint8Array.from([1, 1, 1, 1, 1, 1]) };
    expect(outerPoints([bubble], false)[0]).toHaveLength(18);
    expect(outerPoints([bubble], true)[0]).toHaveLength(15);
    // the points of a point set on the surface, without duplicates
    const twice = outerPoints([square, square], false);
    expect(selectedPoints({ surface: true }, [left], twice)).toHaveLength(15);
    expect(selectedPoints({ surface: true }, [left])).toHaveLength(0);
    // no warning without points: the surfaces are not the nodes
    expect(selectsNothing({ surface: true }, [left])).toBe(false);
  });

  it("select the nodes of a section (#241)", () => {
    const nodes = Float64Array.from([0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 0]);
    const ofSection = (name: string) => (name === "metal" ? nodes : undefined);
    // without duplicates; of an unknown section none
    const select = { section: "metal" };
    expect([...selectedPoints(select, [], [], ofSection)]).toEqual([
      0, 0, 0, 1, 0, 0, 1, 1, 0,
    ]);
    expect(selectedPoints({ section: "air" }, [], [], ofSection)).toHaveLength(
      0,
    );
    expect(selectsNothing(select, [nodes])).toBe(false);
  });

  it("select the nodes on a cylinder (#181)", () => {
    // a ring of 8 nodes of radius 2 about x through (5, 1, -1), and its center
    const ring = Float64Array.from(
      [...Array(8).keys(), "center"].flatMap((i) =>
        i === "center"
          ? [5, 1, -1]
          : [
              5,
              1 + 2 * Math.cos((Math.PI * Number(i)) / 4),
              -1 + 2 * Math.sin((Math.PI * Number(i)) / 4),
            ],
      ),
    );
    const on = (select: Parameters<typeof selectedPoints>[0]) =>
      selectedPoints(select, [ring]).length / 3;
    expect(on({ radius: 2, axis: "x", center: [0, 1, -1] })).toBe(8);
    expect(on({ radius: 2, axis: "x", center: [5, 1, -1] })).toBe(8);
    // the axis through the origin, and another axis
    expect(on({ radius: 2, axis: "x" })).toBe(0);
    expect(on({ radius: 2, axis: "z", center: [5, 1, -1] })).toBe(2);
    // with np.isclose: the relative tolerance 1e-5 of the radius
    expect(on({ radius: 2.00001, axis: "x", center: [5, 1, -1] })).toBe(8);
    expect(on({ radius: 2.001, axis: "x", center: [5, 1, -1] })).toBe(0);
  });

  it("warn about a selection without nodes (#181)", () => {
    const nodes = [left, right];
    expect(selectsNothing({ axis: "x", value: 3 }, nodes)).toBe(true);
    expect(selectsNothing({ axis: "x", value: 2 }, nodes)).toBe(false);
    expect(selectsNothing({ radius: 7, axis: "z" }, nodes)).toBe(true);
    expect(selectsNothing({ radius: 1, axis: "z" }, nodes)).toBe(false);
    expect(selectsNothing({ bound: "max", axis: "z" }, nodes)).toBe(false);
    // points by nodes and ids have their own warnings, and no meshes no warning
    expect(selectsNothing({ points: [[9, 9, 9]] }, nodes)).toBe(false);
    expect(selectsNothing({ ids: [99] }, nodes)).toBe(false);
    expect(selectsNothing({ axis: "x", value: 3 }, [])).toBe(false);
  });

  it("store a picked plane at a bound as the bound (#181)", () => {
    const nodes = [left, right];
    expect(boundOf({ axis: "x", value: 2 }, nodes)).toEqual({
      bound: "max",
      axis: "x",
    });
    expect(boundOf({ axis: "x", value: 0, atol: 1e-6 }, nodes)).toEqual({
      bound: "min",
      axis: "x",
      atol: 1e-6,
    });
    expect(boundOf({ axis: "x", value: 1 }, nodes)).toEqual({
      axis: "x",
      value: 1,
    });
  });

  it("select the nodes at coordinates and find the ones without a node", () => {
    const select = {
      points: [
        [1, 0, 0],
        [2, 1, 0],
        [5, 5, 5],
      ],
    } as PointSetAdd["select"];
    expect([...selectedPoints(select, [left, right])]).toEqual([
      1, 0, 0, 2, 1, 0,
    ]);
    expect(missingPoints(select, [left, right])).toEqual([[5, 5, 5]]);
    // with the tolerances of np.isclose
    const near = (atol?: number) =>
      missingPoints(
        { points: [[2.001, 1, 0]], atol } as PointSetAdd["select"],
        [right],
      );
    expect(near()).toEqual([[2.001, 1, 0]]);
    expect(near(1e-2)).toEqual([]);
    expect(missingPoints({ axis: "x", value: 7 }, [right])).toEqual([]);
  });

  it("take the exact coordinates of a picked node and name it (#93)", () => {
    const exact = Float64Array.from([0.1, 0.2, 0.3, 1, 1, 1]);
    expect(exactNode([...Float32Array.from([0.1, 0.2, 0.3])], [exact])).toEqual(
      [0.1, 0.2, 0.3],
    );
    const node: Command = {
      command: "pointset.add",
      name: "node",
      select: { points: [[0, 0, 0]] },
    };
    expect(nodesName(1, [])).toBe("node");
    expect(nodesName(1, [node])).toBe("node_2");
    expect(nodesName(3, [node])).toBe("nodes");
  });

  it("have a center for a control point (#96)", () => {
    expect(
      centerOf(Float64Array.from([3, 0, 0, 3, 1, 1, 3, 0.1, 0.7])),
    ).toEqual([3, 0.5, 0.5]);
    // without float noise of the mean
    expect(centerOf([0.1, 0, 0, 0.2, 0, 0])[0]).toBe(0.15);
    expect(centerOf([])).toEqual([0, 0, 0]);
    const right: Command = {
      command: "point.add",
      name: "control_right",
      coordinates: [3, 0.5, 0.5],
    };
    expect(controlName("right", [])).toBe("control_right");
    expect(controlName("right", [right])).toBe("control_right_2");
    expect(controlName(undefined, [])).toBe("control");
  });

  it("use the tolerances of np.isclose", () => {
    const shifted = Float64Array.from([100.0005, 0, 0]);
    // atol + rtol * |value|: 1e-8 + 1e-5 * 100 = 1e-3
    expect(selectedPoints({ axis: "x", value: 100 }, [shifted])).toHaveLength(
      3,
    );
    expect(
      selectedPoints({ axis: "x", value: 0.001 }, [
        Float64Array.from([0.0011, 0, 0]),
      ]),
    ).toHaveLength(0);
    expect(
      selectedPoints({ axis: "x", value: 0.001, atol: 1e-3 }, [
        Float64Array.from([0.0011, 0, 0]),
      ]),
    ).toHaveLength(3);
  });

  it("take the exact coordinate of the nodes of a picked plane", () => {
    const nodes = [Float64Array.from([0.1, 0, 0, 0.1, 1, 0, 0.7, 0, 0])];
    // the hit is on float32 coordinates
    const select = planeSelect(0, [Math.fround(0.1), 0.5, 0], nodes);
    expect(select).toEqual({ axis: "x", value: 0.1 });
    expect(tolerance(nodes)).toBeGreaterThan(1e-7);
  });

  it("widen the tolerance to the spread of the nodes in the plane", () => {
    const nodes = [Float64Array.from([0, 0, 0, 0, 1, 0, 2e-7, 0, 1, 1, 0, 0])];
    expect(planeSelect(0, [0, 0.5, 0.5], nodes)).toEqual({
      axis: "x",
      value: 0,
      atol: 1e-6,
    });
    // within the relative tolerance of np.isclose at x = 3
    const far = [
      Float64Array.from([3, 0, 0, 3, 1, 0, 3 + 2e-7, 0, 1, 0, 0, 0]),
    ];
    expect(planeSelect(0, [3, 0.5, 0.5], far)).toEqual({ axis: "x", value: 3 });
  });

  it("are named after the bounds or the coordinate", () => {
    const nodes = [left, right];
    const taken: Command[] = [
      {
        command: "pointset.add",
        name: "x_min",
        select: { axis: "x", value: 0 },
      },
    ];
    expect(planeName({ axis: "x", value: 0 }, nodes, [])).toBe("x_min");
    expect(planeName({ axis: "x", value: 0 }, nodes, taken)).toBe("x_min_2");
    expect(planeName({ axis: "x", value: 2 }, nodes, [])).toBe("x_max");
    expect(planeName({ axis: "x", value: 1.5 }, nodes, [])).toBe("x_1_5");
  });

  it("are drawn with an outline", () => {
    const markers = outlined(Float64Array.from([0, 0, 0]), "#ffffff");
    expect(markers.map((m) => [m.color, m.size])).toEqual([
      ["#11151c", 11],
      ["#ffffff", 7],
    ]);
    expect(outlined(new Float64Array(), "#ffffff")).toEqual([]);
  });
});

describe("many points by nodes (#552)", () => {
  // the nodes of a cube of 31³ points, and the points of two of its faces
  const n = 30;
  const grid: number[] = [];
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++)
      for (let k = 0; k <= n; k++) grid.push(i, j, k);
  const cube = [Float64Array.from(grid)];
  const faces: number[][] = [];
  for (const x of [0, n])
    for (let j = 0; j <= n; j++)
      for (let k = 0; k <= n; k++) faces.push([x, j, k]);

  /** The points at the nodes as before #552: every node with every point. */
  const slowly = (
    points: number[][],
    nodes: readonly Float64Array[],
    atol = 1e-8,
  ) => {
    const close = (a: number, b: number) =>
      Math.abs(a - b) <= atol + 1e-5 * Math.abs(b);
    const result: number[] = [];
    const seen = new Set<string>();
    for (const array of nodes)
      for (let p = 0; p < array.length; p += 3) {
        const at = points.some((q) =>
          [0, 1, 2].every((k) => close(array[p + k], q[k])),
        );
        const key = `${array[p]} ${array[p + 1]} ${array[p + 2]}`;
        if (!at || seen.has(key)) continue;
        seen.add(key);
        result.push(array[p], array[p + 1], array[p + 2]);
      }
    return result;
  };

  it("find the points of a large point set quickly", () => {
    const select = { points: faces } as PointSetAdd["select"];
    const start = performance.now();
    const points = selectedPoints(select, cube);
    const missing = missingPoints(
      {
        points: [...faces, [0.5, 0.5, 0.5]],
      } as unknown as PointSetAdd["select"],
      cube,
    );
    // about 340 ms with every node against every point
    expect(performance.now() - start).toBeLessThan(150);
    expect(points).toHaveLength(3 * faces.length);
    expect(missing).toEqual([[0.5, 0.5, 0.5]]);
  });

  it("find the same points as every node against every point", () => {
    // a random cloud with nodes near the points within and beyond the tolerances,
    // at large and small coordinates (rtol), and duplicates of two meshes
    let seed = 7;
    const random = () =>
      ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const points = Array.from({ length: 300 }, () =>
      [0, 1, 2].map(() => (random() - 0.5) * 10 ** Math.floor(random() * 6)),
    );
    const near = (q: number[], d: number) =>
      q.map((v) => v + d * (1 + Math.abs(v)));
    const nodes = [
      Float64Array.from(
        points.flatMap((q, i) =>
          near(q, [0, 5e-9, 5e-6, 2e-5, 1e-3][i % 5] * (i % 2 ? 1 : -1)),
        ),
      ),
      Float64Array.from(points.slice(0, 50).flat()),
    ];
    for (const atol of [undefined, 1e-4, 0]) {
      const select = { points, atol } as PointSetAdd["select"];
      expect([...selectedPoints(select, nodes)]).toEqual(
        slowly(points, nodes, atol ?? 1e-8),
      );
      // the points without a node: those of whose nodes none is close
      const lonely = points.filter(
        (q) => slowly([q], nodes, atol ?? 1e-8).length === 0,
      );
      expect(lonely.length).toBeGreaterThan(0);
      expect(missingPoints(select, nodes)).toEqual(lonely);
    }
  });

  it("keep the points of a selection for the same meshes", () => {
    const select = { points: faces } as PointSetAdd["select"];
    const first = selectedPoints(select, cube);
    expect(selectedPoints(select, cube)).toBe(first);
    // other meshes, or another selection, find them again
    expect(selectedPoints(select, [...cube])).not.toBe(first);
    expect(selectedPoints({ ...select }, cube)).not.toBe(first);
    expect([...selectedPoints({ ...select }, cube)]).toEqual([...first]);
  });
});
