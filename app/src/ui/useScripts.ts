// The Python scripts of the project in the script editor: the shown one, and the
// edited texts that are not saved yet.
import { useEffect, useState } from "preact/hooks";
import type { Command } from "../core/commands";
import { isScript, type MeshFiles, projectFileNames } from "../core/meshfiles";

interface Draft {
  text: string;
  /** The saved script that was edited. */
  of?: Uint8Array;
}

/** The text of a saved script, with the line breaks of a text area. */
const textOf = (data?: Uint8Array) =>
  data && new TextDecoder().decode(data).replace(/\r\n?/g, "\n");

export function useScripts(commands: readonly Command[], files: MeshFiles) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(new Map());
  const [shown, show] = useState<string>();
  const names = projectFileNames(commands).filter(isScript);
  const edited = names.filter((name) => drafts.has(name));

  const setDraft = (name: string, draft?: Draft) =>
    setDrafts((current) => {
      const next = new Map(current);
      if (draft) next.set(name, draft);
      else next.delete(name);
      return next;
    });

  // the browser asks before it closes the page with edited scripts
  const unsaved = edited.length > 0;
  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);

  return {
    /** The scripts of the project. */
    names,
    /** The scripts with changes that are not saved. */
    edited,
    /** The script in the editor, none for the script of the model. */
    shown: shown !== undefined && names.includes(shown) ? shown : undefined,
    show,
    /** The edited text of a script, else its saved one. */
    text: (name: string) =>
      drafts.get(name)?.text ?? textOf(files.dataOf(name)),
    /** An edited script was replaced meanwhile, e.g. by an agent. */
    replaced: (name: string) => {
      const draft = drafts.get(name);
      return draft !== undefined && draft.of !== files.dataOf(name);
    },
    edit: (name: string, text: string) => {
      const data = files.dataOf(name);
      const of = drafts.has(name) ? drafts.get(name)!.of : data;
      setDraft(name, text === textOf(data) ? undefined : { text, of });
    },
    discard: (name: string) => setDraft(name),
    /** Forget the edited scripts, e.g. for another project. */
    reset: () => {
      setDrafts(new Map());
      show(undefined);
    },
  };
}

export type Scripts = ReturnType<typeof useScripts>;
