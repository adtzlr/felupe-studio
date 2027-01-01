// The ribbon tab Script: the FElupe script of the model, and the editor of the Python
// scripts of its meshes and materials.
import type { ComponentProps } from "preact";
import type { MeshFiles } from "../core/meshfiles";
import { ScriptEditor } from "./ScriptEditor";
import { ScriptView } from "./ScriptView";
import type { Scripts } from "./useScripts";

interface Props extends ComponentProps<typeof ScriptView> {
  files: MeshFiles;
  scripts: Scripts;
  onSaveScript: (name: string) => void;
  onDownloadScript: (name: string, text: string) => void;
}

export function ScriptPane({
  files,
  scripts,
  onSaveScript,
  onDownloadScript,
  ...view
}: Props) {
  const { names, edited, shown, show } = scripts;
  return (
    <main class="script-view" aria-label="Script" hidden={!view.active}>
      {names.length > 0 && (
        <div class="script-files" role="group" aria-label="Scripts">
          {[undefined, ...names].map((name) => (
            <button
              key={name ?? ""}
              type="button"
              class="script-file"
              aria-pressed={name === shown}
              onClick={() => show(name)}
            >
              {name ?? "Model (read-only)"}
              {name && edited.includes(name) && (
                <span aria-label="not saved">•</span>
              )}
            </button>
          ))}
        </div>
      )}
      {shown === undefined ? (
        <ScriptView {...view} />
      ) : (
        <ScriptEditor
          name={shown}
          scripts={scripts}
          commands={view.store.commands}
          files={files}
          onSave={onSaveScript}
          onDownload={onDownloadScript}
        />
      )}
    </main>
  );
}
