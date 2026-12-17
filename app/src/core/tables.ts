// The tables of the ramps of the steps (#684, ADR 0031): a CSV file next to the
// project, like a mesh file or a measurement, whose columns are the values of the
// ramped items of a step, one substep per row. Python reads the file with the step
// (felupe_studio.tables), with the rules of the measurements; the app keeps what it
// read by the step and the file, so a table is read once.
import type { Command, StepAdd } from "./commands";
import { type MeshFiles, resolvedOf, type TableState } from "./meshfiles";
import type { TableInfo } from "../worker/protocol";

export type { TableInfo, TableState };

/** A step with a table of its ramp. */
export type TableStep = StepAdd & {
  ramp: NonNullable<StepAdd["ramp"]> & {
    table: NonNullable<NonNullable<StepAdd["ramp"]>["table"]>;
  };
};

/** The read of the table of a step: its key and its resolved step. */
export interface TableRun {
  /** The key of the read: its file, its format and its used columns. */
  key: string;
  /** The step with the values of its expressions (#242). */
  step: Record<string, unknown>;
}

/** True if a command is a step with a table of its ramp. */
export const hasTable = (command: Command): command is TableStep =>
  command.command === "step.add" && command.ramp?.table !== undefined;

/** The steps of a command list with a table of their ramp. */
export const tableSteps = (commands: readonly Command[]): TableStep[] =>
  commands.filter(hasTable);

/**
 * The columns of the table of a step that it uses, once each and in the order of
 * their first use: of its items, then its time column, like `table_columns()` of
 * felupe_studio.jobs.
 */
export function usedColumns(step: TableStep): number[] {
  const columns: number[] = [];
  for (const item of step.ramp.items) {
    const column = item.column;
    if (column === undefined) continue;
    columns.push(...(Array.isArray(column) ? column : [column]));
  }
  if (step.ramp.table.time_column !== undefined)
    columns.push(step.ramp.table.time_column);
  return [...new Set(columns)];
}

/**
 * The read of the table of a step: the step with the values of its expressions.
 * The key is its file, its format and its used columns, so a renamed step or a new
 * factor keeps what was read.
 */
export function tableRun(
  step: TableStep,
  commands: readonly Command[],
): TableRun {
  const resolved = (resolvedOf(commands).find((c) => c.name === step.name) ??
    step) as unknown as Record<string, unknown>;
  const key = JSON.stringify([step.ramp.table, usedColumns(step)]);
  return { key, step: resolved };
}

/**
 * The state of the table of a step: of its file, or of its read with the step
 * (undefined if the file is not loaded or the read is not asked for yet).
 */
export function tableStatus(
  step: TableStep,
  commands: readonly Command[],
  files: MeshFiles,
): TableState | undefined {
  const { file } = step.ramp.table;
  const status = files.get(file)?.status;
  if (status?.state === "data")
    return files.tableStatus(tableRun(step, commands).key);
  // a mesh file or a script named like a CSV file is not one
  if (status?.state === "ready" || status?.state === "script")
    return { state: "error", message: `'${file}' is not a CSV file.` };
  return status;
}

/** Read the tables of the steps of a model that are not read yet. */
export function inspectTables(
  commands: readonly Command[],
  files: MeshFiles,
): void {
  const keys = new Set<string>();
  for (const step of tableSteps(commands)) {
    const { file } = step.ramp.table;
    if (files.get(file)?.status.state !== "data") continue;
    const run = tableRun(step, commands);
    keys.add(run.key);
    void files.inspectTable(run.key, file, run.step);
  }
  files.keepTables(keys);
}

/**
 * The errors of the reads of the tables of the steps, e.g. a column that is not in
 * the table: notes that block Solve, like those of a mesh file, since the script
 * would fail. A table that is not loaded or not a CSV file is a note of
 * `fileNotes()`.
 */
