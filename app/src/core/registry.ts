// Registry of labels, hints and defaults for the commands. The structure of a form
// (fields, types, ranges, variants) comes from the command schema, see form.ts; this
// file only adds what the schema does not know.
import { BRAND } from "../app";
import { analysisOf, is2d } from "./analysis";
import type { Command } from "./commands";
import { fits, fitting, formulationOf } from "./formulations";
import { isMaterial } from "./materials";
import { CONVERT_CELLS, conversions, dimensions } from "./meshtools";
import type { CommandType, Kind } from "./validate";

export interface FieldInfo {
  label: string;
  /** Short explanation shown below the field. */
  hint?: string;
  /** Shown in an empty optional field, usually what happens without a value. */
  placeholder?: string;
  /** Initial value of a required field of a new object. */
  default?: unknown;
  /**
   * A column of rows (an array of objects) whose objects may appear only once,
   * e.g. a step ramps a boundary only once.
   */
  unique?: boolean;
  /**
   * The key of a field without which this one has no effect, e.g. the friction of
   * the elastic slip (#463): grayed out while that field is empty or zero, with its
   * value kept.
   */
  needs?: string;
  /**
   * A field with an effect only at a value of another one, e.g. the elastic slip of
   * the penalty method of a contact between bodies (#670): grayed out at other
   * values (*Only with the penalty method*), with its value kept. `fallback` is the
   * value without one.
   */
  only?: { key: string; value: string; fallback?: string; label: string };
  /**
   * Rows whose columns go by another field, e.g. the ramped items of a step by its
   * table (#684): with a value of `key`, the rows are like `row` (a column of the
   * table instead of a start and an end value) and new rows start from it; without
   * one, the columns `without` are not shown. The rows are converted when the
   * field is set or removed.
   */
  rowsBy?: { key: string; row: Record<string, unknown>; without: string[] };
}

export type Tab = "mesh" | "materials" | "sections" | "loads" | "steps";

export interface CommandInfo {
  /** Label of the command, e.g. on the ribbon. */
  label: string;
  /** Ribbon tab of the command. */
  tab: Tab;
  /** Prefix of suggested names, e.g. `material` gives `material_1`. */
  prefix: string;
  /** Fields by their path in the command, e.g. `parameters.mu`. */
  fields: Record<string, FieldInfo>;
  /** Labels of the options of a field: enum values, material models, variants. */
  options?: Record<string, Record<string, string>>;
  /** At most one object of this command per model. */
  single?: boolean;
  /** Noun of a new object in dialogs, if not its kind (a load case is a boundary). */
  noun?: string;
  /**
   * A menu of the ribbon of this command and the next ones of its tab with the same
   * menu, e.g. *Constraints* (#454), like the variants of a command of the same
   * `x-group` of the schema. A command of a menu has no variants of its own groups.
   */
  menu?: string;
  /**
   * Adjust the defaults of a new object to the model, e.g. a section takes a cell
   * set without a section. Values of a preset (e.g. of a button of the ribbon) are
   * applied afterwards.
   */
  initial?: (
    draft: Record<string, unknown>,
    commands: readonly Command[],
    preset: Record<string, unknown>,
  ) => Record<string, unknown>;
  /**
   * Why the model does not offer the command, if so, e.g. a cylindrical constraint
   * in an axisymmetric model (#422).
   */
  unavailable?: (commands: readonly Command[]) => string | undefined;
}

/**
 * A new conversion of cells (#661) converts to the first cell type that the cells of
 * its mesh convert to, e.g. `hexahedron20` of hexahedrons; none while the cell type
 * is unknown, e.g. of a file before its read.
 */
function initialConversion(
  draft: Record<string, unknown>,
  commands: readonly Command[],
): Record<string, unknown> {
  const parameters = (draft.parameters ?? {}) as Record<string, unknown>;
  if (draft.tool !== CONVERT_CELLS || parameters.cell_type !== undefined)
    return draft;
  const [input] = (draft.inputs ?? []) as string[];
  const [target] = conversions(dimensions(commands).get(input)?.cell_type);
  return target === undefined
    ? draft
    : { ...draft, parameters: { ...parameters, cell_type: target } };
}

/** The components x and y of a 2D model (#175), instead of all three. */
/** New model settings take the units of the brand, if it has some (ADR 0020). */
function brandUnits(draft: Record<string, unknown>): Record<string, unknown> {
  const units = BRAND.defaults?.units;
  return units && draft.units === undefined ? { ...draft, units } : draft;
}

function planar(
  draft: Record<string, unknown>,
  commands: readonly Command[],
): Record<string, unknown> {
  return is2d(analysisOf(commands))
    ? { ...draft, constrained: ["x", "y"] }
    : draft;
}

/**
 * A new constraint connects the latest point set (of the mesh) to the latest
 * control point, if there are such objects.
 */
function initialConstraint(
  draft: Record<string, unknown>,
  commands: readonly Command[],
): Record<string, unknown> {
  const sets = commands.filter((c) => c.command === "pointset.add");
  const points = commands.filter((c) => c.command === "point.add");
  return {
    ...planar(draft, commands),
    ...(sets.length ? { points: sets.at(-1)!.name } : {}),
    ...(points.length ? { center: points.at(-1)!.name } : {}),
  };
}

/**
 * A new Cartesian constraint (#421) takes the latest point set; in a 2D model, it
 * holds the points normal to e1 (direction 2, e.g. a support on an inclined line
 * along e1).
 */
function initialCartesian(
  draft: Record<string, unknown>,
  commands: readonly Command[],
): Record<string, unknown> {
  const sets = commands.filter((c) => c.command === "pointset.add");
  return {
    ...draft,
    ...(is2d(analysisOf(commands))
      ? { e1: [1, 0, 0], constrained: ["2"] }
      : {}),
    ...(sets.length ? { points: sets.at(-1)!.name } : {}),
  };
}

