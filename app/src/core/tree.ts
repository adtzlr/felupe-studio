// Browser tree derived from the command list, the validation issues and the
// optional check report of the worker.
import type { CheckReport } from "./checks";
import type { Command, RigidAdd } from "./commands";
import type { Issue, Kind } from "./validate";
import { KINDS } from "./validate";
import { describeLoadcase } from "./loadcases";
import { describeSolver } from "./solvers";
import { describeSymmetry } from "./symmetry";
import { offIn } from "./steps";
import {
  boundaryQuantity,
  rampedQuantity,
  unitOf,
  unitsOf,
  unitsText,
  valueWithUnit,
} from "./units";
import { LOAD_CASE_LABELS } from "./materialcurves";
import { functionName, MATERIAL_MODELS } from "./materials";
import { describeParameter } from "./parameters";
import {
  CONVERT_CELLS,
  dimensions,
  isConstruction,
  tagNames,
  usersOf,
} from "./meshtools";

export interface TreeNode {
  /** Unique id: the object name, or `group:<kind>` for a group. */
  id: string;
  label: string;
  kind: Kind | "group";
  /** Short description, e.g. the file of a mesh or the model of a material. */
  detail?: string;
  /** Number of children of a group. */
  count?: number;
  /** An icon other than the one of the kind, e.g. of a control point. */
  icon?: string;
  /** Validation issues and check messages of this object. */
  issues: string[];
  children: TreeNode[];
}

/**
 * The groups of the browser: by kind, the control points and the rigid surfaces
 * (#219) in groups of their own.
 */
const GROUPS: { kind: Kind | "point" | "contact"; label: string }[] = [
  { kind: "settings", label: "Settings" },
  { kind: "parameter", label: "Parameters" },
  { kind: "mesh", label: "Meshes" },
  { kind: "merge", label: "Merge" },
  { kind: "pointset", label: "Point Sets" },
  { kind: "point", label: "Points" },
  { kind: "rigid", label: "Rigid Surfaces" },
  { kind: "faceset", label: "Face Sets" },
  { kind: "material", label: "Materials" },
  { kind: "measurement", label: "Measurements" },
  { kind: "section", label: "Sections" },
  { kind: "boundary", label: "Boundaries" },
  { kind: "constraint", label: "Constraints" },
  { kind: "contact", label: "Contacts" },
  { kind: "load", label: "Loads" },
  { kind: "pressure", label: "Pressures" },
  { kind: "surfaceload", label: "Surface Loads" },
  { kind: "bodyforce", label: "Body Forces" },
  { kind: "step", label: "Steps" },
  { kind: "job", label: "Jobs" },
];

const AXES = ["x", "y", "z"] as const;

/** The commands of the model and its units, for the details of a command. */
interface DetailContext {
  commands: readonly Command[];
  units: ReturnType<typeof unitsOf>;
  length: string | undefined;
}

type Detail<C extends Command["command"]> = (
  cmd: Extract<Command, { command: C }>,
  context: DetailContext,
) => string;

/** The parts of a detail that are given, joined by a dot. */
const joined = (...parts: unknown[]) => parts.filter(Boolean).join(" · ");

/** A point as text with the unit of length, e.g. `(0, 1, 0) mm`. */
const at = (coordinates: readonly unknown[], length: string | undefined) =>
  valueWithUnit(`(${coordinates.join(", ")})`, length);

/** The constrained components, e.g. `x, z`, in the order of the axes. */
const components = (constrained: readonly string[]) =>
  AXES.filter((a) => constrained.includes(a)).join(", ");

/**
 * The detail of a Cartesian constraint (#421): its points, its constrained
 * directions with e1 (in 3D also e2) and its displacement if not zero, e.g.
 * `bottom · 3 of e1 (0.87, 0, -0.5) · u = -0.1 mm`.
 */
const cartesianDetail: Detail<"cartesian.add"> = (cmd, { units }) => {
  const value = cmd.value ?? 0;
  const zero = Array.isArray(value) ? !value.some((v) => v !== 0) : value === 0;
  const unit = unitOf("displacement", units);
  const frame = `e1 (${cmd.e1.join(", ")})${cmd.e2 ? ` e2 (${cmd.e2.join(", ")})` : ""}`;
  return joined(
    cmd.points,
    `${[...cmd.constrained].sort().join(", ")} of ${frame}`,
    !zero && `u = ${valueWithUnit(valueText(value), unit)}`,
  );
};

