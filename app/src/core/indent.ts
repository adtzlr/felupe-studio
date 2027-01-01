// The keys Tab and Enter of the script editor: what they insert into the text.

const INDENT = "    ";

/** A replacement of a part of a text, and the selection after it. */
export interface TextEdit {
  start: number;
  end: number;
  text: string;
  selection: [number, number];
}

const lineStart = (text: string, at: number) =>
  text.lastIndexOf("\n", at - 1) + 1;

/** Insert an indentation at the cursor, or indent the selected lines. */
export function indent(text: string, start: number, end: number): TextEdit {
  if (start === end) {
    const column = start - lineStart(text, start);
    const spaces = INDENT.slice(column % INDENT.length);
    const cursor = start + spaces.length;
    return { start, end, text: spaces, selection: [cursor, cursor] };
  }
  return editLines(text, start, end, (line) => (line ? INDENT + line : line));
}

/** Take an indentation from the line of the cursor or from the selected lines. */
export const dedent = (text: string, start: number, end: number): TextEdit =>
  editLines(text, start, end, (line) => line.replace(/^(\t| {1,4})/, ""));

/** A new line with the indentation of the line before, one more after a colon. */
export function newLine(text: string, start: number, end: number): TextEdit {
  const before = text.slice(lineStart(text, start), start);
  const spaces = before.match(/^[ \t]*/)![0];
  const inserted = `\n${spaces}${/:\s*$/.test(before) ? INDENT : ""}`;
  const cursor = start + inserted.length;
  return { start, end, text: inserted, selection: [cursor, cursor] };
}

/** Change the lines of a selection, which keeps its place in the text. */
function editLines(
  text: string,
  start: number,
  end: number,
  change: (line: string) => string,
): TextEdit {
  const first = lineStart(text, start);
  // a selection up to the start of a line does not have this line
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const next = text.indexOf("\n", last);
  const stop = next < 0 ? text.length : next;
  const lines = text.slice(first, stop).split("\n");
  const changed = lines.map(change);
  const result = changed.join("\n");
  const moved = changed[0].length - lines[0].length;
  return {
    start: first,
    end: stop,
    text: result,
    selection: [
      Math.max(first, start + moved),
      Math.max(first, end + result.length - (stop - first)),
    ],
  };
}
