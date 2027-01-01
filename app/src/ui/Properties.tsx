import type { SolveJob } from "./useSelection";
import type { Draft } from "../core/form";
import { argumentFields } from "../core/functions";
import {
  type MeshFiles,
  meshDimensions,
  sectionsWithoutVolume,
  sectionVolume,
} from "../core/meshfiles";
import { KIND_LABELS, REGISTRY } from "../core/registry";
import type { Save } from "../core/save";
import type { ModelStore } from "../core/store";
import { KINDS } from "../core/validate";
import { CommandForm } from "./CommandForm";
import { formActions } from "./formActions";
import { Icon, type IconName } from "./icons";
import { FileStatus, hasFile } from "./FileStatus";
import { MaterialCurvesCard } from "./MaterialCurvesCard";
import { MeasurementCard } from "./MeasurementCard";
import { TableCard } from "./TableCard";
import type { CurvesCache } from "../core/materialcurves";
import type { FitMaterial } from "../core/materialfit";
import { measuredPoints } from "../core/measurements";

interface Props {
  store: ModelStore;
  files: MeshFiles;
  /** Messages about the mesh files, by object name. */
  notes: Map<string, string[]>;
  selected?: string;
  onSelect: (id: string) => void;
  /** Saves a file, e.g. the template of the script of a material. */
  save: Save;
  /** Show a script of the project in the script editor. */
  onEditScript: (name: string) => void;
  /** Solve the job with the jobs that it starts from. */
  solveJob?: SolveJob;
  /** The force-stretch curves of the hyperelastic materials. */
  curves?: CurvesCache;
  /** Fits the parameters of a material on the measurements. */
  fitMaterial?: FitMaterial;
}

