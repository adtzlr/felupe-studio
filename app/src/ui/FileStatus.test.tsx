// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Command, MaterialScript } from "../core/commands";
import { inspectMaterials, MeshFiles } from "../core/meshfiles";
import type { MaterialInfo } from "../worker/protocol";
import { FileStatus, madeMaterial } from "./FileStatus";

afterEach(cleanup);

const material: MaterialScript = {
  command: "material.script",
  name: "rubber",
  kind: "constitutive",
  file: "soft.py",
};
const commands: Command[] = [
  { command: "parameter.add", name: "mu", value: 1 },
  material,
];

/** The status of the material, its script run in a fake of Python. */
function setup(answer: MaterialInfo) {
  const files = new MeshFiles(undefined, {
    write: async () => {},
    inspect: async () => answer,
  });
  const onCreateScript = vi.fn();
  render(
    <FileStatus
      command={material}
      commands={commands}
      files={files}
      onEditScript={() => {}}
      onCreateScript={onCreateScript}
    />,
  );
  // like the app, once the file is written
  const choose = async () => {
    await files.add("soft.py", new Uint8Array([1]));
    inspectMaterials(commands, files);
  };
  return { files, choose, onCreateScript };
}

describe("the script of a material in its properties (#423)", () => {
  it("says what its umat is", () => {
    expect(madeMaterial({ file: "soft.py", type: "NeoHooke" })).toBe(
      "umat: NeoHooke · no state variables",
    );
    expect(
      madeMaterial({ file: "soft.py", type: "OgdenRoxburgh", statevars: 1 }),
    ).toBe("umat: OgdenRoxburgh · 1 state variable");
    expect(
      madeMaterial({
        file: "soft.py",
        type: "MaterialStrain(linear_elastic_plastic_isotropic_hardening)",
        statevars: 28,
      }),
    ).toBe(
      "umat: MaterialStrain(linear_elastic_plastic_isotropic_hardening) · 28 state variables",
    );
    // a time-dependent material
    expect(
      madeMaterial({
        file: "visco.py",
        type: "Hyperelastic(finite_strain_viscoelastic)",
        statevars: 6,
        time_dependent: true,
      }),
    ).toBe(
      "umat: Hyperelastic(finite_strain_viscoelastic) · 6 state variables · time-dependent",
    );
  });

  it("shows what its run with the parameters made", async () => {
    const { choose } = setup({
      file: "soft.py",
      type: "NeoHooke",
      statevars: 0,
    });
    expect(screen.getByText("not loaded")).toBeTruthy();
    await choose();
    await waitFor(() =>
      expect(
        screen.getByText("umat: NeoHooke · no state variables"),
      ).toBeTruthy(),
    );
    expect(screen.queryByText("not loaded")).toBeNull();
    expect(screen.getByRole("button", { name: "Replace file…" })).toBeTruthy();
  });

  it("shows the error of its run with the traceback of the script", async () => {
    const traceback =
      'Traceback (most recent call last):\n  File "soft.py", line 3, in <module>\n';
    const { choose } = setup({
      file: "soft.py",
      error: "NameError: name 'bulk' is not defined",
      traceback,
    });
    await choose();
    await waitFor(() =>
      expect(
        screen.getByText("NameError: name 'bulk' is not defined"),
      ).toBeTruthy(),
    );
    expect(screen.getByText("Script traceback")).toBeTruthy();
    expect(document.querySelector(".traceback pre")!.textContent).toBe(
      traceback,
    );
  });
});

describe("a script that is not loaded (#765)", () => {
  it("is created from the template, until it is a file of the project", async () => {
    const { choose, onCreateScript } = setup({
      file: "soft.py",
      type: "NeoHooke",
    });
    fireEvent.click(screen.getByRole("button", { name: "Create script" }));
    expect(onCreateScript).toHaveBeenCalledExactlyOnceWith(material);
    await choose();
    await screen.findByRole("button", { name: "Edit" });
    expect(screen.queryByRole("button", { name: "Create script" })).toBeNull();
  });
});

describe("the name of a chosen file (#493)", () => {
  /** Chooses a file of a name in the file input of the properties. */
  const choose = (name: string) => {
    const input = screen.getByTestId("mesh-file") as HTMLInputElement;
    const file = new File([new Uint8Array([1])], name);
    Object.defineProperty(input, "files", {
      value: [file],
      configurable: true,
    });
    fireEvent.change(input);
  };

  it("names the stored name in the tooltip of the button", async () => {
    const { files } = setup({ file: "soft.py", type: "NeoHooke" });
    const button = () => screen.getByRole("button", { name: /file…$/ });
    expect(button().getAttribute("title")).toBe(
      "Choose soft.py. The chosen file is stored under this name",
    );
    await files.add("soft.py", new Uint8Array([1]));
    await waitFor(() =>
      expect(button().getAttribute("title")).toContain("Replace soft.py."),
    );
  });

  it("says that a file of another name is stored under the referenced name", async () => {
    const { files } = setup({ file: "soft.py", type: "NeoHooke" });
    expect(screen.queryByRole("status")).toBeNull();
    choose("soft_v2.py");
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "soft_v2.py is stored as soft.py",
      ),
    );
    expect(files.get("soft.py")).toBeTruthy();
    expect(files.get("soft_v2.py")).toBeUndefined();
  });

  it("says nothing for a file of the referenced name", async () => {
    const { files } = setup({ file: "soft.py", type: "NeoHooke" });
    choose("soft_v2.py");
    await waitFor(() => expect(screen.getByRole("status")).toBeTruthy());
    choose("soft.py");
    await waitFor(() => expect(files.get("soft.py")).toBeTruthy());
    expect(screen.queryByRole("status")).toBeNull();
  });
});
