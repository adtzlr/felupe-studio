// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/preact";
import { describe, expect, it, vi } from "vitest";
import type { Save } from "../core/save";
import { MeshFiles } from "../core/meshfiles";
import { ModelStore } from "../core/store";
import { useProject } from "./useProject";

const script = new TextEncoder().encode("mesh = …");

function setup() {
  const store = new ModelStore();
  const files = new MeshFiles(undefined, { write: async () => {} });
  const save = vi.fn<Save>(async ({ name }, make) => {
    await make(name);
    return { name };
  });
  const { result } = renderHook(() =>
    useProject({
      store,
      files,
      save,
      onReset: () => {},
      onImport: () => {},
      onCreate: () => {},
      onParameters: () => {},
    }),
  );
  return { store, files, save, project: result };
}

const json = () =>
  new File(
    [
      JSON.stringify({
        schema_version: 5,
        commands: [{ command: "mesh.script", name: "disc", file: "disc.py" }],
      }),
    ],
    "disc.felupe.json",
  );

describe("files made in the app (#756)", () => {
  it("make an archive of a project file, which has only their names", async () => {
    const { files, save, project } = setup();
    await act(() => project.current.openFiles([json()]));
    expect(project.current.fileName).toBe("disc.felupe.json");
    // a file chosen on the disk stays next to the project file
    await act(async () => void (await files.add("disc.py", script)));
    expect(project.current.fileName).toBe("disc.felupe.json");
    expect(project.current.modified).toBe(false);

    await act(() => project.current.writeFile("disc.py", new Uint8Array([35])));
    expect(project.current.fileName).toBe("disc.felupe.zip");
    expect(project.current.modified).toBe(true);
    await act(() => project.current.save());
    expect(save.mock.calls[0][0].name).toBe("disc.felupe.zip");
    expect(project.current.modified).toBe(false);
  });

  it("do not rename a new project", async () => {
    const { project } = setup();
    await act(() => project.current.writeFile("disc.py", script));
    expect(project.current.fileName).toBe("untitled.felupe.zip");
    expect(project.current.modified).toBe(false);
  });
});
