// The view of the results of the last finished run (#28), or of a file (#414): the
// job, its substep, the quantity of the contour, the scale of the deformation and the
// undeformed ghost.
import type {
  ExportData,
  JobResult,
  Quantity,
  TensorComponent,
} from "../worker/protocol";
import { analysisOf, is2d } from "./analysis";
import type { Command } from "./resolved";
import type { JobRun } from "./jobs";
import { hasMullins, hasPlasticity } from "./materials";
import type { Series } from "./curve";
import { type Units, unitsOf } from "./units";

/** The components of the strain and the stress tensors (#720). */
export const TENSOR_COMPONENTS: readonly TensorComponent[] = [
  "11",
  "22",
  "33",
  "12",
  "23",
  "13",
];

/** The quantities of the contour, in groups. */
export const QUANTITY_GROUPS: {
  label: string;
  options: { id: Quantity; label: string }[];
}[] = [
  {
    label: "Displacement",
    options: [
      { id: "displacement", label: "Displacement (magnitude)" },
      { id: "displacement_x", label: "Displacement x" },
      { id: "displacement_y", label: "Displacement y" },
      { id: "displacement_z", label: "Displacement z" },
    ],
  },
  {
    label: "Logarithmic strain",
    options: [
      { id: "strain_max", label: "Max. principal strain" },
      { id: "strain_mid", label: "Mid. principal strain" },
      { id: "strain_min", label: "Min. principal strain" },
      ...TENSOR_COMPONENTS.map((c) => ({
        id: `strain_${c}` as const,
        label: `Strain ${c[0] === c[1] ? c : `γ${c}`} (material)`,
      })),
    ],
  },
  {
    label: "Cauchy stress",
    options: [
      { id: "stress_max", label: "Max. principal stress" },
      { id: "stress_mid", label: "Mid. principal stress" },
      { id: "stress_min", label: "Min. principal stress" },
      { id: "stress_mises", label: "Von Mises stress" },
      ...TENSOR_COMPONENTS.map((c) => ({
        id: `stress_${c}` as const,
        label: `Stress ${c}`,
      })),
    ],
  },
  {
    label: "Plasticity",
    options: [{ id: "plastic_strain", label: "Equivalent plastic strain" }],
  },
  {
    label: "Mullins effect",
    options: [{ id: "mullins_energy", label: "Max. strain energy density" }],
  },
  {
    label: "Contact",
    options: [
      { id: "contact_status", label: "Contact status" },
      { id: "contact_pressure", label: "Contact pressure" },
    ],
  },
];

/**
 * The categories of the discrete quantities (#669), the labels of their values 0,
 * 1, …: the contact status of the points, of all contacts.
 */
export const CATEGORIES: Partial<Record<Quantity, readonly string[]>> = {
  contact_status: ["Not in contact", "In contact"],
};

/**
 * Whether a model has contacts, and so a contact status (#669) and a contact
 * pressure (#719): contacts between bodies (#462) or with rigid surfaces (#220).
 */
export const hasContacts = (commands: readonly Command[]): boolean =>
  commands.some(
    (c) => c.command === "bodycontact.add" || c.command === "contact.add",
  );

/** The label of a quantity, e.g. "Von Mises stress" (its id if it is unknown). */
export const quantityLabel = (quantity: string): string =>
  isFileData(quantity)
    ? dataLabel(quantity)
    : (QUANTITY_GROUPS.flatMap((group) => group.options).find(
        (option) => option.id === quantity,
      )?.label ?? quantity);

/** Whether a quantity is further data of a file of results (#659). */
export const isFileData = (quantity: string): quantity is `data:${string}` =>
  quantity.startsWith("data:");

/**
 * The label of further data of a file (#659), like `data_label()` of
 * `felupe_studio.resultfile`: e.g. "Damage", "Deformation Gradient 12" or
 * "Velocity (magnitude)".
 */
export function dataLabel(quantity: string): string {
  const rest = quantity.slice("data:".length);
  const colon = rest.lastIndexOf(":");
  if (colon < 0) return rest;
  const [name, component] = [rest.slice(0, colon), rest.slice(colon + 1)];
  return component === "magnitude"
    ? `${name} (magnitude)`
    : `${name} ${component}`;
}