export function Properties({
  store,
  files,
  notes,
  selected,
  onSelect,
  save,
  onEditScript,
  solveJob,
  curves,
  fitMaterial,
}: Props) {
  const command = selected ? store.get(selected) : undefined;
  if (!command) return <p class="muted">Select an object in the browser.</p>;

  const kind = KINDS[command.command];
  const own = store.issues.filter((i) => i.name === command.name);
  // an issue of a field is shown at the field, the others below the form
  const fieldIssues: Record<string, string> = {};
  for (const issue of own) {
    if (issue.field && !(issue.field in fieldIssues))
      fieldIssues[issue.field] = withoutField(withoutIndex(issue.message));
  }
  const issues = own.filter((i) => !i.field).map((i) => i.message);
  const reported =
    findNode(store, command.name)?.issues.filter(
      (m) => !own.some((i) => i.message === m),
    ) ?? [];
  // a missing file is shown by the file status
  const messages = [...issues, ...reported, ...(notes.get(command.name) ?? [])]
    .filter((message) => !message.includes("is not loaded"))
    .map(withoutIndex);
  const dependents = store.dependents(command.name);
  // the sections without volume, off in every step
  const withoutVolume = sectionsWithoutVolume(store.commands, files);
  const volume =
    command.command === "section.add"
      ? sectionVolume(store.commands, command.name, files)
      : undefined;
  // a control point is a point set of one point, with a label of its own, and
  // so are a rigid surface and the contacts
  const head: { icon: IconName; label: string } | undefined =
    command.command === "point.add"
      ? { icon: "point", label: "Control point" }
      : command.command === "rigid.add"
        ? { icon: "rigid", label: "Rigid surface" }
        : command.command === "contact.add" ||
            command.command === "bodycontact.add"
          ? { icon: "contact", label: REGISTRY[command.command].label }
          : undefined;
  // the values of a rotation point are rotations
  const point =
    command.command === "boundary.add"
      ? command.pointset
      : command.command === "point.add" && command.name;
  const rotated = store.commands.find(
    (c) =>
      (c.command === "mpc.add" || c.command === "rigid.add") &&
      c.rotation !== undefined &&
      c.rotation === point,
  );
  const center = rotated?.command === "rigid.add" ? "reference" : "center";

  return (
    <div class="properties-content">
      <div class="properties-head">
        <Icon name={head?.icon ?? (kind as IconName)} />
        <strong>{head?.label ?? KIND_LABELS[kind]}</strong>
        <code
          class="muted"
          title="Command of this object in the command line and the project file"
        >
          {command.command}
        </code>
      </div>
      {hasFile(command) && (
        <FileStatus
          command={command}
          commands={store.commands}
          files={files}
          save={save}
          onEditScript={onEditScript}
        />
      )}
      <CommandForm
        // a new form whenever the command changes, e.g. by undo
        key={JSON.stringify(command)}
        type={command.command}
        initial={command as unknown as Draft}
        context={{
          commands: store.commands,
          editing: command.name,
          withoutVolume,
          // the cell types of the read meshes, e.g. of a conversion
          meshes: meshDimensions(store.commands, files),
          // the arguments of a strain energy function of a file
          keys: argumentFields(files),
        }}
        submitLabel="Apply"
        requireChange
        issues={fieldIssues}
        actions={formActions(command.command, save)}
        onSubmit={(next) => {
          store.update(command.name, next);
          onSelect(next.name);
        }}
      >
        <button
          type="button"
          class="button"
          disabled={dependents.length > 0}
          title={
            dependents.length > 0
              ? `Used by ${dependents.join(", ")}. Delete these first.`
              : `Delete ${command.name}`
          }
          onClick={() => store.apply({ type: "remove", name: command.name })}
        >
          <Icon name="trash" size={14} />
          Delete
        </button>
        {command.command === "job.add" && solveJob && (
          <button
            type="button"
            class="button"
            aria-disabled={solveJob.blocker ? true : undefined}
            title={
              solveJob.blocker ??
              `Solve ${command.name} and the jobs it starts from`
            }
            onClick={() => !solveJob.blocker && solveJob.onSolve(command.name)}
          >
            <Icon name="play" size={14} />
            Solve this job
          </button>
        )}
      </CommandForm>
      <MaterialCurvesCard
        key={command.name}
        name={command.name}
        commands={store.commands}
        curves={curves}
        measured={measuredPoints(store.commands, files)}
        fit={fitMaterial}
        onApply={(fitted) => store.update(command.name, fitted)}
      />
      <MeasurementCard
        command={command}
        commands={store.commands}
        files={files}
      />
      {/* the table of the ramp of a step */}
      <TableCard command={command} commands={store.commands} files={files} />
      {rotated && (
        <p class="muted note">
          {command.command === "boundary.add"
            ? `${command.pointset} is the rotation point of ${rotated.name}. Values are rotations in rad about its ${center} point; the curve shows moment over rotation.`
            : `Rotation point of ${rotated.name}. Values are rotations in rad about the ${center} point; the coordinates are not used.`}
        </p>
      )}
      {volume === 0 && (
        <p class="muted note">
          {withoutVolume.has(command.name)
            ? "Zero volume (V = 0), inactive in all steps."
            : "Zero volume (V = 0) gives invalid forces. Exclude it from the steps."}
        </p>
      )}
      {messages.length > 0 && (
        <ul class="issues" aria-label="Issues">
          {messages.map((message) => (
            <li key={message}>
              <Icon name="warning" size={14} />
              {message}
            </li>
          ))}
        </ul>
      )}
      {dependents.length > 0 && (
        <p class="used-by">
          Used by{" "}
          {dependents.map((name, i) => (
            <span key={name}>
              {i > 0 && ", "}
              <button type="button" class="link" onClick={() => onSelect(name)}>
                {name}
              </button>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** A message without the index of its command, e.g. `commands/3: `. */
/** A message at its field without the field, e.g. of an expression. */
const withoutField = (message: string) =>
  message.replace(/^'[\w.]+' of '\w+': /, "");

const withoutIndex = (message: string) =>
  message.replace(/^commands\/\d+: /, "");

function findNode(store: ModelStore, name: string) {
  const stack = [...store.tree];
  while (stack.length) {
    const node = stack.pop()!;
    if (node.id === name && node.kind !== "group") return node;
    stack.push(...node.children);
  }
  return undefined;
}
