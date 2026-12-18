// The force-stretch curves of the hyperelastic materials (#644, ADR 0028): the
// normal force per undeformed area over the stretch of the load cases uniaxial (ux),
// planar shear (ps) and biaxial (bx), like `plot()` of FElupe. Python evaluates them
// (felupe_studio.curves) with the values of the parameters of the material; the
// app keeps them by the material, so a material is evaluated once. A time-dependent
// material (#683) is loaded and unloaded in cycles at a stretch rate, and not fitted;
// an inelastic one like MORPH (#688) in the same cycles without a stretch rate. The
// load cases and the resolution of the stretches are chosen (#704).
import type { Command } from "./commands";
import { MATERIAL_MODELS } from "./materials";
import { resolveCommands, type ResolvedCommand } from "./resolve";
import type {
  CurvesOptions,
  LoadCase,
  Loading,
  MaterialCurves,
  Resolution,
  StretchRanges,
} from "../worker/protocol";

export type {
  CurvesOptions,
  LoadCase,
  Loading,
  MaterialCurves,
  Resolution,
  StretchRanges,
};

/** The load cases in the order of FElupe, by their argument of `plot()` and `optimize()`. */
export const LOAD_CASES: readonly LoadCase[] = ["ux", "ps", "bx"];

/** The labels of the load cases, like `LOAD_CASES` of felupe_studio.curves. */
export const LOAD_CASE_LABELS: Record<LoadCase, string> = {
  ux: "Uniaxial",
  ps: "Planar shear",
  bx: "Biaxial",
};

/** The groups of the models of the registry that have curves (`x-group`). */
const GROUPS = ["Hyperelasticity", "Viscoelasticity", "Inelasticity"];

/** The default loading of a time-dependent material, like `LOADING` of Python. */
export const LOADING: Loading = {
  rate: 0.1,
  amplitude: "constant",
  minimum: 0.7,
  maximum: 2.5,
};

/**
 * The problem of a loading, like `loading_of` of Python, or undefined: a stretch
 * rate greater than zero, a least stretch in (0, 1] and a largest one of at least
 * 1, not both of them 1.
 */
export function loadingProblem(loading: Loading): string | undefined {
  const { rate, minimum, maximum } = loading;
  if (!(Number.isFinite(rate) && rate > 0))
    return "The stretch rate must be greater than zero.";
  if (!(minimum > 0 && minimum <= 1))
    return "The least stretch must be greater than 0 and at most 1.";
  if (!(Number.isFinite(maximum) && maximum >= 1))
    return "The largest stretch must be at least 1.";
  if (minimum === 1 && maximum === 1)
    return "The least or the largest stretch must differ from 1.";
  return undefined;
}

const modelOf = (command: Command) =>
  command.command === "material.add"
    ? MATERIAL_MODELS.find((m) => m.name === command.model)
    : undefined;

/**
 * True if a material has force-stretch curves: a hyperelastic, viscoelastic or
 * inelastic model of the registry.
 */
export function hasCurves(command: Command): boolean {
  const model = modelOf(command);
  return model !== undefined && GROUPS.includes(model.group ?? "");
}

/**
 * True if the parameters of a material are fitted on measurements: a material with
 * curves whose response does not depend on its load history (not a time-dependent
 * one, #683, nor MORPH, #688), like `fittable` of Python.
 */
export function fittable(command: Command): boolean {
  return hasCurves(command) && !modelOf(command)?.history;
}

/**
 * The load cases of the curves of a material: uniaxial only with the Mullins effect,
 * whose cycles are uniaxial, like `MULLINS` of Python.
 */
export const loadCasesOf = (command: Command): readonly LoadCase[] =>
  "mullins" in command && command.mullins ? ["ux"] : LOAD_CASES;

/**
 * The load cases of the curves of a material that are chosen by default (#704): all
 * of a hyperelastic material, uniaxial of one that depends on its load history.
 */
export const defaultLoadCases = (command: Command): readonly LoadCase[] =>
  fittable(command) ? loadCasesOf(command) : ["ux"];

/** True if the curves of a material have a stretch rate: it is time-dependent (#683). */
export const hasRate = (command: Command): boolean =>
  modelOf(command)?.timeDependent === true;