export function tableNotes(
  commands: readonly Command[],
  files: MeshFiles,
): Map<string, string[]> {
  const notes = new Map<string, string[]>();
  for (const step of tableSteps(commands)) {
    const { file } = step.ramp.table;
    if (files.get(file)?.status.state !== "data") continue;
    const status = files.tableStatus(tableRun(step, commands).key);
    if (status?.state === "error")
      notes.set(step.name, [`${file}: ${status.message}`]);
  }
  return notes;
}

/** The values of the last row of the table of a step that is read, by column. */
function lastRow(
  step: TableStep,
  commands: readonly Command[],
  files: MeshFiles,
): Map<number, number> | undefined {
  const status = tableStatus(step, commands, files);
  if (status?.state !== "ready" || !status.info.last) return undefined;
  const { used_columns, last } = status.info;
  return new Map(used_columns.map((c, i) => [c, last[i]]));
}

/**
 * The values of the items of columns of tables at the end of their steps, times
 * their factors, by step and target, e.g. for the arrows of the ramped boundaries:
 * a number, or one per component of an item of several columns.
 */
export function tableEnds(
  commands: readonly Command[],
  files: MeshFiles,
): Map<string, Map<string, number | number[]>> {
  const resolved = new Map(resolvedOf(commands).map((c) => [c.name, c]));
  const ends = new Map<string, Map<string, number | number[]>>();
  for (const step of tableSteps(commands)) {
    const last = lastRow(step, commands, files);
    if (!last) continue;
    const values = new Map<string, number | number[]>();
    const items = (resolved.get(step.name) as StepAdd | undefined)?.ramp?.items;
    for (const item of items ?? []) {
      if (item.column === undefined) continue;
      const factor = typeof item.factor === "number" ? item.factor : 1;
      const end = (c: number) => (last.get(c) ?? 0) * factor;
      values.set(
        item.target,
        Array.isArray(item.column) ? item.column.map(end) : end(item.column),
      );
    }
    ends.set(step.name, values);
  }
  return ends;
}

/** A line of the chart of a table: the values of a column times its factor. */
export interface TableSeries {
  /** The target and the column, e.g. `move · column 2 × 0.001`. */
  label: string;
  values: number[];
}

/** The chart of the table of a step: its item columns over the rows or the time. */
export interface TableChart {
  /** The values of the horizontal axis: the time column, or the substeps. */
  x: number[];
  /** The label of the horizontal axis. */
  xLabel: string;
  series: TableSeries[];
}

/**
 * The chart of a read table of a step: the values of the columns of its items times
 * their factors, over its time column, or over the substeps, a row each (the first
 * row is the start of the step). The step has the values of its expressions.
 */
export function tableChart(
  step: StepAdd,
  info: TableInfo,
): TableChart | undefined {
  const { values, used_columns: used } = info;
  if (!values?.length || !info.used) return undefined;
  const column = (c: number) => values[used.indexOf(c)];
  const named = (c: number) =>
    info.columns[c - 1] ? ` (${info.columns[c - 1]})` : "";
  const time = step.ramp?.table?.time_column;
  const x =
    time !== undefined
      ? column(time)
      : (info.sampled ?? Array.from({ length: info.used }, (_, i) => i));
  const xLabel =
    time !== undefined ? `Time · column ${time}${named(time)}` : "Substep";
  const series: TableSeries[] = [];
  for (const item of step.ramp?.items ?? []) {
    if (item.column === undefined) continue;
    const factor = typeof item.factor === "number" ? item.factor : 1;
    const times = factor === 1 ? "" : ` × ${factor}`;
    for (const c of Array.isArray(item.column) ? item.column : [item.column]) {
      const raw = column(c);
      if (!raw) continue;
      series.push({
        label: `${item.target} · column ${c}${named(c)}${times}`,
        values: raw.map((v) => v * factor),
      });
    }
  }
  return x ? { x, xLabel, series } : undefined;
}
