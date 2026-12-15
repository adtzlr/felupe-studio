// The force-displacement curve of a job with a curve boundary (#29): the quantities of
// its axes (#197), the scales and ticks of the chart and the values as CSV.
import { storageKey } from "../brand";
import type { JobResult } from "../worker/protocol";
import { analysisOf, is2d } from "./analysis";
import { firstMoved, isLocal, LABELS, type Local } from "./directions";
import type { Command } from "./resolved";
import { type Finished, largestAxis, stepOf } from "./results";
import { rotationPoints, unitOf, unitsOf, withUnit } from "./units";

export { largestAxis } from "./results";
export { rotationPoints } from "./units";

export const AXES = ["x", "y", "z"] as const;

/** What a curve shows, with the symbols and the units of its axes. */
export interface CurveQuantities {
  title: string;
  /** The moment over the rotation of a rotation point (#98). */
  moment: boolean;
  /** The quantity and the symbol of the horizontal axis, e.g. Displacement u. */
  x: string;
  u: string;
  /** The quantity and the symbol of the vertical axis, e.g. Force F. */
  y: string;
  f: string;
  /** The units of the axes, if the model has units (#132); rotations are in rad. */
  uUnit?: string;
  fUnit?: string;
  /**
   * The names of the components: x, y and z, of a Cartesian constraint the
   * directions 1, 2 and 3 of its coordinate system (#421), of a cylindrical
   * constraint r, θ and z (#422).
   */
  components: readonly string[];
  /**
   * The series of the axes by default, if not the largest displacement: of a
   * constraint in local coordinates its first constrained direction that moves, or
   * its first constrained direction over the substeps (#421, #422).
   */
  preferred?: [Series, Series];
}

const FORCE = {
  title: "Force–displacement",
  moment: false,
  x: "Displacement",
  u: "u",
  y: "Force",
  f: "F",
} as const;

const MOMENT = {
  title: "Moment–rotation",
  moment: true,
  x: "Rotation",
  u: "φ",
  y: "Moment",
  f: "M",
} as const;

/**
 * The series of a constraint in local coordinates by default (#421, #422): the
 * force over the displacement of its first constrained direction that its value
 * or a ramp moves, else of its first constrained direction over the substeps.
 */
function localSeries(
  commands: readonly Command[],
  local: Local,
): [Series, Series] {
  const dim = is2d(analysisOf(commands)) ? 2 : 3;
  const { index, moved } = firstMoved(commands, local, dim);
  const axis = AXES[index] ?? "x";
  return [moved ? `u${axis}` : "substep", `F${axis}`];
}

/**
 * The curve that the curve card shows (#472): the curve boundary of a job or the
 * curve of one of its control points.
 */
export interface SelectedCurve {
  /** The displacements and forces of the curve, as those of a curve boundary. */
  result: JobResult;
  /** The name of the control point; none for the curve boundary. */
  point?: string;
  /** The moment over the rotation of a rotation point (#98). */
  rotation: boolean;
  /** A control point without a force, e.g. of a load: its displacement only. */
  forceless: boolean;
}

/** The control points of a job result that have a curve, by their names. */
const pointNames = (result: JobResult | undefined): string[] =>
  Object.entries(result?.points ?? {})
    .filter(([, curve]) => curve.x.length > 0)
    .map(([name]) => name);

/** Whether the force of a control point is zero, or missing, at every substep. */
const withoutForce = (rows: readonly (number | null)[][]): boolean =>
  rows.every((row) => row.every((value) => !value));

/**
 * The curve of a job to show (#472): the control point `of`, or by default the
 * curve boundary of the job, else its first control point. A name that is not a
 * control point of the job is the default.
 */
