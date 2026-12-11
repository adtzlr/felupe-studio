// The report of a project (#631): one HTML file with the model (the objects of the
// browser with the values of their fields), the jobs with their results and the
// curves of the control points as SVG, and the pictures of the views. It has a
// print stylesheet for A4, so the browser prints it as a PDF: two pictures per page,
// each as large as the page allows, with a short caption.
import type { JobResult } from "../worker/protocol";
import type { Command } from "./commands";
import type { Command as RunCommand } from "./resolved";
import {
  AXES,
  type CurveAxis,
  type CurveQuantities,
  type CurveStore,
  curveChoices,
  curveOf,
  curveQuantities,
  curveSettings,
  DEFAULT_CURVE,
  factorText,
  finitePoints,
  linePath,
  plottedPoints,
  scale,
  type Series,
  seriesLabel,
  seriesName,
  seriesOf,
  selectCurve,
  axisTicks,
} from "./curve";
import { type Draft, type FieldSpec, fieldSpecs, getValue } from "./form";
import { KINDS } from "./validate";
import { type ResolvedCommand, resolveCommands } from "./resolve";
import { deriveTree, type TreeNode } from "./tree";
import { unitOf, unitsOf, unitsText, valueWithUnit } from "./units";

/** A picture of a view (#631), e.g. of a step of a job, with its caption. */
export interface ReportPicture {
  /** A PNG as a data URL. */
  src: string;
  caption: string;
}

export interface ReportInput {
  /** The name of the project, e.g. its file name without the suffix. */
  title: string;
  /** The date of the report, as text. */
  date: string;
  /** The version of the app. */
  version: string;
  /** The commands of the model, with the expressions of the parameters. */
  commands: readonly Command[];
  /** The finished run: its commands (with the values of the expressions) and results. */
  run?: {
    commands: readonly RunCommand[];
    results: Record<string, JobResult>;
  };
  /** The options of the axes of the curves, as the curve card shows them. */
  curves?: CurveStore;
  /** The pictures of the model (undeformed). */
  model?: readonly ReportPicture[];
  /** The pictures of the results, by job. */
  pictures?: Record<string, readonly ReportPicture[]>;
  /** A note of the report, e.g. that its pictures were stopped. */
  note?: string;
}

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Text as HTML (also in an attribute). */
export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** A number as short text, e.g. 0.1 of 0.1000000000001. */
const numberText = (value: number): string =>
  Number.isInteger(value) ? String(value) : String(+value.toPrecision(6));

/** A value of a field as text: numbers short, lists with commas. */
function plainText(value: unknown): string {
  if (typeof value === "number") return numberText(value);
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    const nested = value.some(Array.isArray);
    return value.map(plainText).join(nested ? "; " : ", ");
  }
  if (value && typeof value === "object")
    return Object.entries(value)
      .map(([key, v]) => `${key} = ${plainText(v)}`)
      .join(", ");
  return "";
}

/** The label of an option of a choice, else the value. */
const optionLabel = (
  options: readonly { value: string; label: string }[],
  value: unknown,
) => options.find((o) => o.value === value)?.label ?? plainText(value);

/**
 * The text of the value of a field, with its unit; an expression of the
 * parameters with its value (#242), e.g. `2*r = 8 mm`. Undefined for a field
 * without a value.
 */
