// The material registry: the models of `material.add` in the command schema, with
// their labels and parameters (like felupe_studio.materials in Python).
import type { Command } from "./commands";
import { schema } from "./schema";

interface ParameterNode {
  "x-label": string;
  description: string;
  default?: number | number[];
}

interface DefinitionNode {
  description: string;
  "x-label": string;
  "x-group"?: string;
  /** How FElupe creates it: a strain-based model has a `strain` function. */
  "x-felupe": {
    strain?: string;
    statevars?: string;
    time_dependent?: boolean;
    /** A stress-based material of tensortrax, e.g. MORPH. */
    material?: string;
    history?: boolean;
    unsymmetric?: boolean;
  };
  properties: {
    model: { const: string };
    parameters: {
      required?: string[];
      "x-same-length"?: string[];
      properties: Record<string, ParameterNode>;
    };
  };
}

export interface MaterialParameter {
  key: string;
  label: string;
  description: string;
  required: boolean;
  /** A number, or a list of numbers, e.g. the moduli of Ogden. */
  default?: number | number[];
}

export interface MaterialModel {
  name: string;
  label: string;
  /** The menu of the ribbon, e.g. `Polynomial`. */
  group?: string;
  description: string;
  parameters: MaterialParameter[];
  /** Incompressible without its (optional) bulk modulus: needs u-p-J. */
  optionalBulk: boolean;
  /** Lists of values that need the same number of values (`x-same-length`). */
  sameLength: string[];
  /** Strain-based (`fem.MaterialStrain`): needs the formulation u. */
  strain: boolean;
  /**
   * Elastic-plastic: its first state variable is the equivalent plastic
   * strain, a quantity of the results. Not the state variables of a Prony series.
   */
  plastic: boolean;
  /** Time-dependent: it takes the time increments of the steps. */
  timeDependent: boolean;
  /**
   * Its response depends on the load history: time-dependent, or
   * inelastic like MORPH. Its curves are cycles, and it is not fitted.
   */
  history: boolean;
  /** Its tangent may be unsymmetric, e.g. of MORPH. */
  unsymmetric: boolean;
  /** A stress-based material of tensortrax: its curves are isochoric. */
  stressBased: boolean;
}

/** The strain function of the elastic-plastic model, like `_plastic` of Python. */
const PLASTIC = "fem.linear_elastic_plastic_isotropic_hardening";

const defs = schema.$defs as unknown as Record<string, DefinitionNode> & {
  MaterialAdd: { oneOf: { $ref: string }[] };
};

/** The material models, in the order of the schema. */
export const MATERIAL_MODELS: readonly MaterialModel[] =
  defs.MaterialAdd.oneOf.map(({ $ref }) => {
    const node = defs[$ref.split("/").pop()!];
    const { required = [], properties } = node.properties.parameters;
    const parameters = Object.entries(properties).map(([key, p]) => ({
      key,
      label: p["x-label"],
      description: p.description,
      required: required.includes(key),
      default: p.default,
    }));
    return {
      name: node.properties.model.const,
      label: node["x-label"],
      ...(node["x-group"] ? { group: node["x-group"] } : {}),
      description: node.description,
      parameters,
      optionalBulk: parameters.some((p) => p.key === "bulk" && !p.required),
      sameLength: node.properties.parameters["x-same-length"] ?? [],
      strain: node["x-felupe"].strain !== undefined,
      plastic: node["x-felupe"].strain === PLASTIC,
      timeDependent: node["x-felupe"].time_dependent === true,
      history:
        node["x-felupe"].history === true ||
        node["x-felupe"].time_dependent === true,
      unsymmetric: node["x-felupe"].unsymmetric === true,
      stressBased: node["x-felupe"].material !== undefined,
    };
  });

type Material = Extract<Command, { command: "material.add" }>;

