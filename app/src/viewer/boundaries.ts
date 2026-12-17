// Boundaries and load cases in the viewport (#82): the points and the constrained
// components of every boundary of the script, with its final prescribed value, and
// the lines that draw them. The boundaries of the load cases follow `fem.dof`
// (`symmetry`, `uniaxial`, `biaxial`, `shear`) on the nodes of the drawn meshes; a
// test compares them with FElupe (`boundaries.fixture.json`). A Cartesian constraint
// (#421) is drawn like a boundary along the directions of its coordinate system, a
// cylindrical constraint (#422) along r, θ and z of each of its points.
import { analysisOf, is2d } from "../core/analysis";
import { directions3d } from "../core/cartesian";
import { cylinderOf, frameAt } from "../core/cylindrical";
import { DIRECTIONS } from "../core/directions";
import type { Command } from "../core/resolved";
import { LOADCASE_DEFAULTS } from "../core/loadcases";
import { type Symmetry, symmetryPlanes } from "../core/symmetry";
import { AXIS_COLORS, FADED, type ViewColors } from "./palette";
import { AXES, selectedPoints } from "./pointsets";
import { arrowSegments, type Lines } from "./scene";

/** A load case with the values of its expressions (#242). */
type Loadcase = Extract<Command, { command: "loadcase.add" }>;

/** A boundary of the script: the points of the nodes and its components. */
export interface BoundarySymbol {
  /** The command: a boundary, a load case or a symmetry (#186). */
  owner: string;
  /** The name of the boundary in the script, e.g. `move` or `shear/bottom`. */
  name: string;
  /** Three coordinates per point. */
  points: Float64Array;
  /** The constrained components (0, 1, 2). */
  components: number[];
  /**
   * The prescribed value of every component at the end of the last step that ramps
   * it (else static), in the order of `components` (#225).
   */
  values: number[];
  /**
   * The directions of the components 0, 1 and 2 of a Cartesian constraint (#421):
   * its base vectors e1, e2 and e3; the axes x, y and z without them.
   */
  axes?: number[][];
  /**
   * The axis of a cylindrical constraint (#422), whose components 0, 1 and 2 are
   * the directions r, θ and z of each point about it.
   */
  cylinder?: { center: number[]; axis: number[] };
}

/** Whether a symbol is of a constraint in local coordinates (#421, #422). */
export const isLocal = (symbol: BoundarySymbol) =>
  symbol.axes !== undefined || symbol.cylinder !== undefined;

/**
 * The values of the components of a boundary: one number for all of them, or one
 * per component, in the order x, y, z (#225).
 */
export function expand(
  value: number | readonly number[],
  count: number,
): number[] {
  if (Array.isArray(value)) return [...value];
  return Array.from({ length: count }, () => value as number);
}

const RTOL = 1e-5;
const ATOL = 1e-8;
const isClose = (a: number, b: number) =>
  Math.abs(a - b) <= ATOL + RTOL * Math.abs(b);