export function fieldText(
  spec: FieldSpec,
  value: unknown,
  resolved: unknown,
  unit?: string,
): string | undefined {
  if (value === undefined || value === null) return undefined;
  const input = spec.input;
  switch (input.type) {
    case "toggle":
    case "name":
      return undefined;
    case "choice":
      return optionLabel(input.options, value);
    case "variant":
      // an object of a variant: the option of its first required key
      return value && typeof value === "object"
        ? (input.options.find((o) => o.value in value)?.label ?? "")
        : optionLabel(input.options, value);
    case "multichoice":
      return Array.isArray(value)
        ? value.map((v) => optionLabel(input.options, v)).join(", ")
        : optionLabel(input.options, value);
    case "reference":
      if (Array.isArray(value) && input.labels)
        return value
          .map((v, i) => (input.labels?.[i] ? `${input.labels[i]}: ${v}` : v))
          .join(", ");
      return plainText(value);
    case "rows": {
      if (!Array.isArray(value)) return plainText(value);
      const rows = value as Draft[];
      return rows
        .map((row, i) =>
          input.columns
            .map((column) => {
              const text = fieldText(
                column,
                getValue(row, column.path),
                getValue(
                  ((resolved as Draft[] | undefined)?.[i] ?? {}) as Draft,
                  column.path,
                ),
              );
              return text === undefined ? undefined : `${column.label} ${text}`;
            })
            .filter((t) => t !== undefined)
            .join(", "),
        )
        .join("; ");
    }
    default: {
      const text = plainText(value);
      const shown =
        resolved !== undefined && plainText(resolved) !== text
          ? `${text} = ${plainText(resolved)}`
          : text;
      return valueWithUnit(shown, unit);
    }
  }
}

/** A row of the table of an object: the label of a field and its value. */
export interface ReportField {
  label: string;
  value: string;
}

/** The fields of a command with their values, as the form shows them. */
export function commandFields(
  command: Command,
  commands: readonly Command[],
  resolved?: ResolvedCommand,
): ReportField[] {
  const units = unitsOf(commands);
  const draft = command as unknown as Draft;
  let specs: FieldSpec[];
  try {
    specs = fieldSpecs(command.command, draft, {
      commands,
      editing: command.name,
    });
  } catch {
    return [];
  }
  // the value and the range of a parameter have the unit of its quantity
  const own =
    command.command === "parameter.add" ? command.quantity : undefined;
  return specs.flatMap((spec) => {
    if (spec.off) return [];
    const quantity =
      own && ["value", "min", "max", "step"].includes(spec.key)
        ? own
        : spec.quantity;
    const value = fieldText(
      spec,
      getValue(draft, spec.path),
      resolved ? getValue(resolved as unknown as Draft, spec.path) : undefined,
      unitOf(quantity, units),
    );
    return value === undefined || value === ""
      ? []
      : [{ label: spec.label, value }];
  });
}

/** An object of the model in the report: its name, its kind and its fields. */
export interface ReportObject {
  name: string;
  kind: string;
  detail?: string;
  fields: ReportField[];
}

/** A group of the browser with its objects, e.g. Materials. */
export interface ReportGroup {
  label: string;
  objects: ReportObject[];
}

/** The objects of the model by the groups of the browser, with their fields. */
export function modelGroups(commands: readonly Command[]): ReportGroup[] {
  const { commands: resolved } = resolveCommands(commands);
  const byName = new Map(commands.map((c) => [c.name, c]));
  const objectsOf = (nodes: readonly TreeNode[]): ReportObject[] =>
    nodes.flatMap((node) => {
      const command = byName.get(node.id);
      const own: ReportObject[] =
        node.kind === "group" || !command
          ? []
          : [
              {
                name: node.label,
                kind: KINDS[command.command],
                ...(node.detail ? { detail: node.detail } : {}),
                fields: commandFields(
                  command,
                  commands,
                  resolved.find((r) => r.name === command.name),
                ),
              },
            ];
      return [...own, ...objectsOf(node.children)];
    });
  return deriveTree(commands)
    .map((group) => ({
      label: group.label,
      objects: objectsOf(group.kind === "group" ? group.children : [group]),
    }))
    .filter((group) => group.objects.length > 0);
}

/** The largest absolute value of a component of the rows of a curve. */
const largest = (rows: readonly (number | null)[][] | undefined, i?: number) =>
  Math.max(
    0,
    ...(rows ?? []).flatMap((row) =>
      (i === undefined ? row : [row[i]]).map((v) =>
        v === null || !Number.isFinite(v) ? 0 : Math.abs(v),
      ),
    ),
  );

