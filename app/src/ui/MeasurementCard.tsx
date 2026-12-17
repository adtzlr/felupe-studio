// A measurement in its properties (ADR 0029): the detected format of its CSV file,
// the names of its columns, the chosen ones marked, and the chart of its points,
// the stretches and the normal forces per undeformed area of its load case.
import type { Command, MeasurementImport } from "../core/commands";
import { LOAD_CASE_LABELS } from "../core/materialcurves";
import { measurementStatus } from "../core/measurements";
import type { MeshFiles } from "../core/meshfiles";
import { unitOf, unitsOf } from "../core/units";
import type { MeasurementInfo } from "../worker/protocol";
import { useMeshFiles } from "./hooks";
import { StretchChart, StretchLegend } from "./StretchChart";

const DELIMITERS: Record<MeasurementInfo["delimiter"], string> = {
  comma: "Comma",
  semicolon: "Semicolon",
  tab: "Tab",
  space: "Spaces",
};

const count = (n: number, noun: string) =>
  `${n.toLocaleString("en")} ${noun}${n === 1 ? "" : "s"}`;

/** The format of a read file, e.g. `Semicolon · decimal comma · 2 header rows`. */
export function formatText(
  info: Pick<
    MeasurementInfo,
    "delimiter" | "decimal" | "header" | "rows" | "used"
  >,
): string {
  return [
    DELIMITERS[info.delimiter],
    `decimal ${info.decimal}`,
    count(info.header, "header row"),
    `${count(info.rows, "row")} (${info.used.toLocaleString("en")} used)`,
  ].join(" · ");
}

export function MeasurementCard({
  command,
  commands,
  files,
}: {
  /** Any command: only a measurement has a card. */
  command: Command;
  commands: readonly Command[];
  files: MeshFiles;
}) {
  useMeshFiles(files);
  if (command.command !== "measurement.import") return null;
  return <Measurement command={command} commands={commands} files={files} />;
}

function Measurement({
  command,
  commands,
  files,
}: {
  command: MeasurementImport;
  commands: readonly Command[];
  files: MeshFiles;
}) {
  const status = measurementStatus(command, commands, files);
  const info =
    status?.state === "ready" || status?.state === "error"
      ? status.info
      : undefined;
  if (!info) return null;
  const { stretch, stress } = info;
  const measured =
    stretch && stress
      ? [{ name: command.name, load_case: command.load_case, stretch, stress }]
      : [];
  const used = [command.x_column, command.y_column];
  return (
    <section class="material-curves" aria-label="Measurement">
      <div class="material-curves-head">
        <strong>{LOAD_CASE_LABELS[command.load_case]}</strong>
        {stretch && <span class="muted">{count(stretch.length, "point")}</span>}
      </div>
      <p class="muted">{formatText(info)}</p>
      {info.columns.length > 0 && (
        <ul class="measurement-columns" aria-label="Columns">
          {info.columns.map((name, i) => (
            <li
              key={i}
              class={used.includes(i + 1) ? "used" : "muted"}
              title={`Column ${i + 1}`}
            >
              {i + 1} {name}
            </li>
          ))}
        </ul>
      )}
      <StretchChart
        measured={measured}
        unit={unitOf("stress", unitsOf(commands))}
      />
      <StretchLegend measured={measured} />
    </section>
  );
}
