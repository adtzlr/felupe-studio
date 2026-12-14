// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";
import type { Command, MeasurementImport } from "../core/commands";
import { inspectMeasurements, measurementRun } from "../core/measurements";
import { MeshFiles } from "../core/meshfiles";
import type { MeasurementInfo } from "../worker/protocol";
import { formatText, MeasurementCard } from "./MeasurementCard";

afterEach(cleanup);

const measurement: MeasurementImport = {
  command: "measurement.import",
  name: "tension",
  file: "tension.csv",
  load_case: "ux",
  x_column: 2,
  x_quantity: "strain_percent",
  y_column: 3,
  y_quantity: "stress",
};

const info: MeasurementInfo = {
  load_case: "ux",
  delimiter: "semicolon",
  decimal: "comma",
  header: 2,
  columns: ["Time (s)", "Strain (%)", "Stress (MPa)"],
  rows: 1200,
  used: 1198,
  stretch: [1, 1.5, 2],
  stress: [0, 0.5, 1.2],
};

/** The files of a measurement read by a fake of Python. */
async function read(answer: MeasurementInfo, commands: Command[]) {
  const files = new MeshFiles(undefined, {
    write: async () => {},
    measure: async () => answer,
  });
  await files.add("tension.csv", new Uint8Array([1]));
  inspectMeasurements(commands, files);
  await files.inspectMeasurement(
    measurementRun(measurement, commands).key,
    "tension.csv",
    {},
  );
  return files;
}

describe("the card of a measurement (ADR 0029)", () => {
  it("describes the format of its file", () => {
    expect(formatText(info)).toBe(
      "Semicolon · decimal comma · 2 header rows · 1,200 rows (1,198 used)",
    );
  });

  it("shows the columns and the points of its load case", async () => {
    const commands = [measurement];
    const files = await read(info, commands);
    render(
      <MeasurementCard
        command={measurement}
        commands={commands}
        files={files}
      />,
    );
    expect(screen.getByText("Uniaxial")).toBeTruthy();
    expect(screen.getByText("3 points")).toBeTruthy();
    const columns = screen.getByRole("list", { name: "Columns" });
    const used = [...columns.querySelectorAll("li.used")].map(
      (li) => li.textContent,
    );
    expect(used).toEqual(["2 Strain (%)", "3 Stress (MPa)"]);
    const chart = screen.getByRole("img");
    expect(chart.querySelectorAll("circle")).toHaveLength(3);
  });

  it("shows the columns of a file with an error", async () => {
    const commands = [measurement];
    const error = { ...info, used: 0, error: "The columns have no numbers." };
    delete error.stretch;
    delete error.stress;
    const files = await read(error, commands);
    render(
      <MeasurementCard
        command={measurement}
        commands={commands}
        files={files}
      />,
    );
    expect(screen.getByRole("list", { name: "Columns" })).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("is only of a measurement", () => {
    const material = {
      command: "material.add",
      name: "rubber",
      model: "NeoHooke",
      parameters: { mu: 1 },
    } as Command;
    const { container } = render(
      <MeasurementCard
        command={material}
        commands={[material]}
        files={new MeshFiles()}
      />,
    );
    expect(container.innerHTML).toBe("");
  });
});