/**
 * A new cylindrical constraint (#422) takes the latest point set, and of a point set
 * on a cylinder its axis and center (#181, e.g. of a picked cylinder, #189); it
 * holds the points radially, like a rigid sleeve.
 */
function initialCylindrical(
  draft: Record<string, unknown>,
  commands: readonly Command[],
): Record<string, unknown> {
  const set = commands.filter((c) => c.command === "pointset.add").at(-1);
  if (!set) return draft;
  const select = set.select;
  if (!("radius" in select)) return { ...draft, points: set.name };
  const axis = ["x", "y", "z"].map((a) => (a === select.axis ? 1 : 0));
  const planar = is2d(analysisOf(commands));
  return {
    ...draft,
    points: set.name,
    ...(select.center ? { center: select.center } : {}),
    ...(planar ? {} : { axis }),
  };
}

/**
 * A new contact (#220) takes the latest rigid surface and the latest face set (or
 * point set, without face sets).
 */
function initialContact(
  draft: Record<string, unknown>,
  commands: readonly Command[],
): Record<string, unknown> {
  const latest = (command: string) =>
    commands.filter((c) => c.command === command).at(-1)?.name;
  const points = latest("faceset.add") ?? latest("pointset.add");
  const surface = latest("rigid.add");
  return {
    ...draft,
    ...(points ? { points } : {}),
    ...(surface ? { surface } : {}),
  };
}

/**
 * A new contact between bodies (#462) takes the last section as its section and the
 * section before it as its primary one, e.g. a rubber pad meshed after the plate.
 */
function initialBodyContact(
  draft: Record<string, unknown>,
  commands: readonly Command[],
): Record<string, unknown> {
  const sections = commands.filter((c) => c.command === "section.add");
  const [primary, section] = sections.slice(-2).map((s) => s.name);
  if (section === undefined)
    return primary ? { ...draft, section: primary } : draft;
  return { ...draft, section, primary };
}

/** A new pressure or surface load (#702) takes the last face set. */
function initialPressure(
  draft: Record<string, unknown>,
  commands: readonly Command[],
): Record<string, unknown> {
  const sets = commands.filter((c) => c.command === "faceset.add");
  return sets.length ? { ...draft, faces: sets.at(-1)!.name } : draft;
}

/** A new body force (#700) takes the last section. */
function initialBodyForce(
  draft: Record<string, unknown>,
  commands: readonly Command[],
): Record<string, unknown> {
  const sections = commands.filter((c) => c.command === "section.add");
  return sections.length ? { ...draft, section: sections.at(-1)!.name } : draft;
}

/** A new face set takes the last section. */
function initialFaceSet(
  draft: Record<string, unknown>,
  commands: readonly Command[],
): Record<string, unknown> {
  const sections = commands.filter((c) => c.command === "section.add");
  return sections.length ? { ...draft, section: sections.at(-1)!.name } : draft;
}

/**
 * The first cell set without a section, and a material and a formulation that fit
 * (ADR 0024): the formulation of a button of the ribbon with the latest material
 * that it takes, else the first formulation that takes the material, e.g. u-p-J of
 * an incompressible material.
 */
function initialSection(
  draft: Record<string, unknown>,
  commands: readonly Command[],
  preset: Record<string, unknown>,
): Record<string, unknown> {
  const used = new Set(
    commands.flatMap((c) => (c.command === "section.add" ? [c.cellset] : [])),
  );
  const free = commands.find(
    (c) =>
      (c.command === "cellset.from_tag" || c.command === "cellset.from_file") &&
      !used.has(c.name),
  );
  const next = { ...draft };
  if (free) next.cellset = free.name;
  // of the registry and of files (ADR 0025)
  const materials = commands.filter(isMaterial);
  const chosen =
    typeof preset.formulation === "string"
      ? formulationOf(preset.formulation)
      : undefined;
  if (chosen) {
    const material = [...materials].reverse().find((m) => fits(chosen, m));
    if (material) next.material = material.name;
    return next;
  }
  const material = materials.find((m) => m.name === next.material);
  const formulation = material && fitting(material);
  if (formulation) next.formulation = formulation.name;
  return next;
}

export const KIND_LABELS: Record<Kind, string> = {
  settings: "Settings",
  parameter: "Parameter",
  mesh: "Mesh",
  merge: "Merge",
  cellset: "Cell set",
  material: "Material",
  measurement: "Measurement",
  section: "Section",
  pointset: "Point set",
  rigid: "Rigid surface",
  faceset: "Face set",
  boundary: "Boundary",
  symmetry: "Symmetry",
  constraint: "Constraint",
  load: "Load",
  pressure: "Pressure",
  surfaceload: "Surface load",
  bodyforce: "Body force",
  step: "Step",
  job: "Job",
};

const AXES = { x: "x", y: "y", z: "z" };

// the framework of a strain-based material (#191), of the registry or of a file
// (#425)
const FRAMEWORK: Record<string, FieldInfo> = {
  framework: {
    label: "Framework",
    hint: "Strain and stress measures of a strain-based material (fem.MaterialStrain)",
    placeholder: "small-strain",
  },
  strain_exponent: {
    label: "Strain exponent m",
    hint: "Seth-Hill strain exponent: 0 logarithmic (Hencky), 1 Biot, 2 Green-Lagrange",
    default: 0,
  },
};
const FRAMEWORKS = {
  "small-strain": "Small strain",
  "total-lagrange": "Total Lagrange (large rotations)",
  "co-rotational": "Co-rotational (Biot strain)",
  "seth-hill": "Seth-Hill (strain exponent m)",
};