/**
 * The detail of a cylindrical constraint (#422): its points, its constrained
 * directions about its axis (through its center, if not the origin) and its
 * displacement if not zero, e.g. `end · r, θ, z about (1, 0, 0) · u = (0, 0.5, 0) mm`.
 */
const cylindricalDetail: Detail<"cylindrical.add"> = (cmd, { units }) => {
  const value = cmd.value ?? 0;
  const zero = Array.isArray(value) ? !value.some((v) => v !== 0) : value === 0;
  const unit = unitOf("displacement", units);
  const labels = (["r", "theta", "z"] as const)
    .filter((d) => (cmd.constrained as readonly string[]).includes(d))
    .map((d) => (d === "theta" ? "θ" : d))
    .join(", ");
  const axis = cmd.axis ? `(${cmd.axis.join(", ")})` : "z";
  const center = cmd.center?.some((v) => v !== 0)
    ? ` through (${cmd.center.join(", ")})`
    : "";
  return joined(
    cmd.points,
    `${labels} about ${axis}${center}`,
    !zero && `u = ${valueWithUnit(valueText(value), unit)}`,
  );
};

/** One value, or one value per constrained component of a boundary (#225). */
const valueText = (v: unknown) =>
  Array.isArray(v) ? `(${v.join(", ")})` : String(v);

const pointsetDetail: Detail<"pointset.add"> = ({ select }, { length }) => {
  if ("value" in select)
    return `${select.axis} == ${valueWithUnit(String(select.value), length)}`;
  if ("bound" in select) return `${select.axis} == ${select.bound}`;
  if ("radius" in select) {
    const { radius, axis, center } = select;
    const through = center?.some((c) => c !== 0)
      ? ` through ${at(center, length)}`
      : "";
    return `r = ${valueWithUnit(String(radius), length)} about ${axis}${through}`;
  }
  if ("points" in select) {
    const [first, ...rest] = select.points;
    return rest.length
      ? `${select.points.length} nodes`
      : `node ${at(first, length)}`;
  }
  if ("surface" in select) return "outer surface";
  if ("section" in select) return `of ${select.section}`;
  return `${select.ids.length} points`;
};

const rigidDetail: Detail<"rigid.add"> = (cmd, { length }) =>
  joined(rigidShape(cmd, length), cmd.rotation && `rotation ${cmd.rotation}`);

const rigidShape = (cmd: RigidAdd, length?: string) => {
  const shape = cmd.shape as {
    normal?: number[];
    radius?: number;
    axis?: number[];
    inside?: boolean;
  };
  const where = `at ${at(cmd.coordinates, length)}`;
  if (shape.normal) return `plane n = (${shape.normal.join(", ")}) · ${where}`;
  return [
    `cylinder r = ${valueWithUnit(String(shape.radius), length)}`,
    `axis (${shape.axis!.join(", ")})`,
    ...(shape.inside ? ["inside"] : []),
    where,
  ].join(" · ");
};

const facesetDetail: Detail<"faceset.add"> = (
  { section, select },
  { length },
) => {
  if ("axis" in select)
    return `${section} · ${select.axis} == ${valueWithUnit(String(select.value), length)}`;
  const n = select.centers.length;
  return `${section} · ${n} ${n === 1 ? "face" : "faces"}`;
};

const boundaryDetail: Detail<"boundary.add"> = (cmd, { commands, units }) => {
  // one value for all constrained components, or one per component (#225)
  const value = cmd.value ?? 0;
  const zero = Array.isArray(value) ? !value.some((v) => v !== 0) : value === 0;
  const unit = unitOf(boundaryQuantity(commands, cmd.pointset), units);
  const text = zero ? "" : ` = ${valueWithUnit(valueText(value), unit)}`;
  return `${cmd.pointset} · ${components(cmd.constrained)}${text}`;
};

/**
 * The detail of a step: its ramp, and the boundaries, constraints and loads that
 * are off in it (#393).
 */
