// The templates of the scripts of user-defined materials (ADR 0025), files of the
// package felupe_studio. A golden case runs them, so a broken template fails CI.
import constitutive from "../../../python/felupe_studio/templates/material_constitutive.py?raw";
import hyperelastic from "../../../python/felupe_studio/templates/material_hyperelastic.py?raw";
import strain from "../../../python/felupe_studio/templates/material_strain.py?raw";
import type { MaterialScript } from "./commands";
import type { Save, Saved } from "./save";

/** The template of the script of a material, by its kind. */
export const TEMPLATES: Record<MaterialScript["kind"], string> = {
  constitutive,
  // a strain energy function of tensortrax
  hyperelastic,
  // a strain-based function of fem.MaterialStrain
  strain,
};

/** The name of a template of a material without a name of its file yet. */
export const TEMPLATE_FILE = "material.py";

/**
 * Save the template of a kind under a name, with the save dialog where the browser
 * has one, else as a download: the saved file, or undefined if the dialog was
 * cancelled.
 */
export function saveTemplate(
  save: Save,
  kind: MaterialScript["kind"],
  name: string,
): Promise<Saved | undefined> {
  return save(
    { name, kind: "project" },
    () => new Blob([TEMPLATES[kind]], { type: "text/x-python" }),
  );
}
