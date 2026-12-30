// The fields of the arguments of a material function of a file, with their default
// values from the run of the file (`functionsOf` of MeshFiles). A value without an
// argument stays a field, to clear it.
import type { Context, KeyField } from "./form";
import { FUNCTIONS } from "./materials";
import type { MeshFiles } from "./meshfiles";

/** The fields of the arguments of the function of a material of a file. */
export function argumentFields(files: MeshFiles): NonNullable<Context["keys"]> {
  return (type, key, draft) => {
    if (
      type !== "material.script" ||
      key !== "arguments" ||
      typeof draft.kind !== "string" ||
      !(draft.kind in FUNCTIONS) ||
      typeof draft.file !== "string"
    )
      return undefined;
    const name =
      typeof draft.function === "string" && draft.function
        ? draft.function
        : FUNCTIONS[draft.kind as keyof typeof FUNCTIONS];
    const signature = files.functionsOf(draft.file)?.[name];
    if (!signature) return undefined;
    const fields: KeyField[] = signature.arguments.map((argument) =>
      argument.default === undefined
        ? {
            name: argument.name,
            required: true,
            hint: `Argument of ${name} without a default value`,
          }
        : {
            name: argument.name,
            placeholder:
              argument.default === null ? "default" : String(argument.default),
            hint: `Argument of ${name}. Empty uses the default value`,
          },
    );
    if (signature.kwargs) return fields;
    const known = new Set(signature.arguments.map((a) => a.name));
    const given =
      typeof draft.arguments === "object" && draft.arguments !== null
        ? Object.keys(draft.arguments)
        : [];
    return [
      ...fields,
      ...given
        .filter((argument) => !known.has(argument))
        .map((argument) => ({
          name: argument,
          hint: `${name} has no argument '${argument}'. Clear the field`,
        })),
    ];
  };
}