/**
 * The quantities that are zero in 2D: the displacement in z (#175) and the
 * components 23 and 13 of the tensors (#720).
 */
const OUT_OF_PLANE = /_(z|23|13)$/;

/**
 * The quantities of the contour of a model: none that is zero in 2D (#175), the
 * equivalent plastic strain only with an elastic-plastic material (#191), the
 * maximum strain energy density only with a material with the Mullins effect (#346),
 * the contact status (#669) and the contact pressure (#719) only with contacts.
 */
export function quantityGroups(
  commands: readonly Command[],
): typeof QUANTITY_GROUPS {
  const planar = is2d(analysisOf(commands));
  const offered: Record<string, boolean> = {
    Plasticity: hasPlasticity(commands),
    "Mullins effect": hasMullins(commands),
    Contact: hasContacts(commands),
  };
  return QUANTITY_GROUPS.filter((group) => offered[group.label] ?? true).map(
    (group) => ({
      ...group,
      options: group.options.filter((o) => !planar || !OUT_OF_PLANE.test(o.id)),
    }),
  );
}

/** Data of an export of the results to choose (#720). */
export interface ExportChoice {
  id: ExportData;
  label: string;
  hint?: string;
  /** A quantity of the contour of the data: a model without it has no such data. */
  quantity: Quantity;
}

const EXPORT_CHOICES: readonly ExportChoice[] = [
  { id: "strain", label: "Principal strains", quantity: "strain_max" },
  { id: "stress", label: "Principal stresses", quantity: "stress_max" },
  { id: "mises", label: "Von Mises stress", quantity: "stress_mises" },
  {
    id: "plastic",
    label: "Equivalent plastic strain",
    quantity: "plastic_strain",
  },
  {
    id: "mullins",
    label: "Max. strain energy density",
    quantity: "mullins_energy",
  },
  { id: "contact", label: "Contact status", quantity: "contact_status" },
  { id: "pressure", label: "Contact pressure", quantity: "contact_pressure" },
  {
    id: "strain_tensor",
    label: "Strain tensor (material)",
    hint: "Shear components ε, not γ = 2 ε",
    quantity: "strain_11",
  },
  { id: "stress_tensor", label: "Stress tensor", quantity: "stress_11" },
];

/** The data that an export of the results of a model has by default (#720). */
export const EXPORT_DEFAULT: readonly ExportData[] = EXPORT_CHOICES.map(
  (c) => c.id,
).filter((id) => !id.endsWith("_tensor"));

/** The data of an export to choose from, of the quantities of a model (#720). */
export const exportChoices = (groups: typeof QUANTITY_GROUPS): ExportChoice[] =>
  EXPORT_CHOICES.filter((choice) =>
    groups.some((g) => g.options.some((o) => o.id === choice.quantity)),
  );

/**
 * What the results have of their model: its sections, whether it is 2D, its units
 * and the quantities of the contour.
 */
export interface ResultModel {
  sections: string[];
  planar: boolean;
  units?: Units;
  groups: typeof QUANTITY_GROUPS;
}

/**
 * What the results of a run have of their model, from its commands, or the results
 * of a file (#414) from the file.
 */
export function resultModel(run: Finished): ResultModel {
  const file = run.imported;
  if (file)
    return {
      sections: file.sections,
      planar: file.planar,
      units: file.units ?? undefined,
      groups: [
        ...QUANTITY_GROUPS.map((group) => ({
          ...group,
          options: group.options.filter((o) => file.quantities.includes(o.id)),
        })),
        // the further point and cell data of the file (#659)
        {
          label: "Data of the file",
          options: file.quantities
            .filter(isFileData)
            .map((id) => ({ id, label: dataLabel(id) })),
        },
      ].filter((group) => group.options.length),
    };
  const { commands } = run;
  return {
    sections: sectionsOf(commands),
    planar: is2d(analysisOf(commands)),
    units: unitsOf(commands),
    groups: quantityGroups(commands),
  };
}

