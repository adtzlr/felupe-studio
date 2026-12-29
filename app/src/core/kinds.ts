// The kinds of the objects of the commands and the references between them, like
// felupe_studio.commands.
import type { Command } from "./commands";

export type CommandType = Command["command"];

export const AXES = ["x", "y", "z"] as const;

export type Kind =
  | "settings"
  | "parameter"
  | "mesh"
  | "merge"
  | "cellset"
  | "material"
  | "measurement"
  | "section"
  | "pointset"
  | "rigid"
  | "faceset"
  | "boundary"
  | "symmetry"
  | "constraint"
  | "load"
  | "pressure"
  | "surfaceload"
  | "bodyforce"
  | "step"
  | "job";

/**
 * The commands of the files next to a project (ADR 0007), like `FILES` of
 * felupe_studio.commands.
 */
export const FILE_COMMANDS: readonly string[] = [
  "mesh.import",
  "mesh.script",
  "material.script",
  "measurement.import",
];

/**
 * The names of the files next to the project that a command uses: its `file`, or
 * of a step the file of the table of its ramp, like `files_of` of
 * felupe_studio.commands.
 */
export const filesOf = (c: Command): string[] => {
  if (FILE_COMMANDS.includes(c.command) && "file" in c) return [c.file];
  if (c.command === "step.add" && c.ramp?.table) return [c.ramp.table.file];
  return [];
};

/**
 * The names of the files next to the project that a model uses, once each: of its
 * meshes, of its user-defined materials, of its measurements and of the tables of
 * its steps (like `file_names` of felupe_studio.commands, unsorted).
 */
export const projectFileNames = (commands: readonly Command[]): string[] => [
  ...new Set(commands.flatMap(filesOf)),
];

/** Commands of which a model has at most one. */
export const SINGLE: string[] = ["model.settings", "mesh.merge"];

/** Kind of object created by each command. */
export const KINDS: Record<CommandType, Kind> = {
  "mesh.import": "mesh",
  // a mesh made by a script
  "mesh.script": "mesh",
  // a mesh made by a tool of FElupe (ADR 0019)
  "mesh.generate": "mesh",
  "model.settings": "settings",
  "parameter.add": "parameter",
  "mesh.merge": "merge",
  "cellset.from_tag": "cellset",
  "cellset.from_file": "cellset",
  "material.add": "material",
  // a user-defined material of a Python file (ADR 0025), referenced by a section
  // like a material of the registry
  "material.script": "material",
  // a measurement of a CSV file (ADR 0029), not a part of the model of a job
  "measurement.import": "measurement",
  "section.add": "section",
  "pointset.add": "pointset",
  // a control point is a point set of one point (boundaries, constraints, curves)
  "point.add": "pointset",
  // a rigid surface: its reference point is used like a point set of one
  // point by boundaries and loads
  "rigid.add": "rigid",
  "faceset.add": "faceset",
  "boundary.add": "boundary",
  // a load case is referenced like a boundary (ramps of steps, curves of jobs)
  "loadcase.add": "boundary",
  // symmetry planes: boundaries of all steps, neither ramped nor a curve
  "symmetry.add": "symmetry",
  "mpc.add": "constraint",
  // a Cartesian constraint: an item of the steps like a multi-point
  // constraint, also ramped by the steps and the curve of a job
  "cartesian.add": "constraint",
  // a cylindrical constraint: like a Cartesian constraint, about an axis
  "cylindrical.add": "constraint",
  // a contact with a rigid surface: an item of the steps like a constraint
  "contact.add": "constraint",
  // a contact between bodies (felupe-contact): an item of the steps like a
  // constraint
  "bodycontact.add": "constraint",
  "load.add": "load",
  "pressure.add": "pressure",
  // a body force on a section, an item of the steps like a pressure
  "bodyforce.add": "bodyforce",
  // a surface load on a face set, an item of the steps like a pressure
  "surfaceload.add": "surfaceload",
  "step.add": "step",
  "job.add": "job",
};

/**
 * The commands of the vertices of the control points: control points and the
 * reference points of rigid surfaces.
 */
export type Vertex = "point.add" | "rigid.add";
export const VERTICES: Record<Vertex, string> = {
  "point.add": "control point",
  "rigid.add": "rigid surface",
};

/** Kinds of objects that a step can ramp (a load case is a boundary). */
export const RAMPED: readonly Kind[] = [
  "boundary",
  "load",
  "pressure",
  "surfaceload",
  "bodyforce",
];

