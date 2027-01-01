import { describe, expect, it } from "vitest";
import type { Command } from "./commands";
import { type ScriptCommand, scriptTemplate } from "./templates";

const mesh: ScriptCommand = {
  command: "mesh.script",
  name: "mesh_1",
  file: "mesh_1.py",
};

describe("the template of a mesh script (#763)", () => {
  it.each([
    ["3d", "mesh = fem.Cube("],
    ["plane-strain", "mesh = fem.Rectangle("],
    ["axisymmetric", "mesh = fem.Rectangle("],
  ] as const)("makes a mesh of the analysis %s", (analysis, line) => {
    const settings: Command = {
      command: "model.settings",
      name: "settings",
      analysis,
    };
    expect(scriptTemplate(mesh, [settings])).toContain(`\n${line}`);
  });

  it("is that of a 3D model without settings", () => {
    expect(scriptTemplate(mesh, [])).toContain("\nmesh = fem.Cube(");
  });
});