/**
 * The material of its curves: the command with the values of its expressions, or
 * undefined if it has no curves or an expression of it has a problem.
 */
export function curvesMaterial(
  name: string,
  commands: readonly Command[],
): ResolvedCommand | undefined {
  const command = commands.find((c) => c.name === name);
  if (!command || !hasCurves(command)) return undefined;
  return resolveCommands(commands).commands.find((c) => c.name === name);
}

/**
 * Evaluates the curves of a material in Python, e.g. `client.materialCurves`, over
 * the stretches of the measurements too (ADR 0029).
 */
export type EvaluateCurves = (
  material: Record<string, unknown>,
  options?: CurvesOptions,
) => Promise<MaterialCurves>;

/** The options of the curves in the order of their key. */
const OPTIONS = ["ranges", "loading", "load_cases", "resolution"] as const;

/** The key of a material: what its curves depend on, not its name, and the options. */
export function curvesKey(
  material: ResolvedCommand,
  options: CurvesOptions = {},
): string {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { name, ...rest } = material as unknown as Record<string, unknown>;
  return JSON.stringify([rest, ...OPTIONS.map((key) => options[key] ?? null)]);
}

/**
 * The stretches of the measurements by load case, from the least to the largest,
 * for the curves to cover them (ADR 0029); undefined without a measurement.
 */
export function stretchRanges(
  measured: readonly { load_case: LoadCase; stretch: readonly number[] }[],
): StretchRanges | undefined {
  const ranges: StretchRanges = {};
  for (const load_case of LOAD_CASES) {
    const stretches = measured
      .filter((m) => m.load_case === load_case)
      .flatMap((m) => m.stretch);
    if (stretches.length)
      ranges[load_case] = [Math.min(...stretches), Math.max(...stretches)];
  }
  return Object.keys(ranges).length ? ranges : undefined;
}

/**
 * The curves of the materials, evaluated once per material: the last ones are kept,
 * so switching between materials, or undo, shows them at once. A failed evaluation
 * is not kept.
 */
export class CurvesCache {
  private readonly kept = new Map<string, Promise<MaterialCurves>>();

  constructor(
    private readonly evaluate: EvaluateCurves,
    private readonly size = 32,
  ) {}

  get(
    material: ResolvedCommand,
    options: CurvesOptions = {},
  ): Promise<MaterialCurves> {
    const key = curvesKey(material, options);
    const existing = this.kept.get(key);
    if (existing) {
      // the most recent last
      this.kept.delete(key);
      this.kept.set(key, existing);
      return existing;
    }
    // an error of the evaluation, also a thrown one, is a rejected promise
    const curves = new Promise<MaterialCurves>((resolve) =>
      resolve(
        this.evaluate(material as unknown as Record<string, unknown>, options),
      ),
    );
    this.kept.set(key, curves);
    curves.catch(() => {
      if (this.kept.get(key) === curves) this.kept.delete(key);
    });
    while (this.kept.size > this.size)
      this.kept.delete(this.kept.keys().next().value!);
    return curves;
  }
}

/** A series of the chart of the curves: its stretches and its forces per area. */
export interface Series {
  stretch?: readonly number[];
  force?: readonly (number | null)[];
}

/**
 * The domain of the chart of the curves: the stretches and the forces of the
 * series, the stretch 1 and the force 0 included; undefined without a point.
 */
export function seriesDomain(
  series: readonly Series[],
): { x: [number, number]; y: [number, number] } | undefined {
  const xs: number[] = [];
  const ys: number[] = [0];
  for (const { stretch, force } of series) {
    stretch?.forEach((s, i) => {
      const f = force?.[i];
      if (f === null || f === undefined || !Number.isFinite(f)) return;
      xs.push(s);
      ys.push(f);
    });
  }
  if (xs.length === 0) return undefined;
  return {
    x: [Math.min(1, ...xs), Math.max(1, ...xs)],
    y: [Math.min(...ys), Math.max(...ys)],
  };
}

/**
 * The domain of the curves of a material, of their points that are numbers, with
 * the stretch 1 and the force 0; undefined if no load case has a point.
 */
export const curvesDomain = (result: MaterialCurves) =>
  seriesDomain(result.curves);
