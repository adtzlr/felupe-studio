import { describe, expect, it } from "vitest";
import type { Command, StepAdd } from "./commands";
import { MeshFiles } from "./meshfiles";
import {
  inspectTables,
  tableChart,
  tableEnds,
  tableNotes,
  tableRun,
  tableStatus,
  type TableStep,
  usedColumns,
} from "./tables";
import type { TableInfo } from "../worker/protocol";

const step = {
  command: "step.add",
  name: "cycles",
  ramp: {
    table: { file: "history.csv", time_column: 1 },
    items: [
      { target: "move", column: 3, factor: "k" },
      { target: "tension", column: 2 },
    ],
  },
} as unknown as TableStep;

const commands = [
  { command: "parameter.add", name: "k", value: 0.5 },
  step,
] as Command[];

const info: TableInfo = {
  delimiter: "semicolon",
  decimal: "comma",
  header: 2,
  columns: ["Time (s)", "Stretch", "Displacement (mm)"],
  rows: 3,
  used: 3,
  used_columns: [3, 2, 1],
  values: [
    [0, 2, 4],
    [1, 1.5, 2],
    [0, 1, 2],
  ],
  sampled: null,
  last: [4, 2, 2],
};

/** Files whose tables are read by a fake of Python, by its answer. */
function read(answer: (step: Record<string, unknown>) => TableInfo) {
  const reads: Record<string, unknown>[] = [];
  const files = new MeshFiles(undefined, {
    write: async () => {},
    table: async (s) => {
      reads.push(s);
      return answer(s);
    },
  });
  return { files, reads };
}

describe("tables of the ramps of steps (#684)", () => {
  it("use the columns of the items, then the time column, once each", () => {
    expect(usedColumns(step)).toEqual([3, 2, 1]);
    const twice = {
      ...step,
      ramp: { ...step.ramp, items: [{ target: "move", column: [1, 2] }] },
    } as TableStep;
    expect(usedColumns(twice)).toEqual([1, 2]);
  });

  it("are read once with the values of the expressions of their steps", async () => {
    const { files, reads } = read(() => info);
    expect(tableStatus(step, commands, files)).toBeUndefined();
    await files.add("history.csv", new Uint8Array([1]));
    inspectTables(commands, files);
    inspectTables(commands, files);
    const key = tableRun(step, commands).key;
    await files.inspectTable(key, "history.csv", {});
    expect(reads).toHaveLength(1);
    expect(reads[0]).toMatchObject({
      name: "cycles",
      ramp: {
        items: [
          { target: "move", column: 3, factor: 0.5 },
          { target: "tension", column: 2 },
        ],
      },
    });
    expect(tableStatus(step, commands, files)).toEqual({
      state: "ready",
      info,
    });
    // another factor reads nothing again, another column does
    const renamed = [commands[0], { ...step, name: "renamed" }] as Command[];
    expect(tableRun(renamed[1] as TableStep, renamed).key).toBe(key);
    const other = {
      ...step,
      ramp: { ...step.ramp, items: [{ target: "move", column: 2 }] },
    } as TableStep;
    expect(tableRun(other, [other]).key).not.toBe(key);
  });

  it("block Solve with the errors of their reads", async () => {
    const { files } = read(() => ({
      ...info,
      used: 0,
      error: "The table has 3 columns, not the column 4.",
    }));
    await files.add("history.csv", new Uint8Array([1]));
    inspectTables(commands, files);
    await files.inspectTable(tableRun(step, commands).key, "history.csv", {});
    expect(tableNotes(commands, files).get("cycles")).toEqual([
      "history.csv: The table has 3 columns, not the column 4.",
    ]);
    // a mesh file named like a table is not one
    const { files: meshes } = read(() => info);
    expect(tableNotes(commands, meshes).size).toBe(0);
  });

  it("chart their item columns times their factors over the time", () => {
    const resolved = {
      ...step,
      ramp: {
        ...step.ramp,
        items: [
          { target: "move", column: 3, factor: 0.5 },
          { target: "tension", column: 2 },
        ],
      },
    } as StepAdd;
    expect(tableChart(resolved, info)).toEqual({
      x: [0, 1, 2],
      xLabel: "Time · column 1 (Time (s))",
      series: [
        {
          label: "move · column 3 (Displacement (mm)) × 0.5",
          values: [0, 1, 2],
        },
        { label: "tension · column 2 (Stretch)", values: [1, 1.5, 2] },
      ],
    });
    // without a time column: over the substeps, of the sampled rows
    const substeps = {
      ...resolved,
      ramp: { ...resolved.ramp!, table: { file: "history.csv" } },
    } as StepAdd;
    const chart = tableChart(substeps, {
      ...info,
      used: 5,
      used_columns: [3, 2],
      values: info.values!.slice(0, 2),
      sampled: [0, 2, 4],
    });
    expect(chart).toMatchObject({ x: [0, 2, 4], xLabel: "Substep" });
    expect(tableChart(resolved, { ...info, used: 0, values: [] })).toBe(
      undefined,
    );
  });

  it("give the final values of their item columns", async () => {
    const { files } = read(() => info);
    expect(tableEnds(commands, files).size).toBe(0);
    await files.add("history.csv", new Uint8Array([1]));
    inspectTables(commands, files);
    await files.inspectTable(tableRun(step, commands).key, "history.csv", {});
    expect(tableEnds(commands, files)).toEqual(
      new Map([
        [
          "cycles",
          new Map([
            ["move", 2],
            ["tension", 2],
          ]),
        ],
      ]),
    );
  });
});
