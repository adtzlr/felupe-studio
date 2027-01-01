// The editor of a Python script of the project: a text area with a transparent text
// over the highlighted one.
import { useMemo, useRef } from "preact/hooks";
import type { Command } from "../core/commands";
import { highlightPython } from "../core/highlight";
import { dedent, indent, newLine, type TextEdit } from "../core/indent";
import {
  type FileState,
  type MaterialState,
  materialStatus,
  type MeshFiles,
  meshStatus,
} from "../core/meshfiles";
import { isScriptCommand } from "../core/templates";
import { matches, withHint } from "../core/shortcuts";
import { madeMaterial, madeMesh, Traceback } from "./FileStatus";
import { PythonTokens } from "./PythonTokens";
import type { Scripts } from "./useScripts";

interface Props {
  name: string;
  scripts: Scripts;
  commands: readonly Command[];
  files: MeshFiles;
  onSave: (name: string) => void;
  onDownload: (name: string, text: string) => void;
}

interface Result {
  /** The mesh or the material of the script. */
  object: string;
  state?: (FileState | MaterialState)["state"];
  /** What the script made for it, if it ran. */
  made?: string;
  error?: { message: string; traceback?: string };
}

/** What a script made for each of its meshes and materials. */
function resultsOf(
  name: string,
  commands: readonly Command[],
  files: MeshFiles,
): Result[] {
  return commands
    .filter(isScriptCommand)
    .filter((command) => command.file === name)
    .map((command) => {
      let status, made;
      if (command.command === "mesh.script") {
        status = meshStatus(command, commands, files);
        if (status?.state === "ready") made = madeMesh(status.info);
      } else {
        status = materialStatus(command, commands, files);
        if (status?.state === "ready") made = madeMaterial(status.info);
      }
      return {
        object: command.name,
        state: status?.state,
        made,
        error: status?.state === "error" ? status : undefined,
      };
    });
}

/** Edit a text area like the keyboard does, so that the browser can undo it. */
function applyEdit(area: HTMLTextAreaElement, edit: TextEdit) {
  if (area.value.slice(edit.start, edit.end) === edit.text) return;
  area.setSelectionRange(edit.start, edit.end);
  const done = edit.text
    ? document.execCommand?.("insertText", false, edit.text)
    : document.execCommand?.("delete");
  if (!done) {
    area.setRangeText(edit.text);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  }
  area.setSelectionRange(...edit.selection);
  // the browser scrolls to the cursor only on the focus
  area.blur();
  area.focus();
}

export function ScriptEditor({
  name,
  scripts,
  commands,
  files,
  onSave,
  onDownload,
}: Props) {
  const text = scripts.text(name);
  // the last line of the text area is shown also if it is empty
  const lines = useMemo(
    () => (text === undefined ? [] : highlightPython(`${text}\n`)),
    [text],
  );
  // after Escape, Tab leaves the editor
  const leaving = useRef(false);

  if (text === undefined)
    return (
      <p class="script-message muted">
        {name} is not loaded. Choose the file or create it in the properties of
        its object.
      </p>
    );

  const edited = scripts.edited.includes(name);
  const results = resultsOf(name, commands, files);
  // the objects of a script share its error
  const errors = new Map(
    results.flatMap(({ error }) => (error ? [[error.message, error]] : [])),
  );
  const made = results.filter((result) => result.made);
  const status = [
    `${lines.length} lines`,
    edited &&
      (scripts.replaced(name) ? "not saved, file replaced" : "not saved"),
    results.some((result) => result.state === "reading") && "running…",
  ];

  const onKeyDown = (event: KeyboardEvent) => {
    const area = event.currentTarget as HTMLTextAreaElement;
    const leave = leaving.current;
    leaving.current =
      event.key === "Escape" || (leave && event.key === "Shift");
    if (matches(event, "save")) {
      event.preventDefault();
      if (edited) onSave(name);
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing)
      return;
    const change =
      event.key === "Tab" && !leave
        ? event.shiftKey
          ? dedent
          : indent
        : event.key === "Enter" && !event.shiftKey
          ? newLine
          : undefined;
    if (!change) return;
    event.preventDefault();
    applyEdit(area, change(area.value, area.selectionStart, area.selectionEnd));
  };

  return (
    <>
      <div class="script-bar">
        <span class="muted" role="status">
          {status.filter(Boolean).join(" · ")}
        </span>
        <button
          type="button"
          class="button"
          disabled={!edited}
          title="Back to the saved script"
          onClick={() => scripts.discard(name)}
        >
          Discard
        </button>
        <button
          type="button"
          class="button"
          onClick={() => onDownload(name, text)}
        >
          Download
        </button>
        <button
          type="button"
          class="button primary"
          disabled={!edited}
          title={withHint("Save the script in the project and run it", "save")}
          onClick={() => onSave(name)}
        >
          Save
        </button>
      </div>
      <div class="script-code">
        <div class="script-editor">
          <div aria-hidden="true">
            {lines.map((tokens, i) => (
              <div key={i} class="script-line">
                <span class="script-number">{i + 1}</span>
                <PythonTokens tokens={tokens} />
              </div>
            ))}
          </div>
          <textarea
            // the undo of the browser is that of one script
            key={name}
            value={text}
            aria-label={name}
            aria-describedby="script-editor-keys"
            wrap="off"
            spellcheck={false}
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            onInput={(event) => scripts.edit(name, event.currentTarget.value)}
            onKeyDown={onKeyDown}
          />
          <span id="script-editor-keys" class="visually-hidden">
            Tab indents. Press Escape, then Tab to leave the editor.
          </span>
        </div>
      </div>
      {made.length > 0 && (
        <div
          class="script-results muted"
          role="group"
          aria-label="Results of the script"
        >
          {made.map(({ object, made }) => (
            <div key={object}>
              {object} · {made}
            </div>
          ))}
        </div>
      )}
      {errors.size > 0 && (
        <div
          class="script-results"
          role="alert"
          aria-label="Errors of the script"
        >
          {[...errors.values()].map(({ message, traceback }) => (
            <div key={message}>
              <span class="field-error">{message}</span>
              {traceback && <Traceback text={traceback} />}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
