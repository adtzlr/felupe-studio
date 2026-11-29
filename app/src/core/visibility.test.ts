import { describe, expect, it } from "vitest";
import { hiddenInViewport } from "./visibility";

const commands = [
  { command: "mesh.add", name: "m" },
  { command: "pointset.add", name: "a" },
  { command: "pointset.add", name: "b" },
  { command: "boundary.add", name: "fix" },
];

describe("hiddenInViewport", () => {
  it("hides the objects of a hidden group, not those of other groups", () => {
    const hidden = hiddenInViewport(
      commands,
      new Set(),
      new Set(["group:pointset"]),
    );
    expect([...hidden]).toEqual(["a", "b"]);
  });

  it("keeps the own eyes, and draws the selected object of a hidden group", () => {
    const hidden = hiddenInViewport(
      commands,
      new Set(["fix"]),
      new Set(["group:pointset"]),
      "a",
    );
    expect([...hidden].sort()).toEqual(["b", "fix"]);
  });

  it("hides a new object of a hidden group", () => {
    const groups = new Set(["group:pointset"]);
    const more = [...commands, { command: "pointset.add", name: "c" }];
    expect(hiddenInViewport(more, new Set(), groups).has("c")).toBe(true);
  });
});