export function selectCurve(
  result: JobResult | undefined,
  of?: string,
): SelectedCurve | undefined {
  if (!result) return undefined;
  const names = pointNames(result);
  const point = of !== undefined && names.includes(of) ? of : undefined;
  const hasBoundary = !!result.x?.length && !!result.y?.length;
  const name = point ?? (hasBoundary ? undefined : names[0]);
  const curve = name === undefined ? undefined : result.points?.[name];
  if (name === undefined || !curve) {
    return hasBoundary
      ? { result, rotation: false, forceless: false }
      : undefined;
  }
  return {
    result: { substeps: result.substeps, time: result.time, ...curve },
    point: name,
    rotation: curve.rotation === true,
    forceless: withoutForce(curve.y),
  };
}

/** A curve to choose in the curve card: the value of the choice and its label. */
export interface CurveChoice {
  /** The name of the control point; empty for the curve boundary. */
  value: string;
  label: string;
}

/**
 * The curves of a job to choose from (#472): its curve boundary, if it has one,
 * and every control point by its name. A control point without a force, e.g. one of
 * a load, has its displacement over the substeps only, and the label says so.
 */
export function curveChoices(
  commands: readonly Command[],
  job: string,
  result: JobResult | undefined,
): CurveChoice[] {
  const boundary = commands.find(
    (c) => c.command === "job.add" && c.name === job,
  );
  const curve = boundary?.command === "job.add" ? boundary.curve : undefined;
  const choices: CurveChoice[] =
    result?.x?.length && curve ? [{ value: "", label: curve }] : [];
  for (const name of pointNames(result)) {
    const forceless = withoutForce(result?.points?.[name]?.y ?? []);
    // a body of a contact between bodies (#494) has its mean displacement and the
    // resultant contact force
    const kind = result?.points?.[name]?.body ? " (body)" : "";
    choices.push({
      value: name,
      label: forceless
        ? `${name}${kind} (displacement only)`
        : `${name}${kind}`,
    });
  }
  return choices;
}

/**
 * What the curve of a job shows: the force over the displacement, or the moment
 * over the rotation for a boundary of a rotation point of a constraint (#98), with
 * the units of the model (#132); of a Cartesian constraint in the directions 1, 2
 * and 3 of its coordinate system (#421), of a cylindrical constraint in r, θ and z
 * (#422). Of a control point (#472) the force over the displacement of the point,
 * the moment over its rotation if it is a rotation point, or its displacement over
 * the substep if no force acts at it.
 */
export function curveQuantities(
  commands: readonly Command[],
  job: string,
  selected?: SelectedCurve,
): CurveQuantities {
  if (selected?.point !== undefined) return pointQuantities(commands, selected);
  const curve = commands.find((c) => c.command === "job.add" && c.name === job);
  const name = curve?.command === "job.add" ? curve.curve : undefined;
  const target = commands.find((c) => c.name === name);
  const moment =
    target?.command === "boundary.add" &&
    rotationPoints(commands).has(target.pointset);
  const units = unitsOf(commands);
  if (moment)
    return {
      ...MOMENT,
      uUnit: unitOf("rotation", units),
      fUnit: unitOf("moment", units),
      components: AXES,
    };
  const force = {
    ...FORCE,
    uUnit: unitOf("displacement", units),
    fUnit: unitOf("force", units),
  };
  return target && isLocal(target)
    ? {
        ...force,
        components: LABELS[target.command],
        preferred: localSeries(commands, target),
      }
    : { ...force, components: AXES };
}

/**
 * What the curve of a control point shows (#472): the components are x, y and z, as
 * the control points are in global coordinates.
 */
function pointQuantities(
  commands: readonly Command[],
  selected: SelectedCurve,
): CurveQuantities {
  const units = unitsOf(commands);
  const base = selected.rotation
    ? {
        ...MOMENT,
        uUnit: unitOf("rotation", units),
        fUnit: unitOf("moment", units),
      }
    : {
        ...FORCE,
        uUnit: unitOf("displacement", units),
        fUnit: unitOf("force", units),
      };
  const axis = AXES[largestAxis(selected.result)] ?? "x";
  return {
    ...base,
    components: AXES,
    ...(selected.forceless
      ? { preferred: ["substep", `u${axis}`] as [Series, Series] }
      : {}),
  };
}