/** True if a material has no volumetric part: its model has an optional bulk modulus, which is not given. */
export function needsBulk(material: Material): boolean {
  const model = MATERIAL_MODELS.find((m) => m.name === material.model);
  const parameters = material.parameters as Record<string, unknown>;
  return !!model?.optionalBulk && parameters.bulk === undefined;
}

/** A material of the model: of the registry, or of a file (ADR 0025). */
export type MaterialCommand = Extract<
  Command,
  { command: "material.add" | "material.script" }
>;

/** Whether a command is a material: of the registry, or of a file (ADR 0025). */
export const isMaterial = (c: Command): c is MaterialCommand =>
  c.command === "material.add" || c.command === "material.script";

/**
 * True if a material has a volumetric part of its own, like `has_volumetric` of
 * felupe_studio.materials. The u-p-J formulation adds that of the section, so it takes
 * a material without one. A material of a file says so with `volumetric`.
 */
export const hasVolumetric = (material: MaterialCommand): boolean => {
  if (material.command === "material.add") return !needsBulk(material);
  if (material.kind === "hyperelastic") return material.bulk !== undefined;
  if (material.kind === "strain") return true;
  return material.volumetric !== false;
};

/**
 * The kinds of user-defined materials that are a function of a file, with the name
 * of their function by default (like `FUNCTIONS` of felupe_studio.materials): a
 * strain energy function and a strain-based function.
 */
export const FUNCTIONS = {
  hyperelastic: "strain_energy",
  strain: "material",
} as const;

/** A function of a file: a strain energy function or a strain-based one. */
export type MaterialFunction = Extract<
  MaterialCommand,
  { command: "material.script"; kind: keyof typeof FUNCTIONS }
>;

/** True if a material is a function of a file. */
export const isFunction = (material: Command): material is MaterialFunction =>
  material.command === "material.script" && material.kind in FUNCTIONS;

/** The name of the function of a material of a file. */
export const functionName = (material: MaterialFunction): string =>
  material.function ?? FUNCTIONS[material.kind];

/** The parameters of the Mullins effect, arguments of fem.ogden_roxburgh. */
export const MULLINS = ["r", "m", "beta"] as const;

/**
 * True if a material is strain-based: a strain-based model, or a
 * strain-based function of a file. It needs the formulation u, or the
 * three-field variation. A constitutive model of a file is not (ADR 0025).
 */
export const strainBased = (material: MaterialCommand): boolean =>
  material.command === "material.add"
    ? !!MATERIAL_MODELS.find((m) => m.name === material.model)?.strain
    : material.kind === "strain";

/**
 * True if a command list has an elastic-plastic material, with the
 * equivalent plastic strain; not a material with other state variables, e.g. of a
 * Prony series.
 */
export const hasPlasticity = (commands: readonly Command[]): boolean =>
  commands.some(
    (c) =>
      c.command === "material.add" &&
      !!MATERIAL_MODELS.find((m) => m.name === c.model)?.plastic,
  );

/**
 * True if a command list has a material with the Mullins effect: of the
 * registry, or a strain energy function of a file.
 */
export const hasMullins = (commands: readonly Command[]): boolean =>
  commands.some(
    (c) => (c.command === "material.add" || isFunction(c)) && "mullins" in c,
  );

/**
 * What is wrong with the parameters of a material beyond the schema, with the field:
 * lists of values that need the same number of values (like `problems` of
 * felupe_studio.materials).
 */
export function materialProblems(
  material: Material,
): { message: string; field: string }[] {
  const model = MATERIAL_MODELS.find((m) => m.name === material.model);
  const values = material.parameters as Record<string, unknown>;
  const keys = model?.sameLength ?? [];
  const lengths = new Set(
    keys.flatMap((k) => (Array.isArray(values[k]) ? [values[k].length] : [])),
  );
  return lengths.size > 1
    ? [
        {
          message: `${keys.join(" and ")} need the same number of values.`,
          // at the later list, like the error of the form
          field: `parameters.${keys.at(-1)}`,
        },
      ]
    : [];
}
