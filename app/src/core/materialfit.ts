// The fit of the parameters of a hyperelastic material on the measurements of the
// project (#646, ADR 0029): Python fits them with `optimize()` of FElupe
// (felupe_studio.fit), every parameter fitted or held by a checkbox. By default the
// parameters of the model are fitted; the bulk modulus, the Lamé parameter of the
// compressible Neo-Hooke model and the parameters of the Mullins effect are held,
// and so is a parameter given by an expression, since its fitted value would
// replace the expression. The fitted values replace those of the command, as one
// undo step.
import type { Command, MaterialAdd } from "./commands";
import { MATERIAL_MODELS, MULLINS } from "./materials";
import type { ResolvedCommand } from "./resolve";
import type { FitResult } from "../worker/protocol";

export type { FitResult };

/** The parameters that are held by default, like `HELD` of felupe_studio.fit. */
export const HELD: readonly string[] = ["bulk", "lmbda"];

/** A parameter of a material that may be fitted (`keys()` of felupe_studio.fit). */
export interface FitParameter {
  /** Its key, e.g. `mu` or `mullins.r`. */
  key: string;
  label: string;
  /** Its value of the command: a number, an expression or a list of these. */
  value: unknown;
  /** Given by an expression: it is held. */
  expression: boolean;
  /** Fitted by default (`defaults()` of felupe_studio.fit). */
  fitted: boolean;
}

/** Fits the material on measurements in Python, e.g. `client.fitMaterial`. */
export type FitMaterial = (
  material: Record<string, unknown>,
  measurements: Record<string, unknown>[],
  fitted: string[],
  relative: boolean,
) => Promise<FitResult>;

const isExpression = (value: unknown): boolean =>
  typeof value === "string" ||
  (Array.isArray(value) && value.some((v) => typeof v === "string"));

/** The parameters of a material that may be fitted, of its model and its Mullins effect. */
export function fitParameters(material: MaterialAdd): FitParameter[] {
  const model = MATERIAL_MODELS.find((m) => m.name === material.model);
  const parameters = material.parameters as Record<string, unknown>;
  const own = Object.entries(parameters).map(([key, value]) => ({
    key,
    label: model?.parameters.find((p) => p.key === key)?.label ?? key,
    value,
    expression: isExpression(value),
    fitted: !isExpression(value) && !HELD.includes(key),
  }));
  const mullins = (material as { mullins?: Record<string, unknown> }).mullins;
  const softening = mullins
    ? MULLINS.map((key) => ({
        key: `mullins.${key}`,
        label: `Mullins ${key}`,
        value: mullins[key],
        expression: isExpression(mullins[key]),
        fitted: false,
      }))
    : [];
  return [...own, ...softening];
}

/** The keys of the parameters that are fitted by default (`defaults()`). */
export const defaultFitted = (material: MaterialAdd): string[] =>
  fitParameters(material)
    .filter((p) => p.fitted)
    .map((p) => p.key);

/**
 * The material with the fitted values (`fitted_material()`): of the command, or of
 * the command with the values of its expressions.
 */
export function withValues<T extends Command | ResolvedCommand>(
  material: T,
  values: FitResult["values"],
): T {
  const result = structuredClone(material) as unknown as {
    parameters: Record<string, unknown>;
    mullins?: Record<string, unknown>;
  };
  for (const [key, value] of Object.entries(values)) {
    if (key.startsWith("mullins.")) {
      if (result.mullins) result.mullins[key.slice("mullins.".length)] = value;
    } else result.parameters[key] = value;
  }
  return result as unknown as T;
}

/** A value of a parameter, compact: a number or a list of numbers. */
export const formatValue = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(formatValue).join(", ")}]`
    : typeof value === "number"
      ? String(Number(value.toPrecision(4)))
      : String(value);