/**
 * The constraints that a step can ramp and that can be the curve of a job: those in
 * local coordinates.
 */
export const MOVED: readonly CommandType[] = [
  "cartesian.add",
  "cylindrical.add",
];

/**
 * Whether a reference to objects of these kinds takes the object of a command: a ramp
 * and a curve take only constraints that a step can move.
 */
export function takes(kinds: readonly Kind[], command: CommandType): boolean {
  const kind = KINDS[command];
  if (!kinds.includes(kind)) return false;
  return (
    kind !== "constraint" ||
    !kinds.includes("boundary") ||
    MOVED.includes(command)
  );
}

/**
 * The names of the kinds of references in the messages, if not the kinds
 * themselves: the curve of a job is a constraint only of a Cartesian or cylindrical
 * constraint.
 */
export const REFERENCE_NAMES: Record<string, string> = {
  "job.add curve": "boundary, load, Cartesian or cylindrical constraint",
  // the loads of a step: point loads, pressures, surface loads and body
  // forces
  "step.add loads": "load, pressure, surface load or body force",
};

/** The name of a kind in the messages. */
export const kindName = (kind: Kind) =>
  kind === "rigid"
    ? "rigid surface"
    : kind === "bodyforce"
      ? "body force"
      : kind === "surfaceload"
        ? "surface load"
        : kind;

/** The kind or kinds of objects that a reference may point to. */
export type RefKind = Kind | readonly Kind[];

/** The kinds of a reference as a list. */
export const kindsOf = (kind: RefKind): readonly Kind[] =>
  typeof kind === "string" ? [kind] : kind;

/**
 * References of a command: field (or a path of fields, joined by dots) → [kind or
 * kinds, is a list].
 */
export const REFERENCES: Partial<
  Record<CommandType, Record<string, [RefKind, boolean]>>
> = {
  "mesh.script": { parameters: ["parameter", true] },
  "material.script": { parameters: ["parameter", true] },
  // the meshes that an operation of the mesh tools takes (ADR 0019)
  "mesh.generate": { inputs: ["mesh", true] },
  "cellset.from_tag": { mesh: ["mesh", false] },
  "cellset.from_file": { mesh: ["mesh", false] },
  "section.add": { cellset: ["cellset", false], material: ["material", false] },
  "faceset.add": { section: ["section", false] },
  // the points of the cells of a section, a path in the command
  "pointset.add": { "select.section": ["section", false] },
  // the reference point of a rigid surface is moved by boundaries
  "boundary.add": { pointset: [["pointset", "rigid"], false] },
  "rigid.add": { rotation: ["pointset", false] },
  "mpc.add": {
    points: ["pointset", false],
    center: ["pointset", false],
    rotation: ["pointset", false],
  },
  "cartesian.add": { points: ["pointset", false] },
  "cylindrical.add": { points: ["pointset", false] },
  "load.add": { points: [["pointset", "rigid"], false] },
  "contact.add": {
    points: [["pointset", "faceset"], false],
    surface: ["rigid", false],
  },
  // the sections of the surfaces of a contact between bodies and the point
  // sets that limit their faces
  "bodycontact.add": {
    section: ["section", false],
    primary: ["section", false],
    points: ["pointset", false],
    points_primary: ["pointset", false],
  },
  "pressure.add": { faces: ["faceset", false] },
  "surfaceload.add": { faces: ["faceset", false] },
  "bodyforce.add": { section: ["section", false] },
  "step.add": {
    sections: ["section", true],
    constraints: ["constraint", true],
    loads: [["load", "pressure", "surfaceload", "bodyforce"], true],
    // the boundaries, load cases and symmetry planes of a step
    boundaries: [["boundary", "symmetry"], true],
  },
  // the curve of a job: a boundary (force-displacement), a point load or a
  // Cartesian or cylindrical constraint (checked by a rule)
  "job.add": {
    // the job that a job starts from, created before it
    start: ["job", false],
    steps: ["step", true],
    curve: [["boundary", "load", "constraint"], false],
  },
};

/** The value of a field of a command, or of a path of fields joined by dots. */
export function valueAt(command: object, path: string): unknown {
  let value: unknown = command;
  for (const key of path.split(".")) {
    if (typeof value !== "object" || value === null || !(key in value))
      return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}
