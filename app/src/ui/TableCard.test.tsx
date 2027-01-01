// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";
import type { Command } from "../core/commands";
import { MeshFiles } from "../core/meshfiles";
import { inspectTables, tableRun, type TableStep } from "../core/tables";
import type { TableInfo } from "../worker/protocol";
import { FileStatus, hasFile } from "./FileStatus";
import { TableCard } from "./TableCard";

afterEach(cleanup);

const step = {
  command: "step.add",
  name: "cycles",
  ramp: {
    table: { file: "history.csv" },
    items: [{ target: "move", column: [2, 3], factor: 0.001 }],
  },
} as unknown as TableStep;

const info: TableInfo = {
  delimiter: "comma",
  decimal: "point",
  header: 1,
  columns: ["Time", "x", "y"],
  rows: 4,
  used: 4,
  used_columns: [2, 3],
  values: [
    [0, 1, 2, 3],
    [0, -1, -2, -3],
  ],
  sampled: null,
  last: [3, -3],
};

/** The files of a table read by a fake of Python. */
async function read(answer: TableInfo, commands: Command[]) {
  const files = new MeshFiles(undefined, {
    write: async () => {},
    table: async () => answer,
  });
  await files.add("history.csv", new Uint8Array([1]));
  inspectTables(commands, files);
  await files.inspectTable(tableRun(step, commands).key, "history.csv", {});
  return files;
}

describe("the card of the table of a step (#684)", () => {
  it("shows the format, the used columns and a line per column", async () => {
    const files = await read(info, [step]);
    render(<TableCard command={step} commands={[step]} files={files} />);
    expect(
      screen.getByText(
        "Comma · decimal point · 1 header row · 4 rows (4 used)",
      ),
    ).toBeTruthy();
    const columns = screen.getByRole("list", { name: "Columns" });
    expect(
      [...columns.querySelectorAll("li.used")].map((li) => li.textContent),
    ).toEqual(["2 x", "3 y"]);
    const chart = screen.getByRole("img");
    expect(chart.querySelectorAll("path.curve")).toHaveLength(2);
    expect(
      screen.getByRole("list", { name: "Columns of the items" }).textContent,
    ).toContain("move · column 3 (y) × 0.001");
  });

  it("shows no card without a table", async () => {
    const files = await read(info, [step]);
    const linear = {
      command: "step.add",
      name: "linear",
      ramp: { num: 5, items: [{ target: "move", end: 1 }] },
    } as Command;
    const { container } = render(
      <TableCard command={linear} commands={[linear]} files={files} />,
    );
    expect(container.innerHTML).toBe("");
    expect(hasFile(linear)).toBe(false);
  });

  it("chooses the file of the table in the properties", async () => {
    expect(hasFile(step)).toBe(true);
    const files = await read({ ...info, used: 0, error: "No numbers." }, [
      step,
    ]);
    render(
      <FileStatus
        command={step}
        commands={[step]}
        files={files}
        onEditScript={() => {}}
        onCreateScript={() => {}}
      />,
    );
    expect(screen.getByText("history.csv")).toBeTruthy();
    expect(screen.getByText("No numbers.")).toBeTruthy();
    const input = screen.getByTestId("mesh-file") as HTMLInputElement;
    expect(input.accept).toBe(".csv,.tsv,.txt");
  });
});