/**
 * Whether a component of a curve shows something: a displacement, or a force
 * above the round-off of the largest force of the job (of all its curves), e.g. the
 * reaction force of a fixed component. A component without both, e.g. a free
 * direction of a control point whose force is 1e-9 N, is left out of the report.
 */
function moves(result: JobResult, i: number, force: number): boolean {
  if (largest(result.x, i) > 0) return true;
  return largest(result.y, i) > 1e-6 * force;
}

/** A curve of the report: a title and the series of its axes. */
export interface ReportCurve {
  title: string;
  /** The control point, none for the curve boundary of the job. */
  point?: string;
  x: Series;
  y: Series;
}

/**
 * The curves of a job (#631): of its curve boundary the force over the displacement
 * of every component, and the same of every control point, e.g. ux–Fx, uy–Fy and
 * uz–Fz (a rotation point its moments over its rotations). A control point without
 * a force has its displacements over the substeps.
 */
export function jobCurves(
  commands: readonly RunCommand[],
  job: string,
  result: JobResult | undefined,
): ReportCurve[] {
  const force = Math.max(
    largest(result?.y),
    ...Object.values(result?.points ?? {}).map((p) => largest(p.y)),
  );
  return curveChoices(commands, job, result).flatMap((choice) => {
    const selected = selectCurve(result, choice.value || undefined);
    if (!selected) return [];
    const q = curveQuantities(commands, job, selected);
    const count = seriesOf(selected.result).filter((s) => s !== "substep");
    const components = AXES.slice(0, count.length / 2).filter((_, i) =>
      moves(selected.result, i, force),
    );
    return components.map((axis) => {
      const [x, y]: [Series, Series] = selected.forceless
        ? ["substep", `u${axis}`]
        : [`u${axis}`, `F${axis}`];
      return {
        title: `${choice.label}: ${seriesName(y, q)} over ${seriesName(x, q)}`,
        ...(choice.value ? { point: choice.value } : {}),
        x,
        y,
      };
    });
  });
}

/** The label of an axis of a chart, e.g. "2 × Force Fz [N]". */
function axisLabel(series: Series, q: CurveQuantities, axis: CurveAxis) {
  const label = seriesLabel(series, q);
  const sign = axis.negate && series !== "substep" ? "−" : "";
  const text = label.symbol
    ? `${label.quantity} ${sign}${label.symbol}${label.component}`
    : label.quantity;
  return `${factorText(axis)}${text}${label.unit ? ` [${label.unit}]` : ""}`;
}

const tickText = (value: number, log: boolean) =>
  log ? `1e${numberText(value)}` : numberText(value);

/**
 * A chart of a curve as SVG (#631): the axes with their ticks and labels and the
 * line with a dot per substep, with the options of the axes of the curve card
 * (scale, negated values, factor and range).
 */