// the volumetric part U(J) of a bulk modulus, of a section u-p-J (#134) and of a
// material with a bulk modulus (#708)
const VOLUMETRIC = {
  "volume-ratio": "Volume ratio: K/2 (J − 1)²",
  stretch: "Stretch: 9K/2 (J^⅓ − 1)²",
  log: "Logarithm: K/2 ln(J)²",
};

export const REGISTRY: Record<CommandType, CommandInfo> = {
  "mesh.import": {
    label: "Import mesh",
    tab: "mesh",
    prefix: "mesh",
    fields: {
      file: { label: "File", hint: "Mesh file, read with meshio" },
      tag: {
        label: "Cell tag",
        hint: "Integer cell data that defines the cell sets, e.g. material or gmsh:physical",
        placeholder: "none",
      },
      cell_type: {
        label: "Cell type",
        hint: "Solid cell type, if the file contains several",
        placeholder: "the only one",
      },
      scale: {
        label: "Scale",
        hint: "Coordinate factor, e.g. 1000 to convert m to mm",
        placeholder: "1",
      },
      color: {
        label: "Color",
        hint: "Mesh color in the viewport (Color by: Meshes)",
        placeholder: "automatic",
      },
    },
  },
  // a mesh made by a Python script with the parameters of the model (#182)
  // the labels, hints and defaults of the tools and their parameters are in the
  // registry of the mesh tools of the schema (ADR 0019)
  "mesh.generate": {
    label: "Mesh tool",
    tab: "mesh",
    prefix: "mesh",
    initial: initialConversion,
    fields: {
      tool: { label: "Tool", default: "Cube" },
      inputs: { label: "Mesh", hint: "Mesh created by an earlier tool" },
      "parameters.axis": { label: "Axis" },
      "parameters.normalize": {
        label: "Normalize",
        hint: "Keep the shape of the ends; runouts become indents",
      },
      "parameters.cell_type": {
        label: "To cell type",
        hint: "A cell type that the cells of the mesh convert to",
      },
      "parameters.midfaces": {
        label: "Midfaces",
        hint: "Add face and volume midpoints (hexahedron27, quad9)",
      },
      color: {
        label: "Color",
        hint: "Mesh color in the viewport (Color by: Meshes)",
        placeholder: "automatic",
      },
    },
  },
  "mesh.script": {
    label: "Mesh script",
    tab: "mesh",
    prefix: "mesh",
    fields: {
      file: {
        label: "Script",
        hint: "Python file of the project that defines a variable mesh",
        placeholder: "e.g. bushing.py",
      },
      parameters: {
        label: "Parameters",
        hint: "Parameters passed to the script as variables",
        placeholder: "all",
      },
      item: {
        label: "Item",
        hint: "Key in a dict of meshes, e.g. soft",
        placeholder: "none (one mesh)",
      },
      tag: {
        label: "Cell tag",
        hint: "Integer cell data of the meshio mesh that defines the cell sets",
        placeholder: "none",
      },
      cell_type: {
        label: "Cell type",
        hint: "Solid cell type, if the mesh contains several",
        placeholder: "the only one",
      },
      color: {
        label: "Color",
        hint: "Mesh color in the viewport (Color by: Meshes)",
        placeholder: "automatic",
      },
    },
  },
  "mesh.merge": {
    label: "Merge points",
    tab: "mesh",
    prefix: "merge",
    single: true,
    fields: {
      decimals: {
        label: "Decimals",
        hint: "Merge points whose coordinates agree to this number of decimals",
        default: 6,
      },
    },
  },
  "cellset.from_tag": {
    label: "Cell set from tag",
    tab: "mesh",
    // the menu Cell set of the ribbon, of the ways to a cell set (#544)
    menu: "Cell set",
    prefix: "cells",
    fields: {
      mesh: { label: "Mesh" },
      value: { label: "Tag value", default: 1 },
      // an own color (#376), like that of a mesh (#336)
      color: {
        label: "Color",
        hint: "Cell set color in the viewport (Color by: Cell sets)",
        placeholder: "automatic",
      },
    },
  },
  "cellset.from_file": {
    label: "Cell set of a mesh",
    tab: "mesh",
    menu: "Cell set",
    prefix: "cells",
    fields: {
      mesh: { label: "Mesh" },
      // an own color (#376), like that of a mesh (#336)
      color: {
        label: "Color",
        hint: "Cell set color in the viewport (Color by: Cell sets)",
        placeholder: "automatic",
      },
    },
  },
  "material.add": {
    label: "Material",
    tab: "materials",
    prefix: "material",
    // the labels, hints and defaults of the models and their parameters are in the
    // material registry of the schema (x-label, description, default)
    fields: {
      model: { label: "Model", default: "NeoHooke" },
      ...FRAMEWORK,
      // an option of the hyperelastic materials (#346)
      mullins: {
        label: "Mullins effect",
        hint: "Stress softening after the first loading (Ogden-Roxburgh)",
      },
      // the kind of the volumetric part of a bulk modulus (#708)
      volumetric: {
        label: "Volumetric part",
        hint: "Volumetric strain energy U(J) with the bulk modulus K",
        placeholder: "volume-ratio",
      },
    },
    options: { framework: FRAMEWORKS, volumetric: VOLUMETRIC },
  },
  // a user-defined material of a Python file (ADR 0025): the label of its kind is
  // in the schema (x-label), like the models of the registry
  "material.script": {
    label: "User-defined material",
    tab: "materials",
    prefix: "material",
    fields: {
      // the kinds of user-defined materials, with the labels of the schema (#424)
      kind: { label: "Kind", default: "constitutive" },
      // Download template of the hint is a link that saves the template (#453)
      file: {
        label: "Script",
        hint: "Python file of the project, e.g. from Download template",
        placeholder: "e.g. material.py",
      },
      // a function of a file (#424, #425): its arguments are fields of their own,
      // from the run of the file; the placeholder is its default name of the schema
      function: {
        label: "Function",
        hint: "Function name in the script",
      },
      mullins: {
        label: "Mullins effect",
        hint: "Stress softening after the first loading (Ogden-Roxburgh)",
      },
      nstatevars: {
        label: "State variables",
        hint: "Number of state variables of a function with the argument statevars",
      },
      // a strain-based function of a file (#425): the shapes of its state
      // variables and its framework, like a strain-based model of the registry
      statevars: {
        label: "State variables",
        hint: "Shapes as in fem.MaterialStrain, e.g. (1, (3, 3)) for a scalar and a tensor",
        placeholder: "none",
      },
      ...FRAMEWORK,
      parameters: {
        label: "Parameters",
        hint: "Parameters passed to the script as variables",
        placeholder: "all",
      },
      volumetric: {
        label: "Volumetric part",
        hint: "The umat includes a volumetric part, e.g. a bulk modulus. Use formulation u with it, u-p-J without it",
      },
    },
    options: { framework: FRAMEWORKS },
  },
  // a measurement of a CSV file next to the project (ADR 0029): the format of the
  // file is detected, its fields are for the files that are read wrongly
  "measurement.import": {
    label: "Measurement",
    tab: "materials",
    prefix: "measurement",
    fields: {
      file: {
        label: "File",
        hint: "CSV file of a test, e.g. an export of the test machine",
        placeholder: "e.g. tension.csv",
      },
      load_case: { label: "Load case", default: "ux" },
      x_column: {
        label: "Column of the stretch",
        hint: "Column of the horizontal axis, the first column is 1",
        default: 1,
      },
      x_quantity: { label: "Quantity", default: "stretch" },
      gauge_length: {
        label: "Gauge length",
        hint: "Undeformed length L of the measured part, λ = 1 + Δl/L",
      },
      y_column: {
        label: "Column of the force",
        hint: "Column of the vertical axis, the first column is 1",
        default: 2,
      },
      y_quantity: { label: "Quantity", default: "stress" },
      area: {
        label: "Cross section",
        hint: "Undeformed area A of a force, P = N/A",
      },
      factor: {
        label: "Factor",
        hint: "Factor of the stress or force, e.g. 1000 for kN in a model in N",
        placeholder: "1",
      },
      delimiter: { label: "Delimiter", placeholder: "detected" },
      decimal: { label: "Decimal separator", placeholder: "detected" },
      skip_rows: {
        label: "Header rows",
        hint: "Rows before the data",
        placeholder: "detected",
      },
    },
    options: {
      load_case: {
        ux: "Uniaxial tension or compression",
        ps: "Planar shear",
        bx: "Equi-biaxial tension",
      },
      x_quantity: {
        stretch: "Stretch l/L",
        strain: "Strain Δl/L",
        strain_percent: "Strain in %",
        displacement: "Displacement Δl",
      },
      y_quantity: {
        stress: "Nominal stress N/A",
        force: "Force N",
      },
      delimiter: {
        comma: "Comma",
        semicolon: "Semicolon",
        tab: "Tab",
        space: "Spaces",
      },
      decimal: { point: "Point", comma: "Comma" },
    },
  },
  "section.add": {
    label: "Section",
    tab: "sections",
    prefix: "section",
    fields: {
      cellset: { label: "Cell set" },
      material: { label: "Material" },
      // the hint of a formulation says when to use it (x-hint of the schema, #420)
      formulation: { label: "Formulation", default: "u" },
      bulk: {
        label: "Bulk modulus",
        hint: "Bulk modulus of the volumetric part (fem.NearlyIncompressible)",
        default: 5000,
      },
      volumetric: {
        label: "Volumetric part",
        hint: "Volumetric strain energy U(J) with bulk modulus K",
        placeholder: "volume-ratio",
      },
      // the parameters of a third medium with the mixed field θ
      // (fem.ThirdMediumContactMixed)
      gamma: {
        label: "Scaling γ",
        hint: "Scaling factor of the strain energy density of the material",
        default: 1e-5,
      },
      alpha_r: {
        label: "Regularization α_r",
        hint: "Regularization of the gradient of the field θ",
        default: 1e-4,
      },
      p_r: {
        label: "Penalty p_r",
        hint: "Penalty of the constraint θ = F − 1",
        default: 1e-2,
      },
      // an own color (#376), like that of a mesh (#336)
      color: {
        label: "Color",
        hint: "Section color in the viewport (Color by: Sections)",
        placeholder: "automatic",
      },
    },
    // the labels and the hints of the formulations are in the formulation registry
    // of the schema (x-label, x-hint, ADR 0024)
    options: { volumetric: VOLUMETRIC },
    initial: initialSection,
  },
  "pointset.add": {
    label: "Point set",
    tab: "mesh",
    prefix: "points",
    fields: {
      select: { label: "Select" },
      "select.axis": { label: "Axis", default: "x" },
      "select.value": { label: "Coordinate", default: 0 },
      "select.bound": {
        label: "Bound",
        hint: "Bounding box of the section meshes, updated when they change",
        default: "max",
      },
      "select.radius": {
        label: "Radius",
        hint: "Distance of the points from the axis",
        default: 1,
      },
      "select.center": {
        label: "Center",
        hint: "Point on the cylinder axis",
        placeholder: "0, 0, 0",
      },
      "select.atol": { label: "Tolerance", placeholder: "1e-8" },
      "select.surface": { label: "Surface", default: true },
      "select.section": {
        label: "Section",
        hint: "All points of the section, e.g. a rigid part moved by boundaries",
      },
      "select.points": {
        label: "Nodes",
        hint: "One point per line: x, y, z",
        default: [],
      },
      "select.ids": {
        label: "Point ids",
        hint: "Separated by commas",
        default: [],
      },
    },
    options: {
      select: {
        axis: "By coordinate",
        bound: "At a bound",
        radius: "On a cylinder",
        surface: "On the outer surface",
        section: "Of a section",
        points: "By nodes",
        ids: "By point ids",
      },
      "select.axis": AXES,
      "select.bound": { min: "Minimum", max: "Maximum" },
    },
  },
  "faceset.add": {
    label: "Face set",
    tab: "mesh",
    prefix: "faces",
    fields: {
      section: {
        label: "Section",
        hint: "Boundary faces of this section",
      },
      select: { label: "Select" },
      "select.axis": { label: "Axis", default: "x" },
      "select.value": { label: "Coordinate", default: 0 },
      "select.atol": { label: "Tolerance", placeholder: "default" },
      "select.centers": {
        label: "Centers",
        hint: "Face centers, one per line: x, y, z",
        default: [],
      },
    },
    options: {
      select: {
        axis: "By coordinate",
        centers: "By centers",
      },
      "select.axis": AXES,
    },
    initial: initialFaceSet,
  },
  "boundary.add": {
    label: "Boundary",
    tab: "loads",
    prefix: "boundary",
    fields: {
      pointset: { label: "Point set" },
      constrained: { label: "Constrained", default: ["x", "y", "z"] },
      value: {
        label: "Value",
        hint: "Prescribed displacement, one value or one per constrained component (x, y, z), e.g. 0.5, -0.1. Empty means 0",
        placeholder: "0",
      },
    },
    options: {
      constrained: AXES,
    },
    initial: planar,
  },
  "loadcase.add": {
    label: "Load case",
    tab: "loads",
    prefix: "loadcase",
    noun: "load case",
    fields: {
      type: { label: "Type", default: "uniaxial" },
      axis: {
        label: "Axis",
        hint: "Loading or shear direction",
        placeholder: "x",
      },
      second: {
        label: "Second axis",
        hint: "Biaxial: also loaded. Planar: held at constant width",
        placeholder: "y",
      },
      normal: {
        label: "Normal",
        hint: "Normal of the sheared end faces",
        placeholder: "y",
      },
      clamped: {
        label: "Clamped",
        hint: "Rigid end faces without transverse displacements",
      },
      symmetry: {
        label: "Symmetry planes",
        hint: "Symmetry planes at x = 0, y = 0 and z = 0. Otherwise, the opposite faces are at the smallest coordinates",
      },
      compression: {
        label: "Compression",
        hint: "Normal displacement of the moving face, held constant",
        placeholder: "0",
      },
    },
    options: {
      axis: AXES,
      second: AXES,
      normal: AXES,
    },
  },
  "symmetry.add": {
    label: "Symmetry",
    tab: "loads",
    prefix: "symmetry",
    fields: {
      axes: {
        label: "Planes normal to",
        hint: "Zero normal displacement on each plane; other components are free",
        default: ["x"],
      },
      x: { label: "x of the plane", placeholder: "0" },
      y: { label: "y of the plane", placeholder: "0" },
      z: { label: "z of the plane", placeholder: "0" },
    },
    options: {
      axes: AXES,
    },
  },
  "model.settings": {
    label: "Model settings",
    tab: "mesh",
    prefix: "settings",
    single: true,
    initial: brandUnits,
    fields: {
      // the type of the model (#175): 3D, or 2D in the xy-plane
      analysis: {
        label: "Analysis",
        hint: "Axisymmetric: x is the axis of rotation, y the radius, forces are totals over the circumference. Plane strain: forces per unit thickness",
        placeholder: "3d",
      },
      units: {
        label: "Units",
        hint: "Units of the input values. Values are not converted",
      },
      "units.length": { label: "Length", default: "mm" },
      "units.force": { label: "Force", default: "N" },
      // the model in single precision (ADR 0016, #297)
      precision: {
        label: "Precision",
        hint: "Single precision (float32) halves the memory. Accuracy depends on the model and is estimated in the job panel. Use double precision for steel bonded to rubber",
        placeholder: "double",
      },
    },
    options: {
      analysis: {
        "3d": "3D",
        "plane-strain": "Plane strain (2D)",
        axisymmetric: "Axisymmetric (2D)",
      },
      precision: {
        double: "Double (float64)",
        single: "Single (float32)",
      },
      "units.length": { mm: "mm", m: "m" },
      "units.force": { N: "N", kN: "kN" },
    },
  },
  // a parameter of the model (#180), e.g. a dimension of a mesh made by a script
  "parameter.add": {
    label: "Parameter",
    tab: "mesh",
    prefix: "parameter",
    fields: {
      value: { label: "Value", default: 1 },
      quantity: {
        label: "Quantity",
        hint: "Physical quantity; sets the unit from the model settings",
        placeholder: "none (no unit)",
      },
      min: { label: "Minimum", placeholder: "none" },
      max: { label: "Maximum", placeholder: "none" },
      step: {
        label: "Step",
        hint: "Step size, e.g. of a slider",
        placeholder: "none",
      },
      integer: {
        label: "Integer",
        hint: "E.g. a number of layers or cells",
      },
      description: {
        label: "Description",
        hint: "Short description",
        placeholder: "e.g. Radius of the disc",
      },
    },
    options: {
      quantity: { length: "Length", force: "Force", stress: "Stress" },
    },
  },
  "point.add": {
    label: "Control point",
    tab: "loads",
    prefix: "control",
    noun: "control point",
    fields: {
      coordinates: {
        label: "Coordinates",
        hint: "x, y, z. Independent of the mesh nodes, e.g. a center offset from its face",
        default: [0, 0, 0],
      },
    },
  },
  "rigid.add": {
    label: "Rigid surface",
    tab: "loads",
    prefix: "rigid",
    noun: "rigid surface",
    fields: {
      coordinates: {
        label: "Reference point",
        hint: "x, y, z of a point on the plane or axis. Boundaries on this point move the surface",
        default: [0, 0, 0],
      },
      shape: { label: "Shape" },
      "shape.normal": {
        label: "Normal",
        hint: "Outward normal, towards the contacting points",
        default: [0, 0, 1],
      },
      "shape.radius": { label: "Radius", default: 1 },
      "shape.axis": {
        label: "Axis",
        hint: "Axis direction",
        default: [0, 0, 1],
      },
      "shape.inside": {
        label: "Inside",
        hint: "Points inside the cylinder (tube); otherwise outside (roller)",
      },
      rotation: {
        label: "Rotation point",
        hint: "Control point whose values are rotations about the reference point in rad",
        placeholder: "none (rotations locked)",
      },
    },
    options: {
      shape: { normal: "Plane", radius: "Cylinder" },
    },
  },
  "mpc.add": {
    label: "Multi-point constraint",
    tab: "loads",
    menu: "Constraints",
    prefix: "mpc",
    noun: "constraint",
    fields: {
      points: { label: "Points", hint: "Connected points" },
      center: {
        label: "Center point",
        hint: "Control point or single-point point set",
      },
      constrained: {
        label: "Connected",
        hint: "Components that follow the center point. All components with a rotation point",
        default: ["x", "y", "z"],
      },
      multiplier: {
        label: "Multiplier",
        hint: "Penalty factor for relative displacements",
        placeholder: "1000",
      },
      rotation: {
        label: "Rotation point",
        hint: "Control point whose values are rotations in rad",
        placeholder: "none (rotations locked)",
      },
    },
    options: { constrained: AXES },
    initial: initialConstraint,
  },
  // a Cartesian constraint (#421): points held or moved in rotated directions
  "cartesian.add": {
    label: "Cartesian constraint",
    tab: "loads",
    menu: "Constraints",
    prefix: "cartesian",
    noun: "Cartesian constraint",
    fields: {
      points: { label: "Points", hint: "Held or moved points" },
      e1: {
        label: "e1",
        hint: "First direction of any length, e.g. the normal of an inclined plane",
        default: [0, 0, 1],
      },
      e2: {
        label: "e2",
        hint: "Orthogonal to e1; e3 = e1 × e2. Not used in 2D (e1 rotated by 90°)",
        placeholder: "0, 1, 0",
      },
      constrained: {
        label: "Constrained",
        hint: "Held or moved directions; others are free. E.g. 1 for a plane normal to e1",
        default: ["1"],
      },
      value: {
        label: "Displacement",
        hint: "One value or one per constrained direction (1, 2, 3). Empty means 0. Step ramps apply it",
        placeholder: "0",
      },
      multiplier: {
        label: "Multiplier",
        hint: "Penalty factor per point and direction",
        placeholder: "1000",
      },
    },
    options: { constrained: { "1": "1 (e1)", "2": "2 (e2)", "3": "3 (e3)" } },
    initial: initialCartesian,
  },
  // a cylindrical constraint (#422): points held or moved radially, around and along
  // an axis
  "cylindrical.add": {
    label: "Cylindrical constraint",
    tab: "loads",
    menu: "Constraints",
    prefix: "cylindrical",
    noun: "cylindrical constraint",
    fields: {
      points: {
        label: "Points",
        hint: "Held or moved points, e.g. on a cylinder. Exclude points on the axis when held radially or circumferentially",
      },
      center: {
        label: "Center",
        hint: "Point on the axis",
        placeholder: "0, 0, 0",
      },
      axis: {
        label: "Axis",
        hint: "Axis direction of any length. In 2D, the axis is z",
        placeholder: "0, 0, 1",
      },
      constrained: {
        label: "Constrained",
        hint: "Held or moved directions; others are free. E.g. r for a rigid sleeve",
        default: ["r"],
      },
      value: {
        label: "Displacement",
        hint: "One value or one per constrained direction (r, θ, z). Empty means 0. For θ, the arc length at radius R (rotation u / R). Step ramps apply it",
        placeholder: "0",
      },
      multiplier: {
        label: "Multiplier",
        hint: "Penalty factor per point and direction",
        placeholder: "1000",
      },
    },
    options: {
      constrained: {
        r: "r (radial)",
        theta: "θ (around the axis)",
        z: "z (along the axis)",
      },
    },
    initial: initialCylindrical,
    unavailable: (commands) =>
      analysisOf(commands) === "axisymmetric"
        ? "Not available in axisymmetric models. Use a boundary to hold or move points radially (y) or axially (x)."
        : undefined,
  },
  // a contact with a rigid surface (#220) and a contact between bodies (#462): the
  // menu Contact of the ribbon
  "contact.add": {
    label: "Rigid surface contact",
    tab: "loads",
    menu: "Contact",
    prefix: "contact",
    noun: "contact",
    fields: {
      points: {
        label: "Points",
        hint: "Face set or point set that may touch the surface",
      },
      surface: { label: "Rigid surface" },
      friction: {
        label: "Friction",
        hint: "Coulomb friction coefficient",
        placeholder: "0 (none)",
      },
      multiplier: {
        label: "Multiplier",
        hint: "Penalty factor, relative to the mean stiffness at the points",
        placeholder: "1",
      },
      elastic_slip: {
        label: "Elastic slip",
        hint: "Allowed slip of sticking points, e.g. 1 % of a cell",
        placeholder: "none",
      },
    },
    initial: initialContact,
  },
  // a contact between the surfaces of sections (felupe-contact, #462): the
  // arguments of SolidBodyContact, with the hints of its documentation
  "bodycontact.add": {
    label: "Contact between bodies",
    tab: "loads",
    menu: "Contact",
    prefix: "contact",
    noun: "contact between bodies",
    fields: {
      section: {
        label: "Section",
        hint: "Secondary surface: the softer, finer meshed body, e.g. the rubber",
      },
      primary: {
        label: "Primary section",
        hint: "Primary surface. If empty, the bodies of the section contact each other",
        placeholder: "the same section",
      },
      points: {
        label: "Points",
        hint: "Limit the faces of the section to a point set",
        placeholder: "all faces on the outline",
      },
      points_primary: {
        label: "Primary points",
        hint: "Limit the faces of the primary section to a point set",
        placeholder: "all faces on the outline",
      },
      // the stress-based contact, Nitsche's method (#670)
      method: {
        label: "Method",
        hint: "Penalty: springs between the surfaces. Stress-based (Nitsche's method): the contact pressure from the stresses of the bodies, with much less penetration",
        placeholder: "penalty",
      },
      penalty: {
        label: "Penalty",
        hint: "Contact pressure per unit penetration (stress-based: per unit gap)",
        placeholder: "estimated",
      },
      penalty_scale: {
        label: "Penalty scale",
        hint: "Factor of the estimated penalty. Increase to reduce penetration, decrease if Newton-Raphson does not converge. Stress-based needs no large one",
        placeholder: "10",
      },
      smoothing: {
        label: "Smoothing",
        hint: "Transition length of the penalty; 0 disables smoothing",
        placeholder: "1 % of a face",
      },
      two_pass: {
        label: "Two-pass",
        hint: "Evaluate both surfaces as secondary, each with half the contact (stress-based: weighted by the stiffness of the bodies). Unbiased, but twice the time. Off by default, on for stress-based",
      },
      max_distance: {
        label: "Max. distance",
        hint: "Maximum penetration of the contact search in the last converged state, plus the motion within a substep. Keep it below the body thickness",
        placeholder: "1 face",
      },
      max_gap: {
        label: "Max. gap",
        hint: "Largest gap in front of the primary surface that the contact search considers. A stress-based contact may act at small gaps under compression",
        placeholder: "half a face",
        only: {
          key: "method",
          value: "nitsche",
          fallback: "penalty",
          label: "the stress-based method",
        },
      },
      candidates: {
        label: "Candidates",
        hint: "Primary faces searched per point",
        placeholder: "8",
      },
      tolerance: {
        label: "Tolerance",
        hint: "Tolerance of the natural coordinates of a valid projection",
        placeholder: "0.1",
      },
      facing: {
        label: "Facing",
        hint: "Minimum opposition of the normals of touching faces; -1 disables the check",
        placeholder: "0.1",
      },
      self_contact: {
        label: "Self-contact",
        hint: "Faces of one body may touch each other, e.g. the walls of a flattened tube",
      },
      geometric_stiffness: {
        label: "Geometric stiffness",
        hint: "Required for quadratic convergence of Newton-Raphson",
      },
      // the friction (#463)
      friction: {
        label: "Friction",
        hint: "Coulomb friction coefficient. A point slides once its tangential traction exceeds this value times the contact pressure",
        placeholder: "0, frictionless",
      },
      elastic_slip: {
        label: "Elastic slip",
        hint: "Slip at which a sticking point starts to slide. Decrease to reduce slip, increase if Newton-Raphson does not converge",
        placeholder: "1 % of a face",
        needs: "friction",
        only: {
          key: "method",
          value: "penalty",
          fallback: "penalty",
          label: "the penalty method",
        },
      },
      penalty_tangential: {
        label: "Tangential penalty",
        hint: "Constant tangential traction per unit slip; replaces the elastic slip",
        placeholder: "by the elastic slip",
        needs: "friction",
      },
      symmetric: {
        label: "Symmetric",
        hint: "Use the symmetric part of the friction stiffness, for minres and cg. Converges more slowly",
        needs: "friction",
        only: {
          key: "method",
          value: "penalty",
          fallback: "penalty",
          label: "the penalty method",
        },
      },
    },
    options: {
      method: {
        penalty: "Penalty (springs)",
        nitsche: "Stress-based (Nitsche)",
      },
    },
    initial: initialBodyContact,
  },
  "load.add": {
    label: "Point load",
    tab: "loads",
    prefix: "load",
    noun: "load",
    fields: {
      points: {
        label: "Points",
        hint: "Point set, control point or rigid surface",
      },
      force: {
        label: "Force",
        hint: "fx, fy, fz per point, scaled by step ramps",
        default: [0, 0, 0],
      },
    },
  },
  "pressure.add": {
    label: "Pressure",
    tab: "loads",
    prefix: "pressure",
    fields: {
      faces: { label: "Faces", hint: "Face set" },
      pressure: {
        label: "Pressure",
        hint: "Per deformed area, positive towards the faces, scaled by step ramps",
        default: 0,
      },
    },
    initial: initialPressure,
  },
  "surfaceload.add": {
    label: "Surface load",
    tab: "loads",
    prefix: "surfaceload",
    noun: "surface load",
    fields: {
      faces: { label: "Faces", hint: "Face set" },
      load: {
        label: "Load",
        hint: "Traction tx, ty, tz per undeformed area, or the total force of the faces; scaled by step ramps",
        default: [0, 0, 0],
      },
      total: {
        label: "Total force",
        hint: "The load is the total force of the faces, spread over their undeformed area",
      },
    },
    initial: initialPressure,
  },
  "bodyforce.add": {
    label: "Body force",
    tab: "loads",
    prefix: "bodyforce",
    noun: "body force",
    fields: {
      section: { label: "Section", hint: "Section whose cells carry the load" },
      acceleration: {
        label: "Acceleration",
        hint: "ax, ay, az, e.g. gravity (0, 0, -9810) in mm/s², scaled by step ramps",
        default: [0, 0, -9810],
      },
      density: {
        label: "Density",
        hint: "Mass per undeformed volume, e.g. 7.85e-9 t/mm³ (steel) or 1.2e-9 t/mm³ (rubber)",
        default: 1e-9,
      },
    },
    initial: initialBodyForce,
  },
  "step.add": {
    label: "Step",
    tab: "steps",
    prefix: "step",
    fields: {
      sections: { label: "Sections", placeholder: "all" },
      constraints: { label: "Constraints", placeholder: "all" },
      loads: { label: "Loads", placeholder: "all" },
      // steps that switch boundaries on and off (#393)
      boundaries: {
        label: "Boundaries",
        hint: "Active boundaries, load cases and symmetry planes. Inactive ones release their points",
        placeholder: "all",
      },
      switched_on: {
        label: "Switched on",
        hint: "Initial value of boundaries activated in this step: the displacement of their points at the start of the step or the job. Ramps add to it",
        placeholder: "step",
      },
      ramp: { label: "Ramp" },
      "ramp.num": { label: "Increments", default: 5 },
      // the time of the step (#683)
      "ramp.duration": {
        label: "Duration",
        hint: "Time of the step from its start, for time-dependent materials. Without it, the step takes no time",
        placeholder: "none",
      },
      "ramp.items": {
        label: "Ramped",
        hint: "Boundaries, load cases or loads (as a force factor), each from start to end value, or by a column of the table times a factor. A boundary accepts one value or column per constrained component (x, y, z), e.g. 0.5, -0.1",
        // Linear or Table (#684): the columns of a table instead of start and end
        rowsBy: { key: "ramp.table", row: { column: 1 }, without: ["column"] },
      },
      "ramp.items.target": { label: "Item", unique: true },
      "ramp.items.start": { label: "Start", placeholder: "0" },
      "ramp.items.end": { label: "End", default: 1 },
      // the columns of a table (#684)
      "ramp.items.column": { label: "Column", placeholder: "none" },
      "ramp.items.factor": { label: "Factor", placeholder: "1" },
      "ramp.table": {
        label: "Table",
        hint: "A CSV file next to the project: each row is a substep, the items take its columns",
      },
      "ramp.table.file": { label: "File", placeholder: "e.g. history.csv" },
      "ramp.table.time_column": {
        label: "Time column",
        hint: "Column of the time of the step, from its first row, instead of a duration",
        placeholder: "none",
      },
      "ramp.table.delimiter": { label: "Delimiter", placeholder: "detected" },
      "ramp.table.decimal": {
        label: "Decimal separator",
        placeholder: "detected",
      },
      "ramp.table.skip_rows": {
        label: "Header rows",
        hint: "Rows before the data",
        placeholder: "detected",
      },
    },
    options: {
      switched_on: {
        step: "At the start of the step",
        job: "At the start of the job",
      },
      "ramp.table.delimiter": {
        comma: "Comma",
        semicolon: "Semicolon",
        tab: "Tab",
        space: "Spaces",
      },
      "ramp.table.decimal": { point: "Point", comma: "Comma" },
    },
  },
  "job.add": {
    label: "Job",
    tab: "steps",
    prefix: "job",
    fields: {
      start: {
        label: "Start from",
        hint: "Continue from the end state of an earlier job: displacements, state variables and boundary values",
        placeholder: "undeformed model",
      },
      steps: { label: "Steps" },
      curve: {
        label: "Curve",
        hint: "Reaction force over displacement of a boundary, load case or point load",
        placeholder: "none",
      },
      tol: {
        label: "Tolerance",
        hint: "Newton tolerance: residual forces relative to the reaction forces (or the pressure and contact forces)",
        placeholder: "0.01",
      },
      maxiter: {
        label: "Max. iterations",
        hint: "Newton iterations per substep; with the cutback, a substep that needs more is retried with a smaller increment",
        placeholder: "8",
      },
      solver: {
        label: "Linear solver",
        hint: "Solver of the linear systems. Default: faer (felupe-faer)",
      },
      "solver.type": { label: "Type", default: "superlu" },
      "solver.method": {
        label: "Method",
        hint: "cg requires a positive definite matrix, minres a symmetric one",
        default: "minres",
      },
      "solver.rtol": {
        label: "Rel. tolerance",
        hint: "Relative to the residual forces",
        placeholder: "tolerance / 100",
      },
      "solver.maxiter": {
        label: "Max. iterations",
        hint: "Iterations of the iterative method",
        placeholder: "SciPy",
      },
      "solver.precision": {
        label: "Precision",
        hint: "Single precision (float32) halves the memory of the factorization. Results match double precision, with a few more iterations at tight tolerances",
        placeholder: "double",
      },
      cutback: {
        label: "Cutback",
        hint: "Retry a non-converged substep with smaller increments (on by default)",
      },
      "cutback.factor": {
        label: "Factor",
        hint: "Increment reduction after a failed attempt",
        placeholder: "0.5",
      },
      "cutback.max_cutbacks": {
        label: "Max. cutbacks",
        hint: "Successive reductions; the smallest increment is factor^n",
        placeholder: "10",
      },
      "cutback.growth": {
        label: "Growth",
        hint: "Increment growth after a converged substep; 1 keeps it constant",
        placeholder: "2",
      },
    },
    options: {
      "solver.type": {
        superlu: "SuperLU (FElupe)",
        spsolve: "spsolve (SciPy)",
        pardiso: "PARDISO (local Python)",
        faer: "faer (felupe-faer)",
        iterative: "Iterative (SciPy)",
      },
      "solver.precision": {
        double: "Double (float64)",
        single: "Single (float32)",
      },
      "solver.method": {
        minres: "minres (symmetric)",
        cg: "cg (positive definite)",
        gmres: "gmres",
        bicgstab: "bicgstab",
      },
    },
  },
};
