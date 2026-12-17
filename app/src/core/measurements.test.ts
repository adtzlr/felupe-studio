import { describe, expect, it } from "vitest";
import type { Command, MeasurementImport } from "./commands";
import {
  inspectMeasurements,
  measuredPoints,
  measurementNotes,
  measurementRun,
  measurementStatus,
} from "./measurements";
import { fileNotes, MeshFiles, projectFileNames } from "./meshfiles";
import type { MeasurementInfo } from "../worker/protocol";

const measurement: MeasurementImport = {
  command: "measurement.import",
  name: "tension",
  file: "tension.csv",
  load_case: "ux",
  x_column: 2,
  x_quantity: "displacement",
  gauge_length: "L",
  y_column: 3,
  y_quantity: "stress",
};

const commands = [
  { command: "parameter.add", name: "L", value: 50 },
  measurement,
] as Command[];

const info: MeasurementInfo = {
  load_case: "ux",
  delimiter: "semicolon",
  decimal: "comma",
  header: 2,
  columns: ["Time (s)", "Displacement (mm)", "Stress (MPa)"],
  rows: 3,
  used: 3,
  stretch: [1, 1.2, 1.5],
  stress: [0, 0.4, 0.7],
};

/** Files whose measurements are read by a fake of Python, by its answer. */
function measured(
  answer: (measurement: Record<string, unknown>) => MeasurementInfo,
) {
  const reads: Record<string, unknown>[] = [];
  const written: string[] = [];
  const files = new MeshFiles(undefined, {
    write: async (name) => {
      written.push(name);
    },
    measure: async (m) => {
      reads.push(m);
      return answer(m);
    },
  });
  return { files, reads, written };
}

describe("measurements (ADR 0029)", () => {
  it("are files of the project, written into the worker as they are", async () => {
    const { files, written } = measured(() => info);
    expect(projectFileNames(commands)).toEqual(["tension.csv"]);
    expect(measurementNotes(commands, files).get("tension")).toEqual([
      "The file 'tension.csv' is not loaded. Choose it in the properties.",
    ]);
    await files.add("tension.csv", new Uint8Array([1]));
    expect(written).toEqual(["tension.csv"]);
    expect(files.get("tension.csv")!.status).toEqual({ state: "data" });
  });

  it("are read once with the values of their expressions", async () => {
    const { files, reads } = measured(() => info);
    await files.add("tension.csv", new Uint8Array([1]));
    inspectMeasurements(commands, files);
    inspectMeasurements(commands, files);
    expect(measurementStatus(measurement, commands, files)).toEqual({
      state: "reading",
    });
    await files.inspectMeasurement(
      measurementRun(measurement, commands).key,
      "tension.csv",
      {},
    );
    expect(reads).toHaveLength(1);
    expect(reads[0]).toMatchObject({ gauge_length: 50, x_column: 2 });
    expect(measurementStatus(measurement, commands, files)).toEqual({
      state: "ready",
      info,
    });
    expect(measurementNotes(commands, files).size).toBe(0);
    expect(measuredPoints(commands, files)).toEqual([
      {
        name: "tension",
        load_case: "ux",
        stretch: [1, 1.2, 1.5],
        stress: [0, 0.4, 0.7],
        measurement: expect.objectContaining({
          name: "tension",
          file: "tension.csv",
        }),
      },
    ]);
    // a new version of the file is read again
    await files.add("tension.csv", new Uint8Array([2]));
    inspectMeasurements(commands, files);
    expect(reads).toHaveLength(2);
  });

  it("keep what was read when renamed, not when changed", () => {
    const renamed = { ...measurement, name: "test" };
    const key = measurementRun(measurement, commands).key;
    expect(measurementRun(renamed, [commands[0], renamed]).key).toBe(key);
    const changed = { ...measurement, y_column: 4 };
    expect(measurementRun(changed, [commands[0], changed]).key).not.toBe(key);
  });

  it("have the errors of the read, with the format of the file", async () => {
    const error = { ...info, used: 0, error: "The file has 3 columns." };
    delete error.stretch;
    const { files } = measured(() => error);
    await files.add("tension.csv", new Uint8Array([1]));
    inspectMeasurements(commands, files);
    await files.inspectMeasurement(
      measurementRun(measurement, commands).key,
      "tension.csv",
      {},
    );
    expect(measurementStatus(measurement, commands, files)).toMatchObject({
      state: "error",
      message: "The file has 3 columns.",
      info: { columns: info.columns },
    });
    expect(measurementNotes(commands, files).get("tension")).toEqual([
      "tension.csv: The file has 3 columns.",
    ]);
    expect(measuredPoints(commands, files)).toEqual([]);
  });

  it("are not a mesh or a script", async () => {
    const { files } = measured(() => info);
    await files.add("tension.csv", new Uint8Array([1]));
    const mesh = {
      command: "mesh.import",
      name: "specimen",
      file: "tension.csv",
    } as Command;
    expect(fileNotes([mesh], files).get("specimen")).toEqual([
      "'tension.csv' is the data of a measurement, not a mesh file.",
    ]);
    await files.add("tension.py", new Uint8Array([1]));
    const script = { ...measurement, file: "tension.py" };
    expect(measurementStatus(script, [script], files)).toEqual({
      state: "error",
      message: "'tension.py' is not a CSV file.",
    });
  });

  it("are not read without Python", async () => {
    const files = new MeshFiles();
    await files.add("tension.csv", new Uint8Array([1]));
    expect(measurementNotes(commands, files).get("tension")).toEqual([
      "tension.csv: Python is not available.",
    ]);
  });
});

describe("tables of the ramps of steps (#684)", () => {
  const step = {
    command: "step.add",
    name: "cycles",
    ramp: {
      table: { file: "history.csv" },
      items: [{ target: "move", column: 2 }],
    },
  } as Command;

  it("are files of the project, written into the worker as they are", async () => {
    const { files, written } = measured(() => info);
    expect(projectFileNames([...commands, step])).toEqual([
      "tension.csv",
      "history.csv",
    ]);
    // a table that is not loaded blocks Solve, like a mesh file
    expect(fileNotes([step], files).get("cycles")).toEqual([
      "The table 'history.csv' is not loaded. Choose it in the properties.",
    ]);
    await files.add("history.csv", new TextEncoder().encode("0;0\n1;1\n"));
    expect(written).toEqual(["history.csv"]);
    expect(fileNotes([step], files).size).toBe(0);
    // a file of another kind is not a table
    const other = {
      ...step,
      ramp: { table: { file: "bar.py" }, items: [] },
    } as Command;
    await files.add("bar.py", new TextEncoder().encode("mesh = None\n"));
    expect(fileNotes([other], files).get("cycles")).toEqual([
      "'bar.py' is not a table: a table is a CSV file.",
    ]);
  });
});
