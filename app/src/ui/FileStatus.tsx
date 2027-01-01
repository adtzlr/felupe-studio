// The state of the file of a mesh, a material, a measurement or a table in the
// properties, with a button to choose it, and the errors of scripts with their
// traceback.
import { useRef, useState } from "preact/hooks";
import type {
  Command,
  MaterialScript,
  MeasurementImport,
} from "../core/commands";
import { FILE_COMMANDS } from "../core/kinds";
import { measurementStatus } from "../core/measurements";
import {
  isScript,
  type MeshCommand,
  type MeshFiles,
  materialStatus,
  meshStatus,
} from "../core/meshfiles";
import { hasTable, type TableStep, tableStatus } from "../core/tables";
import { isScriptCommand, type ScriptCommand } from "../core/templates";
import type { MaterialInfo, MeshInfo } from "../worker/protocol";
import { useMeshFiles } from "./hooks";
import { Icon } from "./icons";

/**
 * What the script of a material made, e.g. `umat: NeoHooke · no state variables`,
 * and whether it is time-dependent.
 */
export function madeMaterial({
  type,
  statevars = 0,
  time_dependent,
}: MaterialInfo): string {
  const variables =
    statevars === 0
      ? "no state variables"
      : `${statevars.toLocaleString("en")} state variable${statevars === 1 ? "" : "s"}`;
  const time = time_dependent ? " · time-dependent" : "";
  return `umat: ${type} · ${variables}${time}`;
}

/** The cells and points of a read or made mesh. */
export function madeMesh({ solids = [], points }: MeshInfo): string {
  const cells = solids
    .map((s) => `${s.cells.toLocaleString("en")} ${s.cell_type}`)
    .join(", ");
  return `${cells} cells · ${points?.toLocaleString("en")} points`;
}

/** The accepted files of a command: scripts, CSV files, or any mesh file. */
const ACCEPT: Partial<Record<Command["command"], string>> = {
  "mesh.script": ".py",
  "material.script": ".py",
  "measurement.import": ".csv,.tsv,.txt",
  "step.add": ".csv,.tsv,.txt",
};

/** The commands of a file next to the project, shown with its status. */
type FileCommand = MeshCommand | MaterialScript | MeasurementImport | TableStep;

/**
 * True if a command has a file next to the project (FILE_COMMANDS), or is a step
 * with a table of its ramp.
 */
export const hasFile = (command: Command): command is FileCommand =>
  FILE_COMMANDS.includes(command.command) || hasTable(command);

/** The name of the file of a command next to the project. */
export const fileOf = (command: FileCommand): string =>
  command.command === "step.add" ? command.ramp.table.file : command.file;

/** The status of the mesh of a file or a script, else undefined. */
const meshOf = (
  command: FileCommand,
  commands: readonly Command[],
  files: MeshFiles,
) =>
  command.command === "mesh.import" || command.command === "mesh.script"
    ? meshStatus(command, commands, files)
    : undefined;

/** The status of the measurement of a command, else undefined. */
const measured = (
  command: FileCommand,
  commands: readonly Command[],
  files: MeshFiles,
) =>
  command.command === "measurement.import"
    ? measurementStatus(command, commands, files)
    : command.command === "step.add"
      ? tableStatus(command, commands, files)
      : undefined;

/** The traceback of a script, closed at first. */
export const Traceback = ({ text }: { text: string }) => (
  <details class="traceback">
    <summary>Script traceback</summary>
    <pre>{text}</pre>
  </details>
);

export function FileStatus({
  command,
  commands,
  files,
  onEditScript,
  onCreateScript,
}: {
  command: FileCommand;
  commands: readonly Command[];
  files: MeshFiles;
  /** Show a script of the project in the script editor. */
  onEditScript: (name: string) => void;
  /** Create the missing script of an object and show it in the editor. */
  onCreateScript: (command: ScriptCommand) => void;
}) {
  useMeshFiles(files);
  const input = useRef<HTMLInputElement>(null);
  // the name of the chosen file, if it differs from the name it is stored under
  const [chosenName, setChosenName] = useState<{
    file: string;
    name: string;
  }>();
  const name = fileOf(command);
  const file = files.get(name);
  const renamed = chosenName?.file === name ? chosenName.name : undefined;
  const material = command.command === "material.script";
  // the mesh of a file or a script, the run of the script of a material, or the
  // read of a measurement
  const mesh = meshOf(command, commands, files);
  const run = material ? materialStatus(command, commands, files) : undefined;
  const status = mesh ?? run ?? measured(command, commands, files);
  const read = mesh?.state === "ready" ? mesh.info : undefined;
  const made = run?.state === "ready" ? run.info : undefined;

  return (
    <div class="file-status">
      <div class="file-line">
        <strong>{name}</strong>
        {!file && <span class="warning">not loaded</span>}
        {status?.state === "reading" && (
          <span class="muted">
            {command.command === "mesh.script"
              ? "creating mesh…"
              : material && file?.status.state === "script"
                ? "running script…"
                : "reading…"}
          </span>
        )}
        {read && <span class="muted">{madeMesh(read)}</span>}
        {made && <span class="muted">{madeMaterial(made)}</span>}
        {status?.state === "error" && (
          <span class="field-error">{status.message}</span>
        )}
      </div>
      {status?.state === "error" && status.traceback && (
        <Traceback text={status.traceback} />
      )}
      <div class="file-actions">
        <button
          type="button"
          class="button"
          title={`${file ? "Replace" : "Choose"} ${name}. The chosen file is stored under this name`}
          onClick={() => input.current?.click()}
        >
          <Icon name="open" size={14} />
          {file ? "Replace file…" : "Choose file…"}
        </button>
        {file && isScript(name) && (
          <button
            type="button"
            class="button"
            title={`Edit ${name} in the script editor`}
            onClick={() => onEditScript(name)}
          >
            <Icon name="script" size={14} />
            Edit
          </button>
        )}
        {!file && isScriptCommand(command) && (
          <button
            type="button"
            class="button"
            title={`Create ${name} from a template and open it in the script editor`}
            onClick={() => onCreateScript(command)}
          >
            <Icon name="script" size={14} />
            Create script
          </button>
        )}
      </div>
      {renamed && (
        <span class="muted file-renamed" role="status">
          {renamed} is stored as {name}
        </span>
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept={ACCEPT[command.command]}
        data-testid="mesh-file"
        onChange={async (event) => {
          const chosen = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          // the file is stored under the name the mesh references; a note says so
          // when the chosen file has another name
          if (chosen) {
            setChosenName(
              chosen.name === name
                ? undefined
                : { file: name, name: chosen.name },
            );
            await files.add(name, new Uint8Array(await chosen.arrayBuffer()));
          }
        }}
      />
    </div>
  );
}