/** The curve of a job, if it has one: of its curve boundary or a control point. */
export const hasCurve = (result: JobResult | undefined): boolean =>
  (!!result?.x?.length && !!result.y?.length) || pointNames(result).length > 0;

/**
 * A quantity of an axis of the curve (#197): a component of the displacement (or of
 * the rotation) or of the reaction force (or of the moment) of the curve boundary,
 * or the substep.
 */
export type Series = "ux" | "uy" | "uz" | "Fx" | "Fy" | "Fz" | "substep";

export const SERIES: readonly Series[] = [
  "ux",
  "uy",
  "uz",
  "Fx",
  "Fy",
  "Fz",
  "substep",
];

/**
 * The series of the curve of a job: the components of its displacements and
 * forces (two in a 2D model, #175) and the substep.
 */
export function seriesOf(result: JobResult | undefined): Series[] {
  const count = result?.x?.[0]?.length ?? 3;
  return SERIES.filter(
    (s) =>
      s === "substep" || AXES.indexOf(s[1] as (typeof AXES)[number]) < count,
  );
}

/** The label of a series: its quantity, its symbol, its component and its unit. */
export interface SeriesLabel {
  /** e.g. Displacement, Force, Rotation, Moment or Substep. */
  quantity: string;
  /** e.g. u, F, φ or M; empty for the substep. */
  symbol: string;
  /** x, y or z; empty for the substep. */
  component: string;
  unit?: string;
}

/** The label of a series of the curve of a job (the moment of a rotation point). */
export function seriesLabel(series: Series, q: CurveQuantities): SeriesLabel {
  if (series === "substep") {
    return { quantity: "Substep", symbol: "", component: "" };
  }
  const component =
    q.components[AXES.indexOf(series[1] as (typeof AXES)[number])];
  return series[0] === "u"
    ? { quantity: q.x, symbol: q.u, component, unit: q.uUnit }
    : { quantity: q.y, symbol: q.f, component, unit: q.fUnit };
}

/** The short name of a series, e.g. ux, Fz, φx or Substep. */
export function seriesName(series: Series, q: CurveQuantities): string {
  const label = seriesLabel(series, q);
  return label.symbol ? `${label.symbol}${label.component}` : label.quantity;
}

/** The value of a series at a substep (counted from 0), null if not finite. */
export function seriesValue(
  result: JobResult,
  series: Series,
  index: number,
): number | null {
  if (series === "substep") return index;
  const row = series[0] === "u" ? result.x?.[index] : result.y?.[index];
  const value = row?.[AXES.indexOf(series[1] as (typeof AXES)[number])];
  return value === null || value === undefined || !Number.isFinite(value)
    ? null
    : value;
}

/**
 * The quantities of the axes by default: the force over the displacement of the
 * component with the largest displacement of the last substep, or the preferred
 * ones of the curve, e.g. of a Cartesian constraint (#421).
 */
export function defaultSeries(
  result: JobResult,
  q?: Pick<CurveQuantities, "preferred">,
): [Series, Series] {
  if (q?.preferred) return q.preferred;
  const axis = AXES[largestAxis(result)] ?? "x";
  return [`u${axis}`, `F${axis}`];
}

/**
 * The values of the quantities of the axes of the curve at a substep (counted from
 * 0, #656), without the substep itself, e.g. ux and Fx for the results panel.
 */
export function seriesValues(
  result: JobResult | undefined,
  substep: number,
  series: readonly Series[],
  q: CurveQuantities,
): { label: SeriesLabel; value: number }[] {
  if (!result || !hasCurve(result)) return [];
  return series
    .filter((s, i) => s !== "substep" && series.indexOf(s) === i)
    .flatMap((s) => {
      const value = seriesValue(result, s, substep);
      return value === null ? [] : [{ label: seriesLabel(s, q), value }];
    });
}

/** A point of the curve per substep (null for a non-finite value). */
export interface CurvePoint {
  /** Counted from 0 over all steps of the job (#656). */
  substep: number;
  /** The value of the horizontal axis. */
  u: number | null;
  /** The value of the vertical axis. */
  f: number | null;
}