const stepDetail: Detail<"step.add"> = (step, { commands, units }) => {
  const { ramp } = step;
  const off = offIn(step, commands);
  const items = (ramp?.items ?? []).map((i) => {
    // the column of a table (#684), times its factor
    if (i.column !== undefined) {
      const factor = i.factor === undefined ? "" : ` × ${valueText(i.factor)}`;
      return `${i.target}: column ${valueText(i.column)}${factor}`;
    }
    const unit = unitOf(rampedQuantity(commands, i.target), units);
    const from = valueText(i.start ?? 0);
    return `${i.target}: ${from} to ${valueWithUnit(valueText(i.end), unit)}`;
  });
  // the duration of the step (#683), or the time column of its table (#684)
  if (ramp?.duration !== undefined)
    items.push(valueWithUnit(valueText(ramp.duration), unitOf("time", units)));
  if (ramp?.table?.time_column !== undefined)
    items.push(`time: column ${ramp.table.time_column}`);
  const substeps = ramp?.table ? ramp.table.file : ramp?.num;
  return joined(
    ramp ? `${items.join(", ")} (${substeps})` : "no ramp",
    off.length && `off: ${off.join(", ")}`,
  );
};

/** The details of the commands by their type: short texts in the browser. */
const DETAILS: { [C in Command["command"]]: Detail<C> } = {
  "model.settings": (cmd) =>
    joined(
      cmd.analysis === "plane-strain"
        ? "plane strain"
        : cmd.analysis === "axisymmetric" && "axisymmetric",
      cmd.units ? unitsText(cmd.units) : "no units",
    ),
  "parameter.add": (cmd, { commands, units }) =>
    describeParameter(cmd, units, commands),
  "mesh.import": (cmd, { commands }) =>
    joined(
      cmd.file,
      cmd.tag && `tag ${cmd.tag}`,
      cmd.scale !== undefined && cmd.scale !== 1 && `× ${cmd.scale}`,
      isConstruction(cmd.name, commands) && "construction",
    ),
  "mesh.script": (cmd, { commands }) =>
    joined(
      cmd.item ? `${cmd.file} [${cmd.item}]` : cmd.file,
      cmd.tag && `tag ${cmd.tag}`,
      isConstruction(cmd.name, commands) && "construction",
    ),
  // a mesh made by a tool (ADR 0019): the tool with its inputs, its points per
  // axis, the cell tag of its inputs (#438), and whether it is a construction mesh
  "mesh.generate": (cmd, { commands }) => {
    const n = (cmd.parameters as { n?: unknown }).n;
    const points = Array.isArray(n) ? n.join(" × ") : n;
    const inputs = (cmd as { inputs?: string[] }).inputs ?? [];
    const tag = tagNames(commands).get(cmd.name);
    // the cell types of a conversion of cells, from that of its mesh (#661)
    const to =
      cmd.tool === CONVERT_CELLS && (cmd.parameters as { cell_type?: string });
    const from = to && dimensions(commands).get(inputs[0])?.cell_type;
    return joined(
      inputs.length ? `${cmd.tool} ${inputs.join(", ")}` : cmd.tool,
      to && to.cell_type && `${from ? `${from} ` : ""}→ ${to.cell_type}`,
      points !== undefined && `n = ${points}`,
      tag && `tag ${tag}`,
      isConstruction(cmd.name, commands) && "construction",
    );
  },
  "mesh.merge": (cmd) => `decimals = ${cmd.decimals}`,
  "cellset.from_tag": (cmd) => `tag = ${cmd.value}`,
  "cellset.from_file": () => "all cells",
  // the label of the model, and the Mullins effect (#346)
  "material.add": (cmd) =>
    joined(
      MATERIAL_MODELS.find((m) => m.name === cmd.model)?.label ?? cmd.model,
      "mullins" in cmd && "Mullins",
    ),
  // a material of a file (ADR 0025): its file, and if it has no volumetric part;
  // of a strain energy function (#424) its function and the Mullins effect, of a
  // strain-based function (#425) its function and its framework
  "material.script": (cmd) => {
    if (cmd.kind === "hyperelastic")
      return joined(cmd.file, functionName(cmd), cmd.mullins && "Mullins");
    if (cmd.kind === "strain")
      return joined(cmd.file, functionName(cmd), cmd.framework);
    return joined(cmd.file, cmd.volumetric === false && "no volumetric part");
  },
  // a measurement of a CSV file (ADR 0029): its file and its load case
  "measurement.import": (cmd) =>
    joined(cmd.file, LOAD_CASE_LABELS[cmd.load_case]),
  "section.add": (cmd) =>
    joined(
      cmd.material,
      cmd.formulation,
      // the volumetric part of a nearly incompressible section, if not the default
      "volumetric" in cmd &&
        cmd.volumetric !== "volume-ratio" &&
        cmd.volumetric,
    ),
  "pointset.add": pointsetDetail,
  "point.add": (cmd, { length }) => `control ${at(cmd.coordinates, length)}`,
  "rigid.add": rigidDetail,
  "faceset.add": facesetDetail,
  "load.add": (cmd, { units }) =>
    `${cmd.points} · ${valueWithUnit(`(${cmd.force.join(", ")})`, unitOf("force", units))}`,
  "pressure.add": (cmd, { units }) =>
    `${cmd.faces} · ${valueWithUnit(String(cmd.pressure), unitOf("stress", units))}`,
  // a surface load (#702): its face set and its traction, or its total force
  "surfaceload.add": (cmd, { units }) =>
    joined(
      cmd.faces,
      valueWithUnit(
        `(${cmd.load.join(", ")})`,
        unitOf(cmd.total ? "force" : "stress", units),
      ),
      cmd.total && "total",
    ),
  // a body force (#700): its section, its acceleration and its density
  "bodyforce.add": (cmd, { units }) =>
    joined(
      cmd.section,
      valueWithUnit(
        `(${cmd.acceleration.join(", ")})`,
        unitOf("acceleration", units),
      ),
      `ρ = ${valueWithUnit(String(cmd.density), unitOf("density", units))}`,
    ),
  "contact.add": (cmd) =>
    joined(
      `${cmd.points} with ${cmd.surface}`,
      cmd.friction && `μ = ${cmd.friction}`,
    ),
  // the sections of a contact between bodies (#462), or one section with itself,
  // its stress-based method (#670) and its friction (#463)
  "bodycontact.add": (cmd) =>
    joined(
      cmd.primary && cmd.primary !== cmd.section
        ? `${cmd.section} with ${cmd.primary}`
        : cmd.section,
      cmd.method === "nitsche" && "stress-based",
      cmd.self_contact && "self-contact",
      cmd.friction && `μ = ${cmd.friction}`,
    ),
  "mpc.add": (cmd) =>
    joined(
      `${cmd.points} to ${cmd.center}`,
      cmd.constrained.length < 3 && components(cmd.constrained),
      cmd.rotation && `rotation ${cmd.rotation}`,
    ),
  "cartesian.add": cartesianDetail,
  "cylindrical.add": cylindricalDetail,
  "boundary.add": boundaryDetail,
  "loadcase.add": (cmd) => describeLoadcase(cmd),
  "symmetry.add": (cmd, { length }) => describeSymmetry(cmd, length),
  "step.add": stepDetail,
  // the job that a job starts from (#572)
  "job.add": (cmd) =>
    joined(
      cmd.steps.join(", "),
      cmd.curve && `curve ${cmd.curve}`,
      // the cutback is on by default (#653)
      cmd.cutback === false && "no cutback",
      describeSolver(cmd),
      cmd.tol !== undefined && `tol ${cmd.tol}`,
      cmd.maxiter !== undefined && `maxiter ${cmd.maxiter}`,
      cmd.start && `from end of ${cmd.start}`,
    ),
};

