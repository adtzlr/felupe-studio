import type { Command, MaterialScript } from "../core/commands";
import { initialDraft } from "../core/form";
import {
  type MeshFiles,
  meshDimensions,
  projectFileNames,
} from "../core/meshfiles";
import { dialogTitle, type RibbonItem } from "../core/ribbon";
import type { ModelStore } from "../core/store";
import { scriptName } from "../core/templates";
import { CommandForm } from "./CommandForm";
import { Dialog } from "./Dialog";

interface Props {
  item: RibbonItem;
  store: ModelStore;
  onClose: () => void;
  /** Called with the name of the created object. */
  onCreated: (name: string) => void;
  /** Create the missing script of a new material and show it in the editor. */
  onCreateScript: (material: MaterialScript) => void;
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
  if (item.type === "material.script")
    draft.file ??= scriptName(draft.name as string, [
      ...files.names,
      ...projectFileNames(store.commands),
    ]);
  const subtitle =
    item.label === dialogTitle(item)
      ? item.type
      : `${item.label} · ${item.type}`;
  const create = (command: Command) => {
    store.apply({ type: "add", command });
    onCreated(command.name);
    if (command.command === "material.script" && !files.get(command.file))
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
        onCancel={onClose}
        onSubmit={create}
      />
    </Dialog>
  );
}