export interface ResultView {
  job: string;
  /** The substep, counted from 0 over all steps of the job (#656). */
  substep: number;
  quantity: Quantity;
  /** The scale of the displacements of the deformed shape. */
  scale: number;
  /** Show the undeformed shape as a transparent ghost. */
  undeformed: boolean;
  /** Show the force-displacement curve (of a job with a curve boundary). */
  curve: boolean;
  /**
   * The quantities of the axes of the curve (#197), by default the force over the
   * displacement of the component with the largest displacement.
   */
  curveX?: Series;
  curveY?: Series;
  /**
   * The control point whose curve the curve shows (#472); by default the curve
   * boundary of the job, else its first control point.
   */
  curveOf?: string;
  /**
   * The sections whose values give the automatic range of the contour (#377); none
   * or empty for all sections. A part of the view, not of the stored settings of
   * the contour: the names belong to a project.
   */
  rangeSections?: string[];
}

export type Finished = Extract<JobRun, { state: "finished" }>;

/** The number of substeps of a job of a finished run. */
export const substepsOf = (run: Finished, job: string): number =>
  run.results[job]?.substeps ?? 0;

/**
 * How the substeps are played (#141): in a loop (after the last substep the first
 * one) or back and forth (after the last substep the one before, after the first
 * substep the second one; the ends are shown once).
 */
export type PlayMode = "loop" | "bounce";

/** The direction of playing: forward (+1) or backward (-1). */
export type Direction = 1 | -1;

/**
 * The substep after a substep of a job with a number of substeps and the direction
 * after it: looping, or back and forth in the mode "bounce".
 */
export function advance(
  substep: number,
  total: number,
  mode: PlayMode = "loop",
  direction: Direction = 1,
): [number, Direction] {
  if (mode === "loop" || total < 2) {
    return [substep >= total - 1 ? 0 : substep + 1, 1];
  }
  // turn at an end, also from a substep beyond it
  const turned: Direction =
    substep >= total - 1 ? -1 : substep <= 0 ? 1 : direction;
  return [substep + turned, turned];
}

/** The substep after a substep of a job with a number of substeps, looping (#141). */
export const nextSubstep = (substep: number, total: number): number =>
  advance(substep, total)[0];

/**
 * The substeps of the next steps after a substep (in the order of playing, each
 * once and without itself), e.g. to load ahead: looping, or back and forth in the
 * mode "bounce".
 */
export function substepsAhead(
  substep: number,
  total: number,
  count: number,
  mode: PlayMode = "loop",
  direction: Direction = 1,
): number[] {
  const ahead: number[] = [];
  let state: [number, Direction] = [substep, direction];
  for (let i = 0; i < count; i++) {
    state = advance(state[0], total, mode, state[1]);
    if (state[0] !== substep && !ahead.includes(state[0])) ahead.push(state[0]);
  }
  return ahead;
}

/**
 * The view of a finished run: the choices of a previous view are kept, the substep
 * is the last one of the job (the final state). Without a previous view, the given
 * choices are those of the first one (e.g. without the curve on a phone, #378). A
 * quantity that the results do not have, e.g. of a file (#414), is the first one
 * they have: the displacement, or e.g. a strain of a file without it (#659).
 */
export function viewOf(
  run: Finished,
  previous: Partial<ResultView> | undefined,
): ResultView {
  const jobs = Object.keys(run.results);
  const job =
    previous?.job && jobs.includes(previous.job)
      ? previous.job
      : (jobs[0] ?? "");
  const view: ResultView = {
    quantity: "displacement",
    scale: 1,
    undeformed: true,
    curve: true,
    ...previous,
    job,
    substep: substepsOf(run, job) - 1,
  };
  const { groups, sections } = resultModel(run);
  const offered = groups.some((group) =>
    group.options.some((o) => o.id === view.quantity),
  );
  if (!offered) view.quantity = groups[0]?.options[0]?.id ?? "displacement";
  // a removed or renamed section leaves the sections of the range (#377)
  if (view.rangeSections) {
    const kept = view.rangeSections.filter((s) => sections.includes(s));
    if (kept.length) view.rangeSections = kept;
    else delete view.rangeSections;
  }
  return view;
}

