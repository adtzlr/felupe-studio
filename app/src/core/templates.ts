// The templates of the scripts of user-defined materials (ADR 0025), files of the
// package felupe_studio. A golden case runs them, so a broken template fails CI.
import constitutive from "../../../python/felupe_studio/templates/material_constitutive.py?raw";
import hyperelastic from "../../../python/felupe_studio/templates/material_hyperelastic.py?raw";
import strain from "../../../python/felupe_studio/templates/material_strain.py?raw";
import type { MaterialScript } from "./commands";

/** The template of the script of a material, by its kind. */
export const TEMPLATES: Record<MaterialScript["kind"], string> = {
  constitutive,
  // a strain energy function of tensortrax
  hyperelastic,
  // a strain-based function of fem.MaterialStrain
  strain,
};

/** A name for the script of a new material that is not taken: that of the material. */
export function scriptName(material: string, taken: readonly string[]): string {
  let name = `${material}.py`;
  for (let i = 2; taken.includes(name); i++) name = `${material}_${i}.py`;
  return name;
}