function detail(cmd: Command, commands: readonly Command[]): string {
  // the values with the units of the model (#132)
  const units = unitsOf(commands);
  const describe = DETAILS[cmd.command] as Detail<Command["command"]>;
  return describe(cmd, { commands, units, length: unitOf("length", units) });
}

/** The issues and the check messages of the objects, by their names. */
function messagesOf(issues: readonly Issue[], report?: CheckReport) {
  const messages = new Map<string, string[]>();
  const note = (name: string, message: string) =>
    messages.set(name, [...(messages.get(name) ?? []), message]);

  for (const issue of issues) note(issue.name, issue.message);
  for (const u of report?.cells.unassigned ?? []) {
    note(u.mesh, `${u.cells} cells are not assigned to a section.`);
  }
  for (const m of report?.cells.multiple ?? []) {
    for (const section of m.sections) {
      note(
        section,
        `${m.cells} cells of mesh '${m.mesh}' are in more than one section.`,
      );
    }
  }
  for (const face of report?.interfaces ?? []) {
    if (face.hanging === 0) continue;
    const [a, b] = face.sections;
    note(a, `${face.hanging} hanging points at the interface to '${b}'.`);
    note(b, `${face.hanging} hanging points at the interface to '${a}'.`);
  }
  return messages;
}