/** The points of the curve of a job with the quantities of its axes. */
export function curveOf(result: JobResult, x: Series, y: Series): CurvePoint[] {
  return (result.x ?? []).map((_, i) => ({
    substep: i,
    u: seriesValue(result, x, i),
    f: seriesValue(result, y, i),
  }));
}

/** The options of an axis of the curve (#197). */
export interface CurveAxis {
  scale: "linear" | "log";
  /** Plot the negative values, e.g. a compression as positive values. */
  negate: boolean;
  /**
   * A factor of the values (#628), e.g. 2 for a half of a part by symmetry or 0.001
   * for kN of N; 1 if not given.
   */
  factor?: number;
  /** A fixed range (both limits), else the range of the values. */
  min?: number;
  max?: number;
}

export interface CurveSettings {
  x: CurveAxis;
  y: CurveAxis;
}

export const DEFAULT_CURVE_AXIS: CurveAxis = { scale: "linear", negate: false };

export const DEFAULT_CURVE: CurveSettings = {
  x: DEFAULT_CURVE_AXIS,
  y: DEFAULT_CURVE_AXIS,
};

/** The fixed range of an axis, if it is valid (min < max, positive on a log scale). */
export function fixedRange(axis: CurveAxis): [number, number] | undefined {
  const { min, max } = axis;
  if (min === undefined || max === undefined || !(min < max)) return undefined;
  if (axis.scale === "log" && !(min > 0)) return undefined;
  return [min, max];
}

/** The factor of an axis (#628): a finite number other than zero, else 1. */
export const factorOf = (axis: CurveAxis): number =>
  typeof axis.factor === "number" &&
  Number.isFinite(axis.factor) &&
  axis.factor !== 0
    ? axis.factor
    : 1;

/** The factor of an axis as a text before its symbol, e.g. "2 × "; none for 1. */
export function factorText(axis: CurveAxis): string {
  const factor = factorOf(axis);
  return factor === 1 ? "" : `${+factor.toPrecision(6)} × `;
}

/**
 * A value of an axis: times its factor (#628) and negated, as the table, the hover
 * and the plot show it.
 */
export function axisValue(value: number, axis: CurveAxis): number {
  const v = value * factorOf(axis);
  return axis.negate ? -v : v;
}

/**
 * A value as it is plotted on an axis: times its factor, negated, and on a log
 * scale the logarithm of its absolute value (none for zero).
 */
export function plotted(value: number | null, axis: CurveAxis): number | null {
  if (value === null) return null;
  const v = axisValue(value, axis);
  if (axis.scale === "linear") return v;
  return v === 0 ? null : Math.log10(Math.abs(v));
}

/** The points of a curve as they are plotted on its axes. */
export function plottedPoints(
  points: readonly CurvePoint[],
  settings: CurveSettings,
): CurvePoint[] {
  return points.map((p) => ({
    substep: p.substep,
    u: plotted(p.u, settings.x),
    f: plotted(p.f, settings.y),
  }));
}

/**
 * The ticks of a log axis: exponents of ten that cover a range of exponents, at
 * most about seven of them.
 */
export function logTicks(min: number, max: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  const low = Math.floor(min + 1e-9);
  let high = Math.ceil(max - 1e-9);
  if (high <= low) high = low + 1;
  const step = Math.max(1, Math.ceil((high - low) / 6));
  const ticks: number[] = [];
  for (let t = low; t < high + step; t += step) ticks.push(t);
  return ticks;
}

/**
 * The domain and the ticks of an axis of plotted values: round ticks that cover the
 * values (with zero on a linear scale) or the fixed range; on a log scale the
 * exponents of ten.
 */
