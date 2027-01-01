// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/preact";
import { describe, expect, it, vi } from "vitest";
import type { Save } from "../core/save";
import { MeshFiles } from "../core/meshfiles";
import { ModelStore } from "../core/store";
import { useProject } from "./useProject";
import { useScripts } from "./useScripts";

const script = new TextEncoder().encode("mesh = …");

function setup() {
  const store = new ModelStore();
  const files = new MeshFiles(undefined, { write: async () => {} });
  const save = vi.fn<Save>(async ({ name }, make) => {
    await make(name);
    return { name };
  });
  const { result } = renderHook(() => {
    const scripts = useScripts(store.commands, files);
    const project = useProject({
      store,
      files,
      scripts,
      save,
      onReset: scripts.reset,
      onImport: () => {},
      onCreate: () => {},
      onParameters: () => {},
    });
    return { scripts, project };
  });
  return { files, save, app: result };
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
    const { files, save, app } = setup();
    await act(() => app.current.project.openFiles([json()]));
    expect(app.current.project.fileName).toBe("disc.felupe.json");
    // a file chosen on the disk stays next to the project file
    await act(async () => void (await files.add("disc.py", script)));
    expect(app.current.project.fileName).toBe("disc.felupe.json");
    expect(app.current.project.modified).toBe(false);

    await act(() =>
      app.current.project.writeFile("disc.py", new Uint8Array([35])),
    );
    expect(app.current.project.fileName).toBe("disc.felupe.zip");
    expect(app.current.project.modified).toBe(true);
    await act(() => app.current.project.save());
    expect(save.mock.calls[0][0].name).toBe("disc.felupe.zip");
    expect(app.current.project.modified).toBe(false);
  });

  it("do not rename a new project", async () => {
    const { app } = setup();
    await act(() => app.current.project.writeFile("disc.py", script));
    expect(app.current.project.fileName).toBe("untitled.felupe.zip");
    expect(app.current.project.modified).toBe(false);
  });

  it("have the edited scripts in the saved project", async () => {
    const { files, save, app } = setup();
    await act(() => app.current.project.openFiles([json()]));
    await act(async () => void (await files.add("disc.py", script)));
    act(() => app.current.scripts.edit("disc.py", "mesh = 1\n"));
    expect(app.current.project.modified).toBe(true);
    // the script of the project stays as it is until it is saved
    expect(files.dataOf("disc.py")).toBe(script);
    await act(() => app.current.project.save());
    expect(save.mock.calls[0][0].name).toBe("disc.felupe.zip");
    expect(new TextDecoder().decode(files.dataOf("disc.py"))).toBe(
      "mesh = 1\n",
    );
    expect(app.current.scripts.edited).toEqual([]);
    expect(app.current.project.modified).toBe(false);
  });
});

describe("edited scripts (#756)", () => {
  it("are no change with the saved text, and know a replaced file", async () => {
    const { files, app } = setup();
    await act(() => app.current.project.openFiles([json()]));
    const windows = new TextEncoder().encode("a = 1\r\nb = 2\r\n");
    await act(async () => void (await files.add("disc.py", windows)));
    const scripts = () => app.current.scripts;
    expect(scripts().text("disc.py")).toBe("a = 1\nb = 2\n");
    act(() => scripts().edit("disc.py", "a = 1\n"));
    expect(scripts().edited).toEqual(["disc.py"]);
    act(() => scripts().edit("disc.py", "a = 1\nb = 2\n"));
    expect(scripts().edited).toEqual([]);

    act(() => scripts().edit("disc.py", "a = 3\n"));
    await act(() => app.current.project.writeFile("disc.py", script));
    expect(scripts().text("disc.py")).toBe("a = 3\n");
    expect(scripts().replaced("disc.py")).toBe(true);
    act(() => scripts().discard("disc.py"));
    expect(scripts().text("disc.py")).toBe("mesh = …");

    act(() => scripts().edit("disc.py", "a = 3\n"));
    act(() => app.current.project.newProject());
    expect(scripts().names).toEqual([]);
    expect(app.current.project.modified).toBe(false);
  });
});
