import { describe, expect, it } from "vitest";
import { dedent, indent, newLine, type TextEdit } from "./indent";

// "|" marks the selection, a single one the cursor
function apply(
  marked: string,
  edit: (text: string, start: number, end: number) => TextEdit,
): string {
  const parts = marked.split("|");
  const text = parts.join("");
  const start = parts[0].length;
  const end = parts.length > 2 ? start + parts[1].length : start;
  const change = edit(text, start, end);
  const result =
    text.slice(0, change.start) + change.text + text.slice(change.end);
  const [a, b] = change.selection;
  return a === b
    ? `${result.slice(0, a)}|${result.slice(a)}`
    : `${result.slice(0, a)}|${result.slice(a, b)}|${result.slice(b)}`;
}

describe("the keys of the script editor (#756)", () => {
  it("indent up to the next column of four", () => {
    expect(apply("|n = 1", indent)).toBe("    |n = 1");
    expect(apply("  |n = 1", indent)).toBe("    |n = 1");
  });

  it("indent and dedent the selected lines", () => {
    expect(apply("a\n|b\n\nc|\nd", indent)).toBe("a\n    |b\n\n    c|\nd");
    expect(apply("|a\nb\n|c", indent)).toBe("    |a\n    b\n|c");
    expect(apply("    |a\n  b|", dedent)).toBe("|a\nb|");
  });

  it("dedent the line of the cursor", () => {
    expect(apply("a\n    b|", dedent)).toBe("a\nb|");
    expect(apply("a\n  |  b", dedent)).toBe("a\n|b");
    expect(apply("a|", dedent)).toBe("a|");
  });

  it("keep the indentation of a new line", () => {
    expect(apply("    a = 1|", newLine)).toBe("    a = 1\n    |");
    expect(apply("  for i in x:|", newLine)).toBe("  for i in x:\n      |");
    expect(apply("  |a|b", newLine)).toBe("  \n  |b");
  });
});
