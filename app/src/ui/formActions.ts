// The actions of the hints of the fields of a form: *Download template* saves the
// script template of a material (ADR 0025), so a new material starts from a file that
// runs.
import type { MaterialScript } from "../core/commands";
import type { Save } from "../core/save";
import { saveTemplate, TEMPLATE_FILE } from "../core/templates";
import type { CommandType } from "../core/validate";
import type { FieldAction } from "./useCommandForm";

type Actions = Readonly<Record<string, FieldAction>>;

/** The actions of the hints of the form of a command, by the keys of its fields. */
export function formActions(
  type: CommandType,
  save: Save,
): Actions | undefined {
  return type === "material.script" ? templateActions(save) : undefined;
}

/**
 * The action of the hint of *Script*: it saves the template of the *Kind* under the
 * name in *Script*, or `material.py`. *Script* takes the name of the saved file. A
 * cancelled dialog changes nothing.
 */
function templateActions(save: Save): Actions {
  return {
    file: {
      label: "Download template",
      title:
        "Save a minimal script of the chosen kind under the name in Script. Edit it, then choose it",
      run: async (form, spec) => {
        const { kind, file } = form.draft as Partial<MaterialScript>;
        const name = file || TEMPLATE_FILE;
        let saved;
        try {
          saved = await saveTemplate(save, kind ?? "constitutive", name);
        } catch (error) {
          throw new Error(`Template not saved: ${(error as Error).message}`, {
            cause: error,
          });
        }
        if (saved && saved.name !== file) form.change(spec, saved.name);
      },
    },
  };
}
