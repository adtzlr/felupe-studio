// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MaterialScript } from "../core/commands";
import { MeshFiles } from "../core/meshfiles";
import { ribbonGroups } from "../core/ribbon";
import { ModelStore } from "../core/store";
import { CreateDialog } from "./CreateDialog";

afterEach(cleanup);

/** The item of the ribbon of a kind of a material of a file, e.g. `strain`. */
const itemOf = (id: string) => {
  const item = ribbonGroups("materials")
    .flat()
    .find((i) => i.id === id);
  if (!item) throw new Error(`no item ${id}`);
  return item;
};

/** The dialog of a new object of a ribbon item, in a project with files. */
async function setup(id: string, loaded: string[] = []) {
  const store = new ModelStore();
  const files = new MeshFiles();
  for (const name of loaded) await files.add(name, new Uint8Array([1]));
  const onCreated = vi.fn();
  const onCreateScript = vi.fn<(material: MaterialScript) => void>();
  render(
    <CreateDialog
      item={itemOf(id)}
      store={store}
      files={files}
      onClose={() => {}}
      onCreated={onCreated}
      onCreateScript={onCreateScript}
    />,
  );
  const dialog = screen.getByRole("dialog");
  const field = (label: string) =>
    within(dialog).getByLabelText(label) as HTMLInputElement;
  const create = () =>
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
  return { store, field, create, onCreated, onCreateScript };
}

describe("the script of a new user-defined material (#761)", () => {
  it("is created with the material, under a free name", async () => {
    const { store, field, create, onCreated, onCreateScript } = await setup(
      "material.script:strain",
      ["material_1.py"],
    );
    expect(field("Script").value).toBe("material_1_2.py");
    create();
    const material = {
      command: "material.script",
      name: "material_1",
      kind: "strain",
      file: "material_1_2.py",
    };
    expect(store.commands).toEqual([material]);
    expect(onCreated).toHaveBeenCalledWith("material_1");
    expect(onCreateScript).toHaveBeenCalledExactlyOnceWith(material);
  });

  it("has the chosen name and kind", async () => {
    const { field, create, onCreateScript } = await setup(
      "material.script:strain",
    );
    fireEvent.input(field("Script"), { target: { value: "rubber.py" } });
    fireEvent.change(field("Kind"), { target: { value: "hyperelastic" } });
    create();
    expect(onCreateScript.mock.calls[0][0]).toMatchObject({
      kind: "hyperelastic",
      file: "rubber.py",
    });
  });

  it("is a script of the project if it has one of the name", async () => {
    const { store, field, create, onCreateScript } = await setup(
      "material.script:strain",
      ["rubber.py"],
    );
    fireEvent.input(field("Script"), { target: { value: "rubber.py" } });
    create();
    expect(store.commands[0]).toMatchObject({ file: "rubber.py" });
    expect(onCreateScript).not.toHaveBeenCalled();
  });

  it("needs a name that ends with .py", async () => {
    const { store, field, create } = await setup("material.script:strain");
    fireEvent.input(field("Script"), { target: { value: "rubber" } });
    create();
    expect(store.commands).toEqual([]);
    expect(
      screen.getByText("Enter a file name that ends with .py."),
    ).toBeTruthy();
  });
});