export function axisTicks(
  values: readonly number[],
  axis: CurveAxis,
): { domain: [number, number]; ticks: number[] } {
  const range = fixedRange(axis);
  const within = (ticks: number[], [low, high]: [number, number]) =>
    ticks.filter((t) => t >= low - 1e-9 && t <= high + 1e-9);
  if (axis.scale === "log") {
    if (range) {
      const domain: [number, number] = [
        Math.log10(range[0]),
        Math.log10(range[1]),
      ];
      return { domain, ticks: within(logTicks(...domain), domain) };
    }
    const ticks = logTicks(Math.min(...values), Math.max(...values));
    return { domain: [ticks[0], ticks[ticks.length - 1]], ticks };
  }
  if (range)
    return { domain: range, ticks: within(niceTicks(...range), range) };
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  return { domain: [ticks[0], ticks[ticks.length - 1]], ticks };
}

const KEY = storageKey("curve");

/** An axis of settings kept in the browser, checked. */
function axisOf(value: unknown): CurveAxis {
  const v = (value ?? {}) as Partial<CurveAxis>;
  const axis: CurveAxis = {
    scale: v.scale === "log" ? "log" : "linear",
    negate: v.negate === true,
  };
  if (factorOf(v as CurveAxis) !== 1) axis.factor = v.factor;
  if (typeof v.min === "number" && typeof v.max === "number") {
    axis.min = v.min;
    axis.max = v.max;
  }
  return axis;
}

/**
 * The options of the axes kept in the browser (#197, #472): those of every curve by
 * its name, the name of its control point or of its curve boundary, and the
 * defaults of the curves that have none yet.
 */
export interface CurveStore {
  defaults: CurveSettings;
  curves: Record<string, CurveSettings>;
}

/** The settings of both axes kept in the browser, checked. */
function settingsOf(value: unknown): CurveSettings {
  const v = (value ?? {}) as Partial<CurveSettings>;
  return { x: axisOf(v.x), y: axisOf(v.y) };
}

/** The options of the axes kept in the browser, or the defaults. */
export function loadCurves(storage?: Storage): CurveStore {
  try {
    const text = (storage ?? localStorage).getItem(KEY);
    if (!text) return { defaults: DEFAULT_CURVE, curves: {} };
    const value = JSON.parse(text) as Partial<CurveSettings> & {
      curves?: Record<string, unknown>;
    };
    const curves = Object.entries(value.curves ?? {}).map(
      ([name, v]) => [name, settingsOf(v)] as const,
    );
    return { defaults: settingsOf(value), curves: Object.fromEntries(curves) };
  } catch {
    return { defaults: DEFAULT_CURVE, curves: {} };
  }
}

/** The options of the axes of a curve by its name, else the defaults. */
export const curveSettings = (
  store: CurveStore,
  name: string,
): CurveSettings =>
  Object.hasOwn(store.curves, name) ? store.curves[name] : store.defaults;

/** The store with the options of the axes of a curve by its name. */
export const withCurveSettings = (
  store: CurveStore,
  name: string,
  settings: CurveSettings,
): CurveStore => ({ ...store, curves: { ...store.curves, [name]: settings } });

/** Keep the options of the axes in the browser (where it can). */
export function saveCurves(store: CurveStore, storage?: Storage) {
  try {
    (storage ?? localStorage).setItem(
      KEY,
      JSON.stringify({ ...store.defaults, curves: store.curves }),
    );
  } catch {
    // e.g. storage disabled: the settings last for the session
  }
}

const finite = (
  point: CurvePoint,
): point is CurvePoint & {
  u: number;
  f: number;
} => point.u !== null && point.f !== null;

/** The finite points of a curve. */
export const finitePoints = (points: readonly CurvePoint[]) =>
  points.filter(finite);

/**
 * Round ticks (1, 2 or 5 times a power of ten) that cover a range, about `count` of
 * them. A range of zero width is widened around its value.
 */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) {
    const pad = Math.abs(min) || 1;
    [min, max] = [min - pad, max + pad];
  }
  // the step nearest to the raw step (like the ticks of d3)
  const raw = (max - min) / Math.max(count - 1, 1);
  const power = 10 ** Math.floor(Math.log10(raw));
  const error = raw / power;
  const step =
    power *
    (error >= Math.sqrt(50)
      ? 10
      : error >= Math.sqrt(10)
        ? 5
        : error >= Math.sqrt(2)
          ? 2
          : 1);
  const first = Math.floor(min / step + 1e-9) * step;
  const ticks: number[] = [];
  for (let t = first; t <= max + step * (1 - 1e-9); t += step) {
    // avoid -0 and floating noise like 0.30000000000000004
    ticks.push(Number((Math.abs(t) < step * 1e-9 ? 0 : t).toPrecision(12)));
  }
  return ticks;
}