/** The nodes (without duplicates) on a plane `x_k = value`, like `np.isclose`. */
function plane(nodes: readonly Float64Array[], k: number, value: number) {
  const seen = new Set<string>();
  const result: number[] = [];
  for (const array of nodes) {
    for (let p = 0; p < array.length; p += 3) {
      if (!isClose(array[p + k], value)) continue;
      const key = `${array[p]} ${array[p + 1]} ${array[p + 2]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(array[p], array[p + 1], array[p + 2]);
    }
  }
  return Float64Array.from(result);
}

/** The smallest and the largest coordinate k of the nodes. */
export function bounds(
  nodes: readonly Float64Array[],
  k: number,
): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const array of nodes) {
    for (let p = k; p < array.length; p += 3) {
      min = Math.min(min, array[p]);
      max = Math.max(max, array[p]);
    }
  }
  return [min, max];
}

const others = (k: number) => [0, 1, 2].filter((j) => j !== k);

/** A boundary of a load case: a plane, its constrained components and its value. */
interface Part {
  key: string;
  axis: number;
  at: number;
  components: number[];
  value?: number;
}

const option = <K extends keyof typeof LOADCASE_DEFAULTS>(
  loadcase: Loadcase,
  key: K,
) =>
  ((loadcase as unknown as Record<string, unknown>)[key] ??
    LOADCASE_DEFAULTS[key]) as (typeof LOADCASE_DEFAULTS)[K];

/** The boundaries of a load case, like `fem.dof` with `move=0` (see codegen). */
export function loadcaseParts(
  loadcase: Loadcase,
  nodes: readonly Float64Array[],
): Part[] {
  const axisOf = (key: "axis" | "second" | "normal") =>
    AXES.indexOf(option(loadcase, key) as (typeof AXES)[number]);
  const sym = option(loadcase, "symmetry");
  const clamped = option(loadcase, "clamped");
  const min = (k: number) => bounds(nodes, k)[0];
  const max = (k: number) => bounds(nodes, k)[1];
  // fem.dof.symmetry: planes through the origin, normal displacement fixed
  const symmetry = (axes: boolean[]): Part[] =>
    axes.flatMap((on, k) =>
      on ? [{ key: `sym${AXES[k]}`, axis: k, at: 0, components: [k] }] : [],
    );

  if (loadcase.type === "uniaxial") {
    const a = axisOf("axis");
    const parts = symmetry([sym, sym, sym]);
    if (!sym)
      parts.push({ key: "left-x", axis: a, at: min(a), components: [a] });
    if (clamped) {
      parts.push({ key: "right", axis: a, at: max(a), components: others(a) });
      if (!sym) {
        parts.push({
          key: "left-yz",
          axis: a,
          at: min(a),
          components: others(a),
        });
      }
    }
    parts.push({ key: "move", axis: a, at: max(a), components: [a] });
    return parts;
  }

  if (loadcase.type === "biaxial" || loadcase.type === "planar") {
    const axes = [axisOf("axis"), axisOf("second")];
    const parts = symmetry([sym, sym, sym]);
    if (!sym) {
      for (const a of axes) {
        parts.push({
          key: `move-left-${a}`,
          axis: a,
          at: min(a),
          components: [a],
        });
      }
    }
    for (const a of axes) {
      if (clamped) {
        parts.push({
          key: `right-${a}`,
          axis: a,
          at: max(a),
          components: others(a),
        });
        if (!sym) {
          parts.push({
            key: `left-${a}`,
            axis: a,
            at: min(a),
            components: others(a),
          });
        }
      }
      parts.push({
        key: `move-right-${a}`,
        axis: a,
        at: max(a),
        components: [a],
      });
    }
    return parts;
  }

  // shear: the first axis is the direction of the shear, the second the normal
  const [a0, a1] = [axisOf("axis"), axisOf("normal")];
  const parts = sym ? symmetry([0, 1, 2].map((k) => k !== a0 && k !== a1)) : [];
  const third = [0, 1, 2].find((k) => k !== a0 && k !== a1)!;
  const compression = Number(
    (loadcase as unknown as { compression?: number }).compression ?? 0,
  );
  parts.push(
    { key: "bottom", axis: a1, at: min(a1), components: others(a1) },
    { key: "top", axis: a1, at: max(a1), components: [third] },
    { key: "compression_bottom", axis: a1, at: min(a1), components: [a1] },
    {
      key: "compression_top",
      axis: a1,
      at: max(a1),
      components: [a1],
      value: compression,
    },
    { key: "move", axis: a1, at: max(a1), components: [a0] },
  );
  return parts;
}

/** The boundaries of a load case that a step ramps, with the sign (see Python). */
export function moving(loadcase: Loadcase): [string, number][] {
  if (loadcase.type === "uniaxial" || loadcase.type === "shear") {
    return [["move", 1]];
  }
  const axes = [AXES.indexOf(option(loadcase, "axis") as "x")];
  if (loadcase.type === "biaxial") {
    axes.push(AXES.indexOf(option(loadcase, "second") as "x"));
  }
  const keys: [string, number][] = axes.map((a) => [`move-right-${a}`, 1]);
  if (!option(loadcase, "symmetry")) {
    keys.push(...axes.map((a): [string, number] => [`move-left-${a}`, -1]));
  }
  return keys;
}

/**
 * The final values of the items of columns of tables of steps (#684), by step and
 * target: of the last row of the table, times the factor of the item.
 */
export type TableEnds = ReadonlyMap<
  string,
  ReadonlyMap<string, number | readonly number[]>
>;

/**
 * The final values of the ramped boundaries: of the last step that ramps them to an
 * end, or to the last row of a column of its table (#684) that is read.
 */
function rampedValues(
  commands: readonly Command[],
  tables: TableEnds = new Map(),
): Map<string, number | readonly number[]> {
  const loadcases = new Map(
    commands.flatMap((c) =>
      c.command === "loadcase.add" ? [[c.name, c] as const] : [],
    ),
  );
  const values = new Map<string, number | readonly number[]>();
  for (const c of commands) {
    if (c.command !== "step.add" || !c.ramp) continue;
    for (const item of c.ramp.items) {
      const name = item.target;
      const end = item.end ?? tables.get(c.name)?.get(name);
      if (end === undefined) continue;
      const loadcase = loadcases.get(name);
      if (!loadcase) {
        values.set(name, end);
        continue;
      }
      for (const [key, sign] of moving(loadcase)) {
        // a load case ramps one value (lists are of boundaries, #225)
        if (typeof end === "number") values.set(`${name}/${key}`, sign * end);
      }
    }
  }
  return values;
}

/**
 * The points of the point sets; a control point is a point set of one point (#94),
 * and so is the reference point of a rigid surface (#219).
 */
function pointsOfSets(
  commands: readonly Command[],
  nodes: readonly Float64Array[],
): Map<string, Float64Array> {
  const points = new Map<string, Float64Array>();
  for (const c of commands) {
    if (c.command === "pointset.add")
      points.set(c.name, selectedPoints(c.select, nodes));
    else if (c.command === "point.add" || c.command === "rigid.add")
      points.set(c.name, Float64Array.from(c.coordinates));
  }
  return points;
}

/**
 * The symbol of a Cartesian constraint (#421): its constrained directions along the
 * base vectors of its coordinate system, with their final values.
 */
function cartesianSymbol(
  c: Extract<Command, { command: "cartesian.add" }>,
  commands: readonly Command[],
  points: ReadonlyMap<string, Float64Array>,
  ramped: ReadonlyMap<string, number | readonly number[]>,
): BoundarySymbol[] {
  const at = points.get(c.points);
  const axes = directions3d(c, analysisOf(commands));
  if (!at || !axes) return [];
  const components = DIRECTIONS["cartesian.add"].flatMap((d, k) =>
    (c.constrained as readonly string[]).includes(d) ? [k] : [],
  );
  const value = ramped.get(c.name) ?? c.value ?? 0;
  return [
    {
      owner: c.name,
      name: c.name,
      points: at,
      components,
      values: expand(value, components.length),
      axes,
    },
  ];
}

/**
 * The symbol of a cylindrical constraint (#422): its constrained directions r, θ
 * and z about its axis, with their final values.
 */
function cylindricalSymbol(
  c: Extract<Command, { command: "cylindrical.add" }>,
  commands: readonly Command[],
  points: ReadonlyMap<string, Float64Array>,
  ramped: ReadonlyMap<string, number | readonly number[]>,
): BoundarySymbol[] {
  const at = points.get(c.points);
  const cylinder = cylinderOf(c, analysisOf(commands));
  if (!at || !cylinder) return [];
  const components = DIRECTIONS["cylindrical.add"].flatMap((d, k) =>
    (c.constrained as readonly string[]).includes(d) ? [k] : [],
  );
  const value = ramped.get(c.name) ?? c.value ?? 0;
  return [
    {
      owner: c.name,
      name: c.name,
      points: at,
      components,
      values: expand(value, components.length),
      cylinder,
    },
  ];
}

/** The boundaries of the script with their points on the nodes of the meshes. */
export function boundarySymbols(
  commands: readonly Command[],
  nodes: readonly Float64Array[],
  tables?: TableEnds,
): BoundarySymbol[] {
  if (!nodes.length) return [];
  const points = pointsOfSets(commands, nodes);
  const ramped = rampedValues(commands, tables);
  const symbols: BoundarySymbol[] = [];
  for (const c of commands) {
    if (c.command === "boundary.add") {
      const at = points.get(c.pointset);
      if (!at) continue;
      const components = c.constrained.map((a) => AXES.indexOf(a));
      symbols.push({
        owner: c.name,
        name: c.name,
        points: at,
        components,
        values: expand(ramped.get(c.name) ?? c.value ?? 0, components.length),
      });
    } else if (c.command === "cartesian.add") {
      symbols.push(...cartesianSymbol(c, commands, points, ramped));
    } else if (c.command === "cylindrical.add") {
      symbols.push(...cylindricalSymbol(c, commands, points, ramped));
    } else if (c.command === "symmetry.add") {
      // fem.dof.symmetry: the normal component on every plane (#186)
      for (const { axis, value } of symmetryPlanes(c)) {
        const k = AXES.indexOf(axis);
        symbols.push({
          owner: c.name,
          name: `${c.name}/sym${axis}`,
          points: plane(nodes, k, value),
          components: [k],
          values: [0],
        });
      }
    } else if (c.command === "loadcase.add") {
      for (const part of loadcaseParts(c, nodes)) {
        const name = `${c.name}/${part.key}`;
        symbols.push({
          owner: c.name,
          name,
          points: plane(nodes, part.axis, part.at),
          components: part.components,
          values: expand(
            ramped.get(name) ?? part.value ?? 0,
            part.components.length,
          ),
        });
      }
    }
  }
  // a 2D model has no displacements in z (#175), except the rotation about z of a
  // rotation point
  const dim = is2d(analysisOf(commands)) ? 2 : 3;
  const rotations = new Set(
    commands.flatMap((c) =>
      c.command === "mpc.add" && c.rotation !== undefined ? [c.rotation] : [],
    ),
  );
  const pointsets = new Map(
    commands.flatMap((c) =>
      c.command === "boundary.add" ? [[c.name, c.pointset] as const] : [],
    ),
  );
  return symbols
    .map((s) => {
      const rotation = rotations.has(pointsets.get(s.owner) ?? "");
      const kept = s.components
        .map((k, i) => ({ k, value: s.values[i] ?? 0 }))
        .filter(({ k }) => k < dim || rotation);
      return {
        ...s,
        components: kept.map(({ k }) => k),
        values: kept.map(({ value }) => value),
      };
    })
    .filter((s) => s.points.length > 0 && s.components.length > 0);
}

/** The planes of a symmetry without a node of the drawn meshes, e.g. `y = 5` (#186). */
export function emptyPlanes(
  symmetry: Symmetry,
  nodes: readonly Float64Array[],
): string[] {
  if (!nodes.length) return [];
  return symmetryPlanes(symmetry)
    .filter((p) => plane(nodes, AXES.indexOf(p.axis), p.value).length === 0)
    .map((p) => `${p.axis} = ${p.value}`);
}

/** The size of the model: the length of the diagonal of its bounds. */
export function modelSize(nodes: readonly Float64Array[]): number {
  let size = 0;
  for (const k of [0, 1, 2]) {
    const [min, max] = bounds(nodes, k);
    if (Number.isFinite(min)) size = Math.hypot(size, max - min);
  }
  return size || 1;
}

/** At most `limit` points of a symbol, evenly thinned out. */
export function thinned(points: Float64Array, limit = 300): Float64Array {
  const count = points.length / 3;
  if (count <= limit) return points;
  const step = count / limit;
  const result = new Float64Array(3 * limit);
  for (let i = 0; i < limit; i++) {
    const p = 3 * Math.floor(i * step);
    result.set(points.subarray(p, p + 3), 3 * i);
  }
  return result;
}

/**
 * The direction of a component of a symbol at a point (three coordinates at `p`):
 * an axis, a base vector (#421), or r, θ or z of the point about the axis of a
 * cylindrical constraint (#422).
 */
export function axisOf(
  symbol: BoundarySymbol,
  component: number,
  points: ArrayLike<number> = symbol.points,
  p = 0,
): number[] {
  if (symbol.cylinder)
    return frameAt(symbol.cylinder, [points[p], points[p + 1], points[p + 2]])[
      component
    ];
  return (
    symbol.axes?.[component] ?? [0, 1, 2].map((k) => (k === component ? 1 : 0))
  );
}

/**
 * The line segments of the fixed components of a symbol: a short stroke through
 * every point along every constrained axis (or direction of a constraint in local
 * coordinates).
 */
export function strokes(
  symbol: BoundarySymbol,
  component: number,
  length: number,
): Float32Array {
  const points = thinned(symbol.points);
  const segments = new Float32Array(2 * points.length);
  for (let p = 0; p < points.length; p += 3) {
    const axis = axisOf(symbol, component, points, p);
    for (let k = 0; k < 3; k++) {
      const offset = (axis[k] * length) / 2;
      segments[2 * p + k] = points[p + k] - offset;
      segments[2 * p + 3 + k] = points[p + k] + offset;
    }
  }
  return segments;
}

/**
 * The direction of a moved boundary: the vector of the values of its components (of
 * a cylindrical constraint at the point at `p` of `points`, #422).
 */
export function direction(
  symbol: BoundarySymbol,
  points: ArrayLike<number> = symbol.points,
  p = 0,
): [number, number, number] {
  const d: [number, number, number] = [0, 0, 0];
  symbol.components.forEach((component, i) => {
    const axis = axisOf(symbol, component, points, p);
    for (let k = 0; k < 3; k++) d[k] += (symbol.values[i] ?? 0) * axis[k];
  });
  const length = Math.hypot(...d) || 1;
  return d.map((x) => x / length) as [number, number, number];
}

/**
 * The lines of the symbols of the boundaries: strokes along the fixed components
 * (in the colors of the axes) and arrows of the moved boundaries. Hidden owners are
 * left out, a selected owner is drawn in the highlight color, and the owners that
 * are off in a selected step are faded (#393).
 */
export function boundaryLines(
  symbols: readonly BoundarySymbol[],
  {
    size,
    hidden = new Set<string>(),
    selected,
    colors,
    faded = new Set<string>(),
  }: {
    size: number;
    hidden?: ReadonlySet<string>;
    selected?: string;
    /** The colors of the view in its theme (#375). */
    colors: ViewColors;
    /** What is off in a selected step, drawn faded (#393). */
    faded?: ReadonlySet<string>;
  },
): Lines[] {
  const groups = new Map<
    string,
    { color: string; width: number; opacity?: number; parts: Float32Array[] }
  >();
  const add = (
    color: string,
    width: number,
    part: Float32Array,
    opacity?: number,
  ) => {
    const key = `${color} ${width} ${opacity}`;
    const group = groups.get(key) ?? { color, width, opacity, parts: [] };
    group.parts.push(part);
    groups.set(key, group);
  };
  for (const symbol of symbols) {
    if (hidden.has(symbol.owner)) continue;
    const chosen = symbol.owner === selected;
    const opacity = faded.has(symbol.owner) ? FADED : undefined;
    if (symbol.values.some((value) => value !== 0)) {
      const origins = thinned(symbol.points);
      const directions = new Float32Array(origins.length);
      // the same direction at every point, but of a cylindrical constraint (#422)
      const d = direction(symbol).map((x) => x * 0.1 * size);
      for (let p = 0; p < origins.length; p += 3)
        directions.set(
          symbol.cylinder
            ? direction(symbol, origins, p).map((x) => x * 0.1 * size)
            : d,
          p,
        );
      add(
        chosen ? colors.highlight : colors.marker,
        chosen ? 3 : 2,
        arrowSegments({ origins, directions }),
        opacity,
      );
    } else {
      for (const k of symbol.components) {
        add(
          chosen ? colors.highlight : AXIS_COLORS[k],
          chosen ? 3 : 2,
          strokes(symbol, k, 0.04 * size),
          opacity,
        );
      }
    }
  }
  return [...groups.values()].map(({ color, width, opacity, parts }) => {
    const positions = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const part of parts) {
      positions.set(part, offset);
      offset += part.length;
    }
    return {
      positions,
      color,
      width,
      ...(opacity === undefined ? {} : { opacity }),
    };
  });
}
