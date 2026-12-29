// Saving files: with the save dialog of the system, else as downloads. A browser that
// refuses the dialog gets downloads for the rest of the session, after one note.
import { useRef, useState } from "preact/hooks";
import {
  type FileData,
  type SavePicker,
  saver,
  systemPicker,
} from "../core/save";
import type { Banner } from "./useProject";

/** The note of a browser that refuses the save dialog. */
export const REFUSED: Banner = {
  title:
    "This browser does not allow choosing a save location, so files are downloaded.",
  lines: [
    "In Chrome and Edge, enable the site setting File editing (unless blocked by a browser policy), then reload the page.",
  ],
  info: true,
};

interface Options {
  /** The save dialog; the default is that of the browser, if it has one. */
  picker?: SavePicker;
  download: (name: string, data: FileData) => void;
  /** The browser refused the save dialog: called once. */
  onRefused: () => void;
}

export function useSaver({ picker: given, download, onRefused }: Options) {
  const [picker] = useState(() => given ?? systemPicker());
  const [refused, setRefused] = useState(false);
  // the callback of the latest render
  const latest = useRef(onRefused);
  latest.current = onRefused;
  // one saver for the session: it keeps whether the browser refused the dialog
  const [save] = useState(() =>
    saver({
      picker,
      download,
      onRefused: () => {
        setRefused(true);
        latest.current();
      },
    }),
  );
  return {
    save,
    /** Whether a save opens the save dialog, else it is a download. */
    dialog: !!picker && !refused,
  };
}
