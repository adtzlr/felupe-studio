import type { Command } from "../core/commands";
import { initialDraft } from "../core/form";
import {
  type MeshFiles,
  meshDimensions,
  projectFileNames,
} from "../core/meshfiles";
import { dialogTitle, type RibbonItem } from "../core/ribbon";
import type { ModelStore } from "../core/store";
import {
  isScriptCommand,
  type ScriptCommand,
  scriptName,
} from "../core/templates";
import { CommandForm } from "./CommandForm";
import { Dialog } from "./Dialog";

interface Props {
  item: RibbonItem;
  store: ModelStore;
  onClose: () => void;
  /** Called with the name of the created object. */
  onCreated: (name: string) => void;
  /** Create the missing script of a new mesh or material and show it in the editor. */
  onCreateScript: (command: ScriptCommand) => void;
  /** The files of the project, e.g. for the cell types of its meshes. */
  files: MeshFiles;
}

export function CreateDialog({
  item,
  store,
  onClose,
  onCreated,
  onCreateScript,
  files,
}: Props) {
  const context = {
    commands: store.commands,
    meshes: meshDimensions(store.commands, files),
  };
  const draft = initialDraft(item.type, context, item.preset);
  // a new script is named like its object, unless one was opened for it
  const scripted =
    (item.type === "mesh.script" || item.type === "material.script") &&
    !draft.file;
  const fileOf = (name: string) =>
    scriptName(name, [...files.names, ...projectFileNames(store.commands)]);
  if (scripted) draft.file = fileOf(draft.name as string);
  const subtitle =
    item.label === dialogTitle(item)
      ? item.type
      : `${item.label} · ${item.type}`;
  const create = (command: Command) => {
    store.apply({ type: "add", command });
    onCreated(command.name);
    if (isScriptCommand(command) && !files.get(command.file))
      onCreateScript(command);
  };
  return (
    <Dialog title={dialogTitle(item)} subtitle={subtitle} onClose={onClose}>
      <CommandForm
        type={item.type}
        initial={draft}
        context={context}
        submitLabel="Create"
        idPrefix="new-"
        fileOf={scripted ? fileOf : undefined}
        onCancel={onClose}
        onSubmit={create}
      />
    </Dialog>
  );
}