export function curveSvg(
  commands: readonly RunCommand[],
  job: string,
  result: JobResult,
  curve: ReportCurve,
  settings = DEFAULT_CURVE,
): string {
  const selected = selectCurve(result, curve.point);
  if (!selected) return "";
  const q = curveQuantities(commands, job, selected);
  const raw = curveOf(selected.result, curve.x, curve.y);
  const line = plottedPoints(raw, settings);
  const points = finitePoints(line);
  const [width, height] = [640, 400];
  const [left, right, top, bottom] = [72, 16, 16, 52];
  const xs = axisTicks(
    points.map((p) => p.u as number),
    settings.x,
  );
  const ys = axisTicks(
    points.map((p) => p.f as number),
    settings.y,
  );
  const x = scale(xs.domain, [left, width - right]);
  const y = scale(ys.domain, [height - bottom, top]);
  const grid = [
    ...xs.ticks.map(
      (t) =>
        `<line x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="${top}" y2="${height - bottom}" class="grid"/>` +
        `<text x="${x(t).toFixed(1)}" y="${height - bottom + 18}" text-anchor="middle">${escapeHtml(tickText(t, settings.x.scale === "log"))}</text>`,
    ),
    ...ys.ticks.map(
      (t) =>
        `<line x1="${left}" x2="${width - right}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" class="grid"/>` +
        `<text x="${left - 6}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">${escapeHtml(tickText(t, settings.y.scale === "log"))}</text>`,
    ),
  ].join("");
  const dots = points
    .map(
      (p) =>
        `<circle cx="${x(p.u as number).toFixed(1)}" cy="${y(p.f as number).toFixed(1)}" r="2.5"/>`,
    )
    .join("");
  const xLabel = axisLabel(curve.x, q, settings.x);
  const yLabel = axisLabel(curve.y, q, settings.y);
  return (
    `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(curve.title)}" class="curve">` +
    grid +
    `<rect x="${left}" y="${top}" width="${width - left - right}" height="${height - top - bottom}" class="frame"/>` +
    `<path d="${linePath(line, x, y)}" class="line"/>` +
    `<g class="dots">${dots}</g>` +
    `<text x="${(left + width - right) / 2}" y="${height - 12}" text-anchor="middle" class="label">${escapeHtml(xLabel)}</text>` +
    `<text transform="translate(16 ${(top + height - bottom) / 2}) rotate(-90)" text-anchor="middle" class="label">${escapeHtml(yLabel)}</text>` +
    `</svg>`
  );
}

/** The figures of pictures, two per printed page. */
const figures = (pictures: readonly ReportPicture[]): string =>
  pictures.length
    ? `<div class="pictures">${pictures
        .map(
          (p) =>
            `<figure class="picture"><img src="${escapeHtml(p.src)}" alt="${escapeHtml(p.caption)}"/><figcaption>${escapeHtml(p.caption)}</figcaption></figure>`,
        )
        .join("")}</div>`
    : "";

const table = (fields: readonly ReportField[]): string =>
  fields.length
    ? `<table><tbody>${fields
        .map(
          (f) =>
            `<tr><th scope="row">${escapeHtml(f.label)}</th><td>${escapeHtml(f.value)}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : "";

/** The section of the model: the groups of the browser with their objects. */
function modelSection(input: ReportInput): string {
  const units = unitsOf(input.commands);
  const groups = modelGroups(input.commands)
    .map(
      (group) =>
        `<section class="group"><h3>${escapeHtml(group.label)}</h3>${group.objects
          .map(
            (o) =>
              `<div class="object"><h4>${escapeHtml(o.name)}${o.detail ? ` <span class="detail">${escapeHtml(o.detail)}</span>` : ""}</h4>${table(o.fields)}</div>`,
          )
          .join("")}</section>`,
    )
    .join("");
  return (
    `<section id="model"><h2>Model</h2>` +
    (units ? `<p>Units: ${escapeHtml(unitsText(units))}</p>` : "") +
    groups +
    figures(input.model ?? []) +
    `</section>`
  );
}

/** The section of a job: its results, its curves and its pictures. */
function jobSection(input: ReportInput, name: string): string {
  const run = input.run;
  const result = run?.results[name];
  const job = run?.commands.find(
    (c) => c.command === "job.add" && c.name === name,
  );
  const summary = result
    ? `<p>${result.substeps} substep${result.substeps === 1 ? "" : "s"}, solved in ${result.time.toFixed(2)} s.</p>`
    : `<p class="note">Not solved.</p>`;
  const charts =
    run && result
      ? jobCurves(run.commands, name, result)
          .map((curve) => {
            // the options of the axes of the curve card, by the name of the curve
            const key =
              curve.point ??
              (job?.command === "job.add" ? (job.curve ?? "") : "");
            const settings = input.curves
              ? curveSettings(input.curves, key)
              : DEFAULT_CURVE;
            return `<figure class="chart">${curveSvg(run.commands, name, result, curve, settings)}<figcaption>${escapeHtml(`${name} · ${curve.title}`)}</figcaption></figure>`;
          })
          .join("")
      : "";
  return (
    `<section class="job"><h2>Job ${escapeHtml(name)}</h2>` +
    summary +
    (charts
      ? `<h3>Curves</h3><p class="note">Components without a displacement and a force are left out.</p><div class="charts">${charts}</div>`
      : "") +
    figures(input.pictures?.[name] ?? []) +
    `</section>`
  );
}

