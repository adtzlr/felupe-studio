// The templates of the scripts of meshes (ADR 0009) and of user-defined materials
// (ADR 0025), files of the package felupe_studio, whose tests run them.
import constitutive from "../../../python/felupe_studio/templates/material_constitutive.py?raw";
import hyperelastic from "../../../python/felupe_studio/templates/material_hyperelastic.py?raw";
import strain from "../../../python/felupe_studio/templates/material_strain.py?raw";
import mesh2d from "../../../python/felupe_studio/templates/mesh_2d.py?raw";
import mesh3d from "../../../python/felupe_studio/templates/mesh_3d.py?raw";
import { analysisOf, is2d } from "./analysis";
import type { Command, MaterialScript, MeshScript } from "./commands";

const MATERIALS: Record<MaterialScript["kind"], string> = {
  constitutive,
  // a strain energy function of tensortrax
  hyperelastic,
  // a strain-based function of fem.MaterialStrain
  strain,
};

/** An object of the model that is made by a Python script of the project. */
export type ScriptCommand = MeshScript | MaterialScript;

export const isScriptCommand = (command: Command): command is ScriptCommand =>
  command.command === "mesh.script" || command.command === "material.script";

/** The template of the script of a new mesh or material of a model. */
export function scriptTemplate(
  command: ScriptCommand,
  commands: readonly Command[],
): string {
  if (command.command === "material.script") return MATERIALS[command.kind];
  return is2d(analysisOf(commands)) ? mesh2d : mesh3d;
}

/** A name for the script of a new object that is not taken: that of the object. */
export function scriptName(object: string, taken: readonly string[]): string {
  let name = `${object}.py`;
  for (let i = 2; taken.includes(name); i++) name = `${object}_${i}.py`;
  return name;
}