/** A linear scale from a domain to a range of pixels. */
export function scale(
  [d0, d1]: [number, number],
  [r0, r1]: [number, number],
): (value: number) => number {
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  return (value) => r0 + (value - d0) * k;
}

/** The SVG path of a curve; a non-finite value breaks the line. */
export function linePath(
  points: readonly CurvePoint[],
  x: (u: number) => number,
  y: (f: number) => number,
): string {
  let path = "";
  let pen = false;
  for (const point of points) {
    if (!finite(point)) {
      pen = false;
      continue;
    }
    path += `${pen ? "L" : "M"}${x(point.u).toFixed(1)},${y(point.f).toFixed(1)}`;
    pen = true;
  }
  return path;
}

/** Whether the finite values of the horizontal axis only grow or only shrink. */
export function monotonic(points: readonly CurvePoint[]): boolean {
  const values = finitePoints(points).map((p) => p.u);
  const rising = values.every((v, i) => i === 0 || v >= values[i - 1]);
  const falling = values.every((v, i) => i === 0 || v <= values[i - 1]);
  return rising || falling;
}

/**
 * The index of the point nearest to a position in pixels of the chart: by the
 * horizontal axis if its values are monotonic, else by the distance in the plane
 * (e.g. a curve of uy over ux).
 */
export function nearest(
  points: readonly CurvePoint[],
  px: number,
  x: (u: number) => number,
  py?: number,
  y?: (f: number) => number,
): number | undefined {
  const plane = py !== undefined && y !== undefined && !monotonic(points);
  let best: number | undefined;
  let distance = Infinity;
  points.forEach((point, i) => {
    if (!finite(point)) return;
    const d = plane
      ? Math.hypot(x(point.u) - px, y(point.f) - py)
      : Math.abs(x(point.u) - px);
    if (d < distance) [best, distance] = [i, d];
  });
  return best;
}

/**
 * The curve of a job as CSV: substep, step and all components (empty if non-finite),
 * with the units of the model in the header (#132). The columns are separated by
 * `separator`, a tab for the clipboard (#500), which a spreadsheet pastes into cells:
 * then a tab or a line break in the name of a step is a space.
 */
export function curveCsv(
  run: Finished,
  job: string,
  of?: string,
  separator = ",",
): string {
  const selected = selectCurve(run.results[job], of);
  const result = selected?.result;
  const q = curveQuantities(run.commands, job, selected);
  const [u, f] = q.moment ? ["phi", "M"] : ["u", "F"];
  // two components in a 2D model (#175), of a constraint in local coordinates its
  // directions (#421, #422), in ASCII like phi
  const axes = q.components
    .slice(0, result?.x?.[0]?.length ?? 3)
    .map((a) => (a === "θ" ? "theta" : a));
  const text = (value: string) =>
    separator === "\t" ? value.replace(/[\t\r\n]+/g, " ") : value;
  const header = [
    "substep",
    "step",
    ...axes.map((a) => withUnit(`${u}_${a}`, q.uUnit)),
    ...axes.map((a) => withUnit(`${f}_${a}`, q.fUnit)),
  ].map(text);
  const rows = (result?.x ?? []).map((x, i) => {
    const y = result?.y?.[i] ?? [];
    const cell = (value: number | null | undefined) =>
      value === null || value === undefined ? "" : String(value);
    return [
      String(i),
      text(stepOf(run, job, i).name),
      ...axes.map((_, a) => cell(x[a])),
      ...axes.map((_, a) => cell(y[a])),
    ].join(separator);
  });
  return [header.join(separator), ...rows].join("\n") + "\n";
}