/**
 * Whether the results are of another state of the model, e.g. of a run before a
 * change: the commands of the run differ from those of the model.
 */
export function changedSinceRun(input: ReportInput): boolean {
  if (!input.run) return false;
  const { commands } = resolveCommands(input.commands);
  return JSON.stringify(commands) !== JSON.stringify(input.run.commands);
}

/** The stylesheet of the report: on the screen and printed on A4 (#631). */
export const REPORT_CSS = `
:root { color-scheme: light; font-family: Inter, system-ui, sans-serif; font-size: 11pt; color: #1b1f24; }
body { margin: 0 auto; max-width: 960px; padding: 24px; background: #fff; }
h1 { font-size: 20pt; margin: 0 0 4px; }
h2 { font-size: 15pt; margin: 28px 0 8px; border-bottom: 1px solid #d0d7de; padding-bottom: 4px; }
h3 { font-size: 12pt; margin: 18px 0 6px; }
h4 { font-size: 11pt; margin: 12px 0 4px; }
.meta, .detail, .note, figcaption { color: #57606a; }
.detail { font-weight: normal; }
table { border-collapse: collapse; width: 100%; font-size: 10pt; }
th, td { text-align: left; vertical-align: top; padding: 2px 8px 2px 0; border-bottom: 1px solid #eaeef2; }
th { width: 35%; font-weight: 500; }
td { overflow-wrap: anywhere; }
.object { break-inside: avoid; }
figure { margin: 0; }
figcaption { font-size: 9pt; padding: 2px 0 8px; }
.pictures { display: grid; grid-template-columns: 1fr; gap: 0; }
.picture img { display: block; width: 100%; height: auto; }
.charts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 16px; }
.chart { break-inside: avoid; }
.curve { width: 100%; height: auto; font-size: 13px; }
.curve text { fill: #57606a; }
.curve .label { fill: #1b1f24; }
.curve .grid { stroke: #eaeef2; }
.curve .frame { fill: none; stroke: #8c959f; }
.curve .line { fill: none; stroke: #0969da; stroke-width: 2; }
.curve .dots { fill: #0969da; }
@page { size: A4; margin: 10mm; }
@media print {
  body { max-width: none; padding: 0; }
  h2, h3, h4 { break-after: avoid; }
  .job { break-before: page; }
  /* the pictures on pages of their own, two per page, each as large as the half of
     the page allows */
  .pictures { display: block; break-before: page; }
  .picture { height: calc((297mm - 20mm) / 2 - 1mm); display: flex; flex-direction: column; break-inside: avoid; }
  .picture img { flex: 1; min-height: 0; width: 100%; object-fit: contain; }
  .picture:nth-child(odd):not(:first-child) { break-before: page; }
  figcaption { flex: none; padding: 1mm 0 0; }
}
`;

/** The report as an HTML document (#631). */
export function reportHtml(input: ReportInput): string {
  const jobs = input.commands
    .filter((c) => c.command === "job.add")
    .map((c) => c.name);
  const changed = changedSinceRun(input)
    ? `<p class="note">The results are of a run of an earlier state of the model.</p>`
    : "";
  const title = `Report of ${input.title}`;
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"/>` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"/>` +
    `<title>${escapeHtml(title)}</title><style>${REPORT_CSS}</style></head><body>` +
    `<header><h1>${escapeHtml(title)}</h1>` +
    `<p class="meta">${escapeHtml(input.date)} · FElupe Studio ${escapeHtml(input.version)}</p>${changed}${input.note ? `<p class="note">${escapeHtml(input.note)}</p>` : ""}</header>` +
    modelSection(input) +
    jobs.map((job) => jobSection(input, job)).join("") +
    `</body></html>`
  );
}
