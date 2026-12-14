// The measurements of the load cases of the materials (#646, ADR 0029): a CSV file
// next to the project, like a mesh file, with a command `measurement.import` that
// says how to read it. Python reads the file with the command and converts its
// data to the stretches and the normal forces per undeformed area of its load case
// (felupe_studio.measurements); the app keeps what it read by the command and the
// file, so a measurement is read once.
import type { Command, MeasurementImport } from "./commands";
import { type MeasurementState, type MeshFiles, resolvedOf } from "./meshfiles";
import type { LoadCase, MeasurementInfo } from "../worker/protocol";

export type { MeasurementInfo, MeasurementState };

/** The read of the CSV file of a measurement: its key and its resolved command. */
export interface MeasurementRun {
  /** The key of the read: its file and the values of its command. */
  key: string;
  /** The command with the values of its expressions (#242). */
  measurement: Record<string, unknown>;
}

/** The measurements of a command list. */
export const measurementsOf = (
  commands: readonly Command[],
): MeasurementImport[] =>
  commands.filter(
    (c): c is MeasurementImport => c.command === "measurement.import",
  );

/**
 * The read of the CSV file of a measurement: its command with the values of its
 * expressions, e.g. a gauge length of a parameter. The key is its file and these
 * values, without its name, so a renamed measurement keeps what was read.
 */
export function measurementRun(
  measurement: MeasurementImport,
  commands: readonly Command[],
): MeasurementRun {
  const resolved = (resolvedOf(commands).find(
    (c) => c.name === measurement.name,
  ) ?? measurement) as unknown as Record<string, unknown>;
  const key = JSON.stringify([measurement.file, { ...resolved, name: null }]);
  return { key, measurement: resolved };
}

/**
 * The state of a measurement: of its file, or of its read with its command
 * (undefined if the file is not loaded or the read is not asked for yet).
 */
export function measurementStatus(
  measurement: MeasurementImport,
  commands: readonly Command[],
  files: MeshFiles,
): MeasurementState | undefined {
  const status = files.get(measurement.file)?.status;
  if (status?.state === "data")
    return files.measuredStatus(measurementRun(measurement, commands).key);
  // a mesh file or a script named like a CSV file is not one
  if (status?.state === "ready" || status?.state === "script")
    return {
      state: "error",
      message: `'${measurement.file}' is not a CSV file.`,
    };
  return status;
}

/**
 * Read the CSV files of the measurements of a model that are not read yet with
 * their commands, so their errors are notes and their points are shown.
 */
export function inspectMeasurements(
  commands: readonly Command[],
  files: MeshFiles,
): void {
  const keys = new Set<string>();
  for (const measurement of measurementsOf(commands)) {
    if (files.get(measurement.file)?.status.state !== "data") continue;
    const run = measurementRun(measurement, commands);
    keys.add(run.key);
    void files.inspectMeasurement(run.key, measurement.file, run.measurement);
  }
  files.keepMeasurements(keys);
}

/**
 * Messages for the measurements whose file is not loaded or not read: notes, not
 * issues, since a job does not use them.
 */
export function measurementNotes(
  commands: readonly Command[],
  files: MeshFiles,
): Map<string, string[]> {
  const notes = new Map<string, string[]>();
  for (const measurement of measurementsOf(commands)) {
    const { file, name } = measurement;
    if (!files.get(file)) {
      notes.set(name, [
        `The file '${file}' is not loaded. Choose it in the properties.`,
      ]);
      continue;
    }
    const status = measurementStatus(measurement, commands, files);
    if (status?.state === "error")
      notes.set(name, [`${file}: ${status.message}`]);
  }
  return notes;
}

/** The points of a measurement of a load case: its stretches and stresses. */
export interface MeasuredPoints {
  name: string;
  load_case: LoadCase;
  stretch: number[];
  stress: number[];
  /** The command with the values of its expressions, to fit on (#646). */
  measurement?: Record<string, unknown>;
}

/** The points of the measurements of a model that are read, in their order. */
export function measuredPoints(
  commands: readonly Command[],
  files: MeshFiles,
): MeasuredPoints[] {
  return measurementsOf(commands).flatMap((measurement) => {
    const status = measurementStatus(measurement, commands, files);
    if (status?.state !== "ready") return [];
    const { stretch, stress } = status.info;
    if (!stretch || !stress) return [];
    const { name, load_case } = measurement;
    const resolved = measurementRun(measurement, commands).measurement;
    return [{ name, load_case, stretch, stress, measurement: resolved }];
  });
}