/** The group of an object: its kind, unless it has a group of its own. */
function groupOf(
  cmd: { command: string },
  kind: Kind,
): Kind | "point" | "contact" {
  if (cmd.command === "point.add") return "point";
  if (cmd.command === "contact.add" || cmd.command === "bodycontact.add")
    return "contact";
  // cell sets without a valid mesh are shown at the top of the mesh group
  if (kind === "cellset") return "mesh";
  // symmetry planes are boundaries of all steps (#186)
  if (kind === "symmetry") return "boundary";
  return kind;
}

/** The id of the group of the tree that holds an object (`group:<kind>`). */
export function groupIdOf(cmd: { command: string }): string {
  return `group:${groupOf(cmd, KINDS[cmd.command as Command["command"]])}`;
}

/**
 * The groups of the settings, the merge setting, the control points, the face sets
 * and the measurements only if they are used.
 */
const OPTIONAL = new Set([
  "group:settings",
  "group:parameter",
  "group:merge",
  "group:point",
  "group:rigid",
  "group:contact",
  "group:faceset",
  "group:pressure",
  "group:surfaceload",
  "group:bodyforce",
  "group:constraint",
  "group:load",
  // the measurements of the tests of the materials (ADR 0029)
  "group:measurement",
]);

/** Derive the browser tree. Cell sets are children of their mesh. */
export function deriveTree(
  commands: readonly Command[],
  issues: readonly Issue[] = [],
  report?: CheckReport,
): TreeNode[] {
  const messages = messagesOf(issues, report);
  const node = (cmd: Command): TreeNode => ({
    id: cmd.name,
    label: cmd.name,
    kind: KINDS[cmd.command],
    ...(cmd.command === "point.add" ? { icon: "point" } : {}),
    ...(cmd.command === "contact.add" || cmd.command === "bodycontact.add"
      ? { icon: "contact" }
      : {}),
    detail: detail(cmd, commands),
    issues: messages.get(cmd.name) ?? [],
    children: [],
  });

  const nodes = new Map<string, TreeNode>();
  for (const cmd of commands) {
    if (!nodes.has(cmd.name)) nodes.set(cmd.name, node(cmd));
  }

  const groups = new Map(
    GROUPS.map(({ kind, label }) => [
      kind,
      {
        id: `group:${kind}`,
        label,
        kind: "group" as const,
        issues: [],
        children: [] as TreeNode[],
      },
    ]),
  );

  // a mesh that one tool takes below the mesh that it makes, with its cell sets:
  // made by tools (ADR 0019), of a file or of a script (#438)
  const users = usersOf(commands);
  const placed = new Set<string>();
  for (const cmd of commands) {
    if (placed.has(cmd.name)) continue;
    placed.add(cmd.name);
    const child = nodes.get(cmd.name)!;
    const [user, ...others] = users.get(cmd.name) ?? [];
    const parent = user && !others.length ? nodes.get(user) : undefined;
    if (child.kind === "mesh" && parent?.kind === "mesh") {
      parent.children.push(child);
      continue;
    }
    const mesh = cmd.command.startsWith("cellset.")
      ? nodes.get((cmd as { mesh: string }).mesh)
      : undefined;
    if (mesh?.kind === "mesh") mesh.children.push(child);
    else groups.get(groupOf(cmd, child.kind as Kind))!.children.push(child);
  }

  return [...groups.values()]
    .filter((g) => !OPTIONAL.has(g.id) || g.children.length > 0)
    .map((g) => ({ ...g, count: g.children.length }));
}