/** The names of the sections of the commands of a run, in their order. */
export const sectionsOf = (commands: readonly Command[]): string[] =>
  commands.flatMap((c) => (c.command === "section.add" ? [c.name] : []));

/**
 * The step (its name, counted from 1) and the substep in the step (counted from 0,
 * #656) of a substep of the job.
 */
export function stepOf(
  run: Finished,
  job: string,
  substep: number,
): { name: string; step: number; substep: number; substeps: number } {
  const plan = run.progress.plan[job] ?? [];
  const command = run.commands.find(
    (c): c is Extract<Command, { command: "job.add" }> =>
      c.command === "job.add" && c.name === job,
  );
  let rest = substep;
  for (let i = 0; i < plan.length; i++) {
    if (rest < plan[i] || i === plan.length - 1) {
      return {
        name: command?.steps[i] ?? `step ${i + 1}`,
        step: i + 1,
        substep: rest,
        substeps: plan[i],
      };
    }
    rest -= plan[i];
  }
  return { name: "", step: 1, substep, substeps: substep + 1 };
}

/**
 * The component of a curve whose displacement changes most over the substeps of the
 * job (its range), e.g. x of a job that moves there and back in x after an earlier
 * job moved it in y (FElupe ex07, the last displacement is 0 in x); of a curve of one
 * substep its largest displacement. Of equal displacements the one with the largest
 * force of the last substep, e.g. the axial force of a spring that is compressed and
 * then sheared by as much.
 */
export function largestAxis(result: JobResult): number {
  const rows = result.x ?? [];
  const last = rows.at(-1) ?? [];
  const force = result.y?.at(-1) ?? [];
  const size = (row: readonly (number | null)[], i: number) =>
    Math.abs(row[i] ?? 0);
  const range = (i: number) => {
    if (rows.length < 2) return size(last, i);
    const values = rows.flatMap((row) => (row[i] == null ? [] : [row[i]!]));
    return values.length ? Math.max(...values) - Math.min(...values) : 0;
  };
  const ranges = last.map((_, i) => range(i));
  let axis = 0;
  ranges.forEach((u, i) => {
    const best = ranges[axis];
    const tie = Math.abs(u - best) <= 1e-9 * Math.max(u, best);
    if (tie ? size(force, i) > size(force, axis) : u > best) axis = i;
  });
  return axis;
}

/**
 * The displacement and the force of a characteristic curve at a substep (counted
 * from 0; the last one by default), of a component (by default the one whose
 * displacement changes most, `largestAxis`).
 */
export function curvePoint(
  result: JobResult,
  substep?: number,
  axis = largestAxis(result),
) {
  const index = substep ?? (result.x?.length ?? 0) - 1;
  const x = result.x?.[index];
  const y = result.y?.[index];
  if (!x || !y) return undefined;
  const [u, f] = [x[axis], y[axis]];
  if (u === null || f === null) return undefined;
  return { axis: "xyz"[axis] ?? String(axis), u, f };
}

/** A number for labels: four significant digits, exponential if very large or small. */
export const formatValue = (value: number) =>
  Math.abs(value) >= 1e4 || (value !== 0 && Math.abs(value) < 1e-3)
    ? value.toExponential(3)
    : String(Number(value.toPrecision(4)));

/**
 * The XDMF file of the results of a job among the chosen files and the others,
 * those of its data, e.g. of HDF5 (#659); or a ZIP archive of them, as exported.
 * Throws without exactly one XDMF file or archive.
 */
export function resultFiles<T extends { name: string }>(
  files: T[],
): { file: T; data: T[] } {
  const xdmf = files.filter((f) => /\.(xdmf|zip)$/i.test(f.name));
  if (xdmf.length !== 1)
    throw new Error(
      "Choose one XDMF file of results (.xdmf) with the HDF5 files of its " +
        "data (.h5) if it has any, or their ZIP archive (.xdmf.zip).",
    );
  return { file: xdmf[0], data: files.filter((f) => f !== xdmf[0]) };
}
