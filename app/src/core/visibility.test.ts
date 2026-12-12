import { describe, expect, it } from "vitest";
import { hiddenObjects } from "./meshtools";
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

  it("draws the selected point set with its own eye off (hidden by default)", () => {
    const eyes = new Set(["a", "b", "m"]);
    expect([...hiddenInViewport(commands, eyes, new Set(), "a")]).toEqual([
      "b",
      "m",
    ]);
    // another selected object with its own eye off stays hidden
    expect(hiddenInViewport(commands, eyes, new Set(), "m").has("m")).toBe(
      true,
    );
  });
});

describe("hiddenObjects", () => {
  it("hides the point sets by default, until the user shows them", () => {
    expect([...hiddenObjects(commands, new Set())]).toEqual(["a", "b"]);
    expect([...hiddenObjects(commands, new Set(["a", "fix"]))].sort()).toEqual([
      "b",
      "fix",
    ]);
  });
});
