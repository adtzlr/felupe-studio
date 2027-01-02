// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/preact";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import projectText from "../../../tests/data/two_sections.felupe.json?raw";
import fixture from "../../../tests/data/two_sections.json";
import type { Command, CommandList } from "../core/commands";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MeshFiles } from "../core/meshfiles";
import { INDEX } from "../core/samples";
import { IndexedDBSession, type SessionStorage } from "../core/session";
import type { FileData, PickerOptions, SaveHandle } from "../core/save";
import { ModelStore } from "../core/store";
import type {
  RuntimeClient,
  Ready,
  ScriptView as ScriptViewData,
} from "../worker/client";
import type {
  JobEvent,
  JobResult,
  LiveSettings,
  Quantity,
  ResultFile,
  ResultRanges,
  ResultScene,
  ValuesMethod,
} from "../worker/protocol";
import { readSamples } from "../vite/samples";
import { storageKey } from "../brand";
import { App, BROWSER, COMPACT, NARROW } from "./App";
import { commandLine } from "./Footer";

afterEach(cleanup);

// the samples of app/samples, read like the build does; the working
// directory of the tests is app/
const SAMPLES = readSamples(resolve("samples"));

/** The list and the files of the samples, like the app on a server serves them. */
const serve = (async (url: string | URL | Request) => {
  const path = new URL(String(url)).pathname.replace(/^\//, "");
  if (path === INDEX) return new Response(JSON.stringify(SAMPLES));
  const file = resolve(path);
  return existsSync(file)
    ? new Response(readFileSync(file))
    : new Response("", { status: 404 });
}) as typeof fetch;

const material = {
  command: "material.add",
  name: "rubber",
  model: "NeoHookeCompressible",
  parameters: { mu: 1, lmbda: 2 },
} as const;

function client(ready: Promise<Ready>, extra: Partial<RuntimeClient> = {}) {
  return { ready, onRestart: () => () => {}, ...extra } as RuntimeClient;
}

const readyValue: Ready = {
  versions: {
    python: "3.14.2",
    pyodide: "314.0.7",
    felupe: "12.0.0",
    numpy: "2",
    scipy: "1",
  },
  timings: { pyodide: 1, packages: 1, felupe: 1, total: 3 },
};

/** Choose an item of the File menu of the header. */
const fileMenu = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name: "File" }));
  fireEvent.click(
    within(screen.getByRole("menu", { name: "File" })).getByRole("menuitem", {
      name,
    }),
  );
};

describe("App shell", () => {
  it("has the regions of the layout", async () => {
    render(<App store={new ModelStore()} fetchSample={serve} />);
    expect(screen.getByRole("banner")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Workspace" })).toBeTruthy();
    expect(screen.getByRole("tablist", { name: "Ribbon" })).toBeTruthy();
    expect(
      screen.getByRole("navigation", { name: "Model browser" }),
    ).toBeTruthy();
    // the properties panel opens with a selection
    expect(screen.queryByRole("region", { name: "Properties" })).toBeNull();
    expect(screen.getByRole("main", { name: "Viewport" })).toBeTruthy();
    expect(screen.getByRole("contentinfo")).toBeTruthy();
    expect(screen.getByText(/^No model yet\./)).toBeTruthy();
    // an empty model welcomes with the first steps and the samples
    const welcome = screen.getByRole("region", {
      name: "Welcome to FElupe Studio",
    });
    // the samples of the list of the app, once it is loaded
    await waitFor(() =>
      expect(
        within(welcome)
          .getAllByRole("button")
          .map((b) => b.getAttribute("aria-label") ?? b.textContent),
      ).toEqual([
        "Import mesh",
        "Open project",
        // the whole card of a sample opens it
        ...SAMPLES.map((s) => `Open ${s.title}`),
      ]),
    );
    expect(screen.getByText("untitled.felupe.json")).toBeTruthy();
  });

  it("undoes and redoes with the buttons and the keyboard", async () => {
    const store = new ModelStore();
    render(<App store={store} />);
    const undo = screen.getByRole("button", {
      name: "Undo",
    }) as HTMLButtonElement;
    const redo = screen.getByRole("button", {
      name: "Redo",
    }) as HTMLButtonElement;
    expect(undo.disabled && redo.disabled).toBe(true);

    act(() => store.apply({ type: "add", command: material }));
    expect(undo.disabled).toBe(false);
    expect(screen.getByLabelText("modified")).toBeTruthy();

    fireEvent.click(undo);
    expect(store.commands).toHaveLength(0);
    expect(redo.disabled).toBe(false);

    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    expect(store.commands).toHaveLength(1);
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(store.commands).toHaveLength(0);
    fireEvent.keyDown(window, { key: "y", ctrlKey: true });
    expect(store.commands).toHaveLength(1);
  });

  it("switches workspaces and ribbon tabs", () => {
    render(<App store={new ModelStore()} />);
    const tab = (name: string) => screen.getByRole("tab", { name });
    expect(tab("Mesh").getAttribute("aria-selected")).toBe("true");

    fireEvent.click(tab("Sections"));
    expect(tab("Sections").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tab("Sections"), { key: "ArrowRight" });
    expect(tab("Loads & BCs").getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tab("Loads & BCs"), { key: "ArrowLeft" });
    expect(tab("Sections").getAttribute("aria-selected")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Results" }));
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Results",
    ]);
    expect(tab("Results").getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    expect(tab("Mesh").getAttribute("aria-selected")).toBe("true");
  });

  it("opens a project file and shows the groups of the browser", async () => {
    const store = new ModelStore();
    render(<App store={store} />);
    const file = new File([projectText], "bar.felupe.json", {
      type: "application/json",
    });
    fireEvent.change(screen.getByTestId("open-file"), {
      target: { files: [file] },
    });

    await waitFor(() => expect(store.commands).toHaveLength(13));
    expect(screen.getByText("bar.felupe.json")).toBeTruthy();
    expect(screen.queryByLabelText("modified")).toBeNull();
    const browser = screen.getByRole("navigation", { name: "Model browser" });
    expect(browser.textContent).toContain("Sections2");
    expect(screen.getByRole("status").textContent).toContain("13 commands");
  });

  it("asks for the parameters of an opened project before its meshes (#183)", async () => {
    const store = new ModelStore();
    const make = vi.fn(async (file: string) => ({
      info: { file, error: "no mesh in the test" },
    }));
    const files = new MeshFiles(undefined, { write: async () => {}, make });
    render(<App store={store} files={files} />);
    const project = JSON.stringify({
      schema_version: 5,
      commands: [
        {
          command: "parameter.add",
          name: "radius",
          value: 50,
          min: 10,
          max: 100,
        },
        { command: "mesh.script", name: "disc", file: "disc.py" },
      ],
    });
    fireEvent.change(screen.getByTestId("open-file"), {
      target: {
        files: [
          new File([project], "disc.felupe.json"),
          new File(["mesh = None\n"], "disc.py"),
        ],
      },
    });
    const dialog = await screen.findByRole("dialog", {
      name: "Parameters of disc.felupe.json",
    });
    // the meshes wait for the values
    await act(async () => {});
    expect(make).not.toHaveBeenCalled();
    fireEvent.input(within(dialog).getByRole("spinbutton"), {
      target: { value: "60" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Open" }));
    await waitFor(() =>
      expect(make).toHaveBeenCalledWith("disc.py", { radius: 60 }, undefined),
    );
    expect(make).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();

    // later from the menu of a parameter
    const tree = screen.getByRole("tree", { name: "Model" });
    fireEvent.click(
      within(tree).getByRole("button", { name: "Actions of radius" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "All parameters…" }));
    expect(
      screen.getByRole("dialog", { name: "Parameters" }).textContent,
    ).toContain("10 to 100");
  });

  it("shows why a project file could not be opened", async () => {
    render(<App store={new ModelStore()} />);
    const file = new File(['{"schema_version": 7}'], "new.felupe.json");
    fireEvent.change(screen.getByTestId("open-file"), {
      target: { files: [file] },
    });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Please update FElupe Studio");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("saves the project file", async () => {
    const store = new ModelStore(fixture as CommandList);
    const download = vi.fn();
    render(<App store={store} download={download} />);
    act(() => store.apply({ type: "remove", name: "job_1" }));
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, text] = download.mock.calls[0];
    expect(name).toBe("untitled.felupe.json");
    expect(text).not.toContain("job_1");
    expect(screen.queryByLabelText("modified")).toBeNull();
  });

  it("renames the project without saving it (#205)", async () => {
    const store = new ModelStore(fixture as CommandList);
    const download = vi.fn();
    render(<App store={store} download={download} />);
    const banner = screen.getByRole("banner");
    const rename = () =>
      fireEvent.click(
        within(banner).getByRole("button", { name: /\.felupe\.json/ }),
      );
    const field = () =>
      within(banner).getByLabelText("Project name") as HTMLInputElement;
    // Escape keeps the name
    rename();
    expect(field().value).toBe("untitled");
    expect(banner.textContent).toContain(".felupe.json");
    fireEvent.input(field(), { target: { value: "spring" } });
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(banner.textContent).toContain("untitled.felupe.json");
    expect(screen.queryByLabelText("modified")).toBeNull();
    // an invalid name is not taken, Enter does nothing
    rename();
    fireEvent.input(field(), { target: { value: " .hidden" } });
    expect(within(banner).getByRole("alert").textContent).toBe(
      "A name cannot start with a dot.",
    );
    fireEvent.submit(field());
    expect(field()).toBeTruthy();
    fireEvent.blur(field());
    expect(banner.textContent).toContain("untitled.felupe.json");
    // Enter renames: not saved until saved under the new name
    rename();
    fireEvent.input(field(), { target: { value: " spring " } });
    fireEvent.submit(field());
    expect(banner.textContent).toContain("spring.felupe.json");
    expect(screen.getByLabelText("modified")).toBeTruthy();
    expect(download).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0][0]).toBe("spring.felupe.json");
    expect(screen.queryByLabelText("modified")).toBeNull();
    // the file menu renames too; back to the saved name is saved again
    fireEvent.click(screen.getByRole("button", { name: "File" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Rename project/ }));
    await waitFor(() => expect(field()).toBeTruthy());
    fireEvent.input(field(), { target: { value: "bar" } });
    fireEvent.blur(field());
    expect(screen.getByLabelText("modified")).toBeTruthy();
    rename();
    fireEvent.input(field(), { target: { value: "spring" } });
    fireEvent.submit(field());
    expect(screen.queryByLabelText("modified")).toBeNull();
  });

  it("shows the state of the Python runtime", async () => {
    let resolve!: (ready: Ready) => void;
    render(
      <App
        store={new ModelStore()}
        client={client(new Promise((r) => (resolve = r)))}
      />,
    );
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Loading Python and FElupe");
    expect(
      screen
        .getByRole("button", { name: /^Solve$/ })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    await act(async () => resolve(readyValue));
    expect(status.textContent).toContain("FElupe 12.0.0 ready");

    cleanup();
    render(
      <App
        store={new ModelStore()}
        client={client(Promise.reject(new Error("offline")))}
      />,
    );
    // in short in the status, the whole message behind Details
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain(
        "Python could not be loaded",
      ),
    );
    const bar = screen.getByRole("status");
    expect(bar.textContent).not.toContain("offline");
    const error = bar.querySelector(".status-runtime.error")!;
    expect(error.getAttribute("title")).toBe(
      "Python could not be loaded: offline",
    );
    fireEvent.click(within(bar).getByRole("button", { name: "Details" }));
    const about = screen.getByRole("dialog");
    expect(within(about).getByRole("alert").textContent).toContain(
      "Python could not be loaded: offline",
    );
    expect(within(about).getByRole("alert").textContent).toContain(
      "felupe-studio serve",
    );
  });

  it("counts validation issues", () => {
    const store = new ModelStore(fixture as CommandList);
    render(<App store={store} />);
    expect(screen.getByRole("status").textContent).toContain("0 issues");
    act(() => store.apply({ type: "remove", name: "umat_hard" }));
    expect(screen.getByRole("status").textContent).toContain("1 issue");
  });
});

describe("narrow windows (#131)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    BROWSER.reset();
  });

  it("show the browser as a drawer, which closes after a selection", () => {
    // a window that matches the media query of the drawers
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === NARROW,
      addEventListener() {},
      removeEventListener() {},
    }));
    render(<App store={new ModelStore(fixture as CommandList)} />);
    const toggle = screen.getByRole("button", { name: "Browser" });
    const body = document.querySelector(".body")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(body.classList.contains("browser-open")).toBe(false);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(body.classList.contains("browser-open")).toBe(true);
    // Esc closes the drawer before it clears a selection
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(body.classList.contains("browser-open")).toBe(false);

    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("treeitem", { name: "umat_soft" }));
    expect(body.classList.contains("browser-open")).toBe(false);
    expect(screen.getByRole("region", { name: "Properties" })).toBeTruthy();

    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Close the browser" }));
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("hide the browser of a wide window with the logo or Ctrl+B (#579)", () => {
    render(<App store={new ModelStore(fixture as CommandList)} />);
    const logo = screen.getByRole("button", { name: "Browser" });
    const body = document.querySelector(".body")!;
    expect(logo.getAttribute("aria-expanded")).toBe("true");
    expect(logo.getAttribute("title")).toBe("Hide model browser (Ctrl+B)");
    expect(screen.getByRole("tree")).toBeTruthy();

    fireEvent.click(logo);
    expect(logo.getAttribute("aria-expanded")).toBe("false");
    expect(logo.getAttribute("title")).toBe("Show model browser (Ctrl+B)");
    expect(body.classList.contains("browser-hidden")).toBe(true);
    expect(localStorage.getItem(storageKey("browser"))).toBe("off");
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(logo.getAttribute("aria-expanded")).toBe("true");
    expect(body.classList.contains("browser-hidden")).toBe(false);
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(body.classList.contains("browser-hidden")).toBe(true);

    // kept after a reload
    cleanup();
    BROWSER.reset();
    render(<App store={new ModelStore(fixture as CommandList)} />);
    expect(
      screen
        .getByRole("button", { name: "Browser" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
    expect(
      document.querySelector(".body")!.classList.contains("browser-hidden"),
    ).toBe(true);
  });

  it("open the drawer of a narrow window whatever the setting is (#579)", () => {
    BROWSER.set(false);
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === NARROW,
      addEventListener() {},
      removeEventListener() {},
    }));
    render(<App store={new ModelStore(fixture as CommandList)} />);
    const logo = screen.getByRole("button", { name: "Browser" });
    const body = document.querySelector(".body")!;
    expect(logo.getAttribute("aria-expanded")).toBe("false");
    expect(body.classList.contains("browser-hidden")).toBe(false);
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(logo.getAttribute("aria-expanded")).toBe("true");
    expect(body.classList.contains("browser-open")).toBe(true);
    // the setting of a wide window stays
    expect(localStorage.getItem(storageKey("browser"))).toBe("off");
  });

  it("keep the browser in wide windows", () => {
    render(<App store={new ModelStore(fixture as CommandList)} />);
    expect(
      screen.queryByRole("button", { name: "Close the browser" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("treeitem", { name: "umat_soft" }));
    expect(
      document.querySelector(".body")!.classList.contains("browser-open"),
    ).toBe(false);
  });
});

describe("compact windows (#378)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    commandLine.reset();
  });

  /** A phone: a narrow window of the compact layout. */
  const phone = () =>
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === NARROW || query === COMPACT,
      addEventListener() {},
      removeEventListener() {},
    }));

  it("has one menu in the header, with Help and the theme (#533)", () => {
    phone();
    render(<App store={new ModelStore()} />);
    expect(screen.queryByRole("button", { name: "Help" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Theme" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "File" }));
    const menu = screen.getByRole("menu", { name: "File" });
    // the sections of File, then Help and the theme, with their headings
    expect(
      within(menu)
        .getAllByRole("group")
        .map((group) => group.getAttribute("aria-label")),
    ).toEqual([null, null, "Export", "Help", null, "Theme"]);
    within(menu).getByRole("menuitem", { name: /^Keyboard shortcuts/ });
    within(menu).getByRole("menuitem", { name: /^About/ });
    const themes = within(menu).getAllByRole("menuitemradio");
    expect(
      themes.map((item) => item.querySelector(".menu-label")?.textContent),
    ).toEqual(["Dark", "Light", "System"]);
    expect(themes[0].getAttribute("aria-checked")).toBe("true");
    fireEvent.click(themes[1]);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(screen.queryByRole("menu", { name: "File" })).toBeNull();
    delete document.documentElement.dataset.theme;
  });

  it("open the commands of a tab on a tap, and close them after a command", () => {
    phone();
    render(<App store={new ModelStore(fixture as CommandList)} />);
    expect(document.querySelector(".shell")!.classList).toContain("compact");
    const panel = document.getElementById("ribbon-panel")!;
    const tab = (name: string) => screen.getByRole("tab", { name });
    // closed, so that the view has the height
    expect(panel.hidden).toBe(true);
    expect(tab("Mesh").getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(tab("Materials"));
    expect(panel.hidden).toBe(false);
    expect(tab("Materials").getAttribute("aria-selected")).toBe("true");
    expect(tab("Materials").getAttribute("aria-expanded")).toBe("true");
    expect(tab("Mesh").getAttribute("aria-expanded")).toBe("false");
    // a second tap closes them
    fireEvent.click(tab("Materials"));
    expect(panel.hidden).toBe(true);
    expect(tab("Materials").getAttribute("aria-expanded")).toBe("false");

    // another tab opens its commands, a command closes them
    fireEvent.click(tab("Materials"));
    fireEvent.click(tab("Sections"));
    expect(panel.hidden).toBe(false);
    fireEvent.click(
      within(panel).getByRole("button", { name: "Displacement (u)" }),
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(panel.hidden).toBe(true);
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Cancel",
      }),
    );

    // a command of a menu of the ribbon, e.g. Hyperelasticity
    fireEvent.click(tab("Materials"));
    fireEvent.click(
      within(panel).getByRole("button", { name: "Hyperelasticity" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Neo-Hooke" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(panel.hidden).toBe(true);

    // the Script tab has no commands, and so no panel
    fireEvent.click(tab("Script"));
    expect(tab("Script").hasAttribute("aria-expanded")).toBe(false);
    expect(panel.hidden).toBe(true);
  });

  it("show the workspaces as icons with their names", () => {
    phone();
    render(<App store={new ModelStore(fixture as CommandList)} />);
    const workspaces = screen.getByRole("group", { name: "Workspace" });
    const results = within(workspaces).getByRole("button", { name: "Results" });
    expect(results.title).toBe("Results");
    expect(
      within(workspaces).getByRole("button", { name: "Model" }).title,
    ).toBe("Model");
    // the controls of the results stay open
    fireEvent.click(results);
    expect(document.getElementById("ribbon-panel")!.hidden).toBe(false);
  });

  it("have the command line behind a button and the status in one line", () => {
    phone();
    render(<App store={new ModelStore(fixture as CommandList)} />);
    const line = document.getElementById("command-line")!;
    const toggle = screen.getByRole("button", { name: "Command line" });
    expect(line.hidden).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    // without the number of commands, which the history bar shows
    const status = screen.getByRole("status").textContent;
    expect(status).toContain("0 issues");
    expect(status).not.toContain("commands");

    fireEvent.click(toggle);
    expect(line.hidden).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(
      screen.getByRole("combobox", { name: "Command" }),
    );
    fireEvent.click(toggle);
    expect(line.hidden).toBe(true);
  });

  it("have the commands in a sheet over the view (#527)", () => {
    phone();
    render(<App store={new ModelStore(fixture as CommandList)} />);
    const history = screen.getByRole("region", { name: "History" });
    // one bar: Undo, Redo, the command line, the commands and the status
    expect(within(history).queryByRole("list")).toBeNull();
    expect(within(history).getByRole("status")).toBeTruthy();
    const commands = within(history).getByRole("button", { name: "Commands" });
    expect(commands.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(commands);
    expect(commands.getAttribute("aria-expanded")).toBe("true");
    const sheet = document.getElementById("history-sheet")!;
    expect(
      within(sheet)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toContain("umat_soft");
    // a chip selects its object and closes the sheet
    fireEvent.click(within(sheet).getByRole("button", { name: "umat_soft" }));
    expect(document.getElementById("history-sheet")).toBeNull();
    expect(screen.getByRole("region", { name: "Properties" })).toBeTruthy();
    // Esc closes it too
    fireEvent.click(commands);
    fireEvent.keyDown(document.getElementById("history-sheet")!, {
      key: "Escape",
    });
    expect(document.getElementById("history-sheet")).toBeNull();
  });

  it("are not the layout of wide windows", () => {
    render(<App store={new ModelStore(fixture as CommandList)} />);
    expect(document.querySelector(".shell")!.classList).not.toContain(
      "compact",
    );
    expect(document.getElementById("ribbon-panel")!.hidden).toBe(false);
    // one bar below the view: the command line is closed by default, the
    // status at the end of the history bar
    const history = screen.getByRole("region", { name: "History" });
    expect(within(history).getByRole("status")).toBeTruthy();
    expect(within(history).getByRole("list")).toBeTruthy();
    expect(document.getElementById("command-line")!.hidden).toBe(true);
    const toggle = screen.getByRole("button", { name: "Command line" });
    expect(toggle.title).toBe("Type a command (Ctrl+K)");
    // Ctrl+K opens it with the focus in it, also from a field; the browser keeps it
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    expect(document.getElementById("command-line")!.hidden).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(localStorage.getItem(storageKey("command-line"))).toBe("on");
    fireEvent.click(toggle);
    expect(document.getElementById("command-line")!.hidden).toBe(true);
    expect(localStorage.getItem(storageKey("command-line"))).toBe("off");
    expect(
      screen.getByRole("tab", { name: "Mesh" }).hasAttribute("aria-expanded"),
    ).toBe(false);
    expect(
      within(screen.getByRole("group", { name: "Workspace" }))
        .getByRole("button", { name: "Model" })
        .hasAttribute("title"),
    ).toBe(false);
    expect(screen.getByRole("status").textContent).toContain("commands");
  });
});

describe("the theme (#375)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  /** Choose an item of the menu of the theme. */
  const choose = (name: string) => {
    fireEvent.click(screen.getByRole("button", { name: "Theme" }));
    fireEvent.click(
      within(screen.getByRole("menu", { name: "Theme" })).getByRole(
        "menuitemradio",
        { name: new RegExp(`^${name}`) },
      ),
    );
  };

  it("is dark, or the chosen one, which the browser keeps", () => {
    render(<App store={new ModelStore()} />);
    const root = document.documentElement;
    const button = screen.getByRole("button", { name: "Theme" });
    expect(root.dataset.theme).toBe("dark");
    expect(button.title).toBe("Theme: Dark");

    fireEvent.click(button);
    const menu = screen.getByRole("menu", { name: "Theme" });
    const items = within(menu).getAllByRole("menuitemradio");
    expect(items.map((item) => item.getAttribute("aria-checked"))).toEqual([
      "true",
      "false",
      "false",
    ]);
    expect(
      items.map((item) => item.querySelector(".menu-label")?.textContent),
    ).toEqual(["Dark", "Light", "System"]);
    fireEvent.click(items[1]);
    expect(root.dataset.theme).toBe("light");
    expect(localStorage.getItem("felupe-studio.theme")).toBe("light");
    expect(button.title).toBe("Theme: Light");
    // the menu has closed and gives the focus back
    expect(screen.queryByRole("menu", { name: "Theme" })).toBeNull();
    expect(document.activeElement).toBe(button);

    choose("Dark");
    expect(root.dataset.theme).toBe("dark");
    expect(localStorage.getItem("felupe-studio.theme")).toBe("dark");
  });

  it("follows the system with System", () => {
    let dark = true;
    const listeners = new Set<() => void>();
    vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() {
        return query === "(prefers-color-scheme: dark)" && dark;
      },
      addEventListener: (_: string, listener: () => void) =>
        listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) =>
        listeners.delete(listener),
    }));
    render(<App store={new ModelStore()} />);
    choose("System");
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("dark");
    dark = false;
    act(() => listeners.forEach((listener) => listener()));
    expect(root.dataset.theme).toBe("light");
    expect(localStorage.getItem("felupe-studio.theme")).toBe("system");
  });

  it("starts with the stored choice and follows other tabs of the app", () => {
    localStorage.setItem("felupe-studio.theme", "light");
    render(<App store={new ModelStore()} />);
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("light");
    // another tab chose Dark
    localStorage.setItem("felupe-studio.theme", "dark");
    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: "felupe-studio.theme" }),
      );
    });
    expect(root.dataset.theme).toBe("dark");
    expect(screen.getByRole("button", { name: "Theme" }).title).toBe(
      "Theme: Dark",
    );
  });
});

describe("script view (#130)", () => {
  it("shows the script with the lines of the selected object", async () => {
    const scriptView = vi.fn<(document: string) => Promise<ScriptViewData>>(
      async () => ({
        script: "import felupe as fem\n\numat_soft = fem.NeoHooke(mu=1)\n",
        lines: { umat_soft: [[3, 3]] as [number, number][] },
      }),
    );
    const download = vi.fn();
    const store = new ModelStore(fixture as CommandList);
    render(
      <App
        store={store}
        client={client(Promise.resolve(readyValue), {
          scriptView,
          script: async () => "import felupe as fem\n",
        })}
        download={download}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText(/FElupe 12.0.0 ready/)).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("tab", { name: "Script" }));
    const view = screen.getByRole("main", { name: "Script" });
    // the script replaces the viewport
    expect(
      document.querySelector<HTMLElement>('main[aria-label="Viewport"]')!
        .hidden,
    ).toBe(true);
    const code = await within(view).findByRole("region", {
      name: "FElupe script",
    });
    const lines = code.querySelectorAll(".script-line");
    expect([...lines].map((l) => l.textContent)).toEqual([
      "1import felupe as fem",
      "2",
      "3umat_soft = fem.NeoHooke(mu=1)",
    ]);
    expect(lines[0].querySelector(".py-keyword")?.textContent).toBe("import");
    expect(JSON.parse(scriptView.mock.lastCall![0]).commands).toEqual(
      store.commands,
    );

    // a click on a line selects its object, which is highlighted
    fireEvent.click(lines[2]);
    expect(screen.getByRole("region", { name: "Properties" })).toBeTruthy();
    expect(lines[2].classList.contains("selected")).toBe(true);
    expect(lines[0].classList.contains("selected")).toBe(false);

    fireEvent.click(within(view).getByRole("button", { name: "Download" }));
    await waitFor(() =>
      expect(download).toHaveBeenCalledWith(
        "untitled.py",
        "import felupe as fem\n",
      ),
    );

    // a model with issues shows the issues instead of the script
    act(() => store.apply({ type: "remove", name: "umat_soft" }));
    expect(
      within(view).getByText("Resolve the model issues first:"),
    ).toBeTruthy();
    expect(
      within(view).queryByRole("region", { name: "FElupe script" }),
    ).toBeNull();
  });
});

describe("script editor (#756)", () => {
  it("edits the script of a mesh and runs it after saving", async () => {
    const mesh = (item: string) => ({
      command: "mesh.script",
      name: item,
      file: "disc.py",
      item,
    });
    const store = new ModelStore({
      schema_version: 5,
      commands: [mesh("soft"), mesh("metal")],
    } as CommandList);
    const make = vi.fn(async (file: string) => ({
      info: { file, error: "ValueError: no mesh", traceback: "line 1" },
    }));
    const files = new MeshFiles(undefined, { write: async () => {}, make });
    const saved = () => new TextDecoder().decode(files.dataOf("disc.py"));
    await files.add("disc.py", new TextEncoder().encode("mesh = 1\n"));
    render(<App store={store} files={files} />);
    await waitFor(() => expect(make).toHaveBeenCalledTimes(2));

    const tree = screen.getByRole("navigation", { name: "Model browser" });
    fireEvent.click(within(tree).getByText("soft"));
    const properties = screen.getByRole("region", { name: "Properties" });
    fireEvent.click(within(properties).getByRole("button", { name: "Edit" }));
    const view = screen.getByRole("main", { name: "Script" });
    const editor = within(view).getByRole<HTMLTextAreaElement>("textbox", {
      name: "disc.py",
    });
    expect(editor.value).toBe("mesh = 1\n");
    expect(view.querySelector(".py-number")?.textContent).toBe("1");
    // the error of both meshes once
    expect(within(view).getAllByText("ValueError: no mesh")).toHaveLength(1);

    // typing keeps the saved script, also in another view
    fireEvent.input(editor, { target: { value: "if x:" } });
    editor.setSelectionRange(5, 5);
    fireEvent.keyDown(editor, { key: "Enter" });
    expect(editor.value).toBe("if x:\n    ");
    expect(within(view).getByRole("status").textContent).toBe(
      "2 lines · not saved",
    );
    expect(saved()).toBe("mesh = 1\n");
    expect(
      within(properties).getByText(/changes of 'disc.py' .* are not saved/),
    ).toBeTruthy();
    fireEvent.click(
      within(view).getByRole("button", { name: "Model (read-only)" }),
    );
    fireEvent.click(within(view).getByRole("button", { name: /disc.py/ }));
    const again = within(view).getByRole<HTMLTextAreaElement>("textbox");
    expect(again.value).toBe("if x:\n    ");

    // Ctrl+S saves the script, not the project
    fireEvent.keyDown(again, { key: "s", ctrlKey: true });
    expect(saved()).toBe("if x:\n    ");
    await waitFor(() => expect(make).toHaveBeenCalledTimes(4));
    expect(screen.getByLabelText("modified")).toBeTruthy();
    expect(
      within(view).getByRole<HTMLButtonElement>("button", {
        name: "Save",
      }).disabled,
    ).toBe(true);

    // Tab indents, but leaves the editor after Escape
    expect(fireEvent.keyDown(again, { key: "Tab" })).toBe(false);
    fireEvent.click(within(view).getByRole("button", { name: "Discard" }));
    expect(again.value).toBe("if x:\n    ");
    fireEvent.keyDown(again, { key: "Escape" });
    expect(fireEvent.keyDown(again, { key: "Tab" })).toBe(true);
  });

  it("creates a user-defined material with its script (#761)", async () => {
    const store = new ModelStore();
    const inspect = vi.fn(async (file: string) => ({
      file,
      type: "NeoHooke",
    }));
    const files = new MeshFiles(undefined, { write: async () => {}, inspect });
    render(<App store={store} files={files} />);
    fireEvent.click(screen.getByRole("tab", { name: "Materials" }));
    fireEvent.click(screen.getByRole("button", { name: "User-defined" }));
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Constitutive model (Python)" }),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Create",
      }),
    );

    // the template is a file of the project, which runs at once
    const view = screen.getByRole("main", { name: "Script" });
    const editor = await within(view).findByRole<HTMLTextAreaElement>(
      "textbox",
      { name: "material_1.py" },
    );
    expect(editor.value).toContain("umat = fem.NeoHooke(mu=mu, bulk=bulk)");
    await screen.findByText("umat: NeoHooke · no state variables");
    await within(view).findByText(
      "material_1 · umat: NeoHooke · no state variables",
    );
    expect(screen.getByText(/^A Python script of the project\./)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("untitled.felupe.zip")).toBeTruthy();
  });
});

describe("keyboard shortcuts (#129)", () => {
  const key = (init: KeyboardEventInit, target: Element = document.body) =>
    fireEvent.keyDown(target, init);

  it("saves, opens the overview and works on the selected object", async () => {
    const download = vi.fn();
    const store = new ModelStore(fixture as CommandList);
    render(<App store={store} download={download} />);
    key({ key: "s", ctrlKey: true });
    await waitFor(() =>
      expect(download).toHaveBeenCalledWith(
        "untitled.felupe.json",
        expect.any(String),
      ),
    );
    key({ key: "?", shiftKey: true });
    expect(
      screen.getByRole("dialog", { name: "Keyboard shortcuts" }).textContent,
    ).toContain("Ctrl+SSave project");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    // a used object is not deleted; the reason is shown
    const tree = screen.getByRole("tree");
    fireEvent.click(within(tree).getByRole("treeitem", { name: "umat_soft" }));
    expect(screen.getByRole("region", { name: "Properties" })).toBeTruthy();
    key(
      { key: "Delete" },
      within(tree).getByRole("treeitem", { name: "umat_soft" }),
    );
    expect(store.commands.some((c) => c.name === "umat_soft")).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain(
      "umat_soft cannot be deleted.",
    );

    // F2 focuses the name in the properties, Esc clears the selection
    key({ key: "F2" });
    await waitFor(() => expect(document.activeElement?.id).toBe("field-name"));
    // while typing, letters and Delete are typed, but Ctrl+S saves
    key({ key: "Delete" }, document.activeElement!);
    expect(store.commands.some((c) => c.name === "umat_soft")).toBe(true);
    key({ key: "s", ctrlKey: true }, document.activeElement!);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
    (document.activeElement as HTMLElement).blur();
    key({ key: "Escape" });
    expect(screen.queryByRole("region", { name: "Properties" })).toBeNull();

    // an object that nothing uses is deleted, with undo
    const job = store.commands.find((c) => c.command === "job.add")!.name;
    fireEvent.click(within(tree).getByRole("treeitem", { name: job }));
    key({ key: "Delete" });
    expect(store.commands.some((c) => c.name === job)).toBe(false);
    key({ key: "z", ctrlKey: true });
    expect(store.commands.some((c) => c.name === job)).toBe(true);
  });
});

describe("menus of the header", () => {
  it("has File and Help menus, operated with the keyboard", async () => {
    render(<App store={new ModelStore()} fetchSample={serve} />);
    // the samples of the app, once their list is loaded
    await screen.findAllByRole("listitem");
    const file = screen.getByRole("button", { name: "File" });
    expect(file.getAttribute("aria-haspopup")).toBe("menu");
    fireEvent.keyDown(file, { key: "ArrowDown" });
    const menu = screen.getByRole("menu", { name: "File" });
    const items = within(menu).getAllByRole("menuitem");
    const label = (item: HTMLElement) =>
      item.querySelector(".menu-label")?.textContent;
    expect(items.map(label)).toEqual([
      "New project",
      "Open project…",
      "Samples…",
      "Save project",
      "Save project as…",
      "Rename project…",
      "Python script",
      "Results of the job (XDMF)…",
      "Results of the substep (VTU)…",
      "Report (HTML)",
      "Picture of the view",
    ]);
    expect(within(menu).getByRole("group", { name: "Export" })).toBeTruthy();
    // the shortcuts of the items
    expect(items[3].textContent).toBe("Save projectCtrl+S");
    expect(items[3].getAttribute("aria-keyshortcuts")).toBe("Control+S Meta+S");
    expect(items[4].textContent).toBe("Save project as…Ctrl+Shift+S");
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: "ArrowUp" });
    expect(document.activeElement).toBe(items.at(-1));
    fireEvent.keyDown(items.at(-1)!, { key: "Home" });
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    // a blocked item says why in its tooltip
    expect(items[6].getAttribute("aria-disabled")).toBe("true");
    expect(items[5].title).toBeTruthy();
    fireEvent.keyDown(items[1], { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(file);

    fireEvent.keyDown(screen.getByRole("button", { name: "Help" }), {
      key: "ArrowUp",
    });
    const help = screen.getByRole("menu", { name: "Help" });
    const links = within(help).getAllByRole("menuitem");
    expect(document.activeElement).toBe(links.at(-1));
    expect(links.map(label)).toEqual([
      "User guide",
      "Command reference",
      "Keyboard shortcuts",
      "Report an issue",
      "About FElupe Studio",
    ]);
    expect((links[0] as HTMLAnchorElement).href).toMatch(/docs\/guide\.md$/);
    expect((links[1] as HTMLAnchorElement).href).toMatch(
      /docs\/reference\.md$/,
    );
    expect((links[3] as HTMLAnchorElement).target).toBe("_blank");
  });

  it("shows the versions and the keyboard shortcuts", async () => {
    render(
      <App
        store={new ModelStore()}
        client={client(Promise.resolve(readyValue))}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText(/FElupe 12.0.0 ready/)).toBeTruthy(),
    );
    const help = (name: string) => {
      fireEvent.click(screen.getByRole("button", { name: "Help" }));
      fireEvent.click(screen.getByRole("menuitem", { name }));
    };
    help("About FElupe Studio");
    const about = screen.getByRole("dialog", { name: "FElupe Studio" });
    const versions = within(about).getByLabelText("Versions").textContent;
    expect(versions).toContain("FElupe12.0.0");
    expect(versions).toContain("Python3.14.2");
    expect(versions).toContain("Pyodide314.0.7");
    expect(versions).toMatch(/meshio\d/);
    expect(
      within(about).getByRole("link", { name: "Pyodide benchmark" }),
    ).toBeTruthy();
    expect(
      within(about).getByRole("link", { name: "GPL-3.0-or-later" }),
    ).toBeTruthy();
    fireEvent.keyDown(about, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    help("Keyboard shortcuts");
    const shortcuts = screen.getByRole("dialog", {
      name: "Keyboard shortcuts",
    });
    const general = within(shortcuts).getByRole("region", { name: "General" });
    expect(general.textContent).toContain("Ctrl+ZUndo");
    expect(general.textContent).toContain("Ctrl+Shift+Z or Ctrl+YRedo");
  });

  it("has no Tools tab: the benchmark is in Help ▸ About", () => {
    render(<App store={new ModelStore()} />);
    expect(screen.queryByRole("tab", { name: "Tools" })).toBeNull();
  });
});

describe("updates", () => {
  it("offers to reload when a newer version is deployed", () => {
    let report: (build: string) => void = () => {};
    const stop = vi.fn();
    const updates = vi.fn((onUpdate: (build: string) => void) => {
      report = onUpdate;
      return stop;
    });
    const reload = vi.fn();
    render(<App store={new ModelStore()} updates={updates} reload={reload} />);
    expect(screen.queryByRole("status", { name: "Update" })).toBeNull();
    act(() => report("new"));
    const banner = screen.getByRole("status", { name: "Update" });
    expect(banner.textContent).toContain("A new version of FElupe Studio");
    expect(banner.textContent).toContain("Reload the page to update.");
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(reload).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss the update" }));
    expect(screen.queryByRole("status", { name: "Update" })).toBeNull();
  });

  it("asks to save a project first", () => {
    let report: (build: string) => void = () => {};
    render(
      <App
        store={new ModelStore(fixture as CommandList)}
        updates={(onUpdate) => {
          report = onUpdate;
          return () => {};
        }}
      />,
    );
    act(() => report("new"));
    expect(
      screen.getByRole("status", { name: "Update" }).textContent,
    ).toContain("Save your project first");
  });
});

describe("solve", () => {
  const files = async () => {
    const files = new MeshFiles(async (name) => ({
      info: {
        file: name,
        points: 8,
        solids: [
          {
            cell_type: "hexahedron",
            cells: 1,
            bounds: [
              [0, 0, 0],
              [1, 1, 1],
            ] as [number[], number[]],
            tags: [
              {
                name: "material",
                values: [
                  { value: 1, cells: 1 },
                  { value: 2, cells: 1 },
                ],
              },
            ],
          },
        ],
      },
    }));
    await files.add("specimen.vtu", new Uint8Array([1]));
    return files;
  };

  function runner() {
    let emit: (event: JobEvent) => void = () => {};
    let settle!: {
      resolve: (results: Record<string, JobResult>) => void;
      reject: (error: Error) => void;
    };
    // with the settings of the live scenes, checked by the calls
    const run = vi.fn<
      (
        document: string,
        onEvent: (event: JobEvent) => void,
        live?: LiveSettings,
        jobs?: string[],
      ) => Promise<Record<string, JobResult>>
    >((_document: string, onEvent: (event: JobEvent) => void) => {
      emit = onEvent;
      return new Promise<Record<string, JobResult>>((resolve, reject) => {
        settle = { resolve, reject };
      });
    });
    const restart = vi.fn(() => {
      const error = new Error("Cancelled.");
      error.name = "CancelledError";
      settle.reject(error);
    });
    return {
      run,
      restart,
      emit: (event: JobEvent) => act(() => emit(event)),
      settle: () => settle,
    };
  }

  const solveButton = () => screen.getByRole("button", { name: /^Solve$/ });

  it("exports a mesh from the browser (#230)", async () => {
    const exportMesh = vi.fn(async () => new Uint8Array([1, 2, 3]));
    const download = vi.fn();
    let resolve!: (ready: Ready) => void;
    const ready = new Promise<Ready>((r) => (resolve = r));
    render(
      <App
        store={new ModelStore(fixture as CommandList)}
        files={await files()}
        client={client(ready, { exportMesh })}
        download={download}
      />,
    );
    const tree = screen.getByRole("tree", { name: "Model" });
    const openMenu = () =>
      fireEvent.click(
        within(tree).getByRole("button", { name: "Actions of specimen" }),
      );
    // not before Python is ready
    openMenu();
    const item = () => screen.getByRole("menuitem", { name: /Export mesh…/ });
    expect(item().getAttribute("aria-disabled")).toBe("true");
    expect(item().getAttribute("title")).toBe("Python is still loading.");
    fireEvent.keyDown(item(), { key: "Escape" });
    await act(async () => resolve(readyValue));

    openMenu();
    fireEvent.click(item());
    const dialog = screen.getByRole("dialog", { name: "Export mesh specimen" });
    expect(dialog.textContent).toContain("From specimen.vtu");
    const name = within(dialog).getByRole("textbox", { name: "Name" });
    expect((name as HTMLInputElement).value).toBe("untitled-specimen");
    fireEvent.click(within(dialog).getByRole("radio", { name: /Gmsh/ }));
    expect(dialog.textContent).toContain("Downloaded as untitled-specimen.msh");
    fireEvent.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(exportMesh).toHaveBeenCalledWith("specimen.vtu", "msh", {});
    expect(download.mock.calls[0][0]).toBe("untitled-specimen.msh");
    expect(screen.queryByRole("dialog")).toBeNull();

    // the dialog remembers the format of the last export
    openMenu();
    fireEvent.click(item());
    expect(
      (screen.getByRole("radio", { name: /Gmsh/ }) as HTMLInputElement).checked,
    ).toBe(true);
  });

  it("exports the mesh of a script with the parameters (#230)", async () => {
    const solid = {
      cell_type: "quad",
      cells: 4,
      bounds: [
        [0, 0, 0],
        [1, 1, 0],
      ] as [number[], number[]],
      tags: [],
    };
    const make = vi.fn(async (file: string, _p: unknown, item?: string) => ({
      info:
        item === "broken"
          ? { file, error: "NameError: name 'x' is not defined" }
          : { file, points: 9, solids: [solid] },
    }));
    const files = new MeshFiles(undefined, { write: async () => {}, make });
    await files.add("plate.py", new TextEncoder().encode("mesh = None\n"));
    const exportMesh = vi.fn(async () => new Uint8Array([1]));
    const download = vi.fn();
    const store = new ModelStore({
      schema_version: 5,
      commands: [
        { command: "parameter.add", name: "width", value: 2 },
        { command: "parameter.add", name: "cells", value: 3, integer: true },
        {
          command: "mesh.script",
          name: "plate",
          file: "plate.py",
          item: "rubber",
          parameters: ["width"],
        },
        {
          command: "mesh.script",
          name: "other",
          file: "plate.py",
          item: "broken",
        },
      ],
    } as CommandList);
    render(
      <App
        store={store}
        files={files}
        client={client(Promise.resolve(readyValue), { exportMesh })}
        download={download}
      />,
    );
    await waitFor(() => expect(make).toHaveBeenCalledTimes(2));
    const tree = screen.getByRole("tree", { name: "Model" });
    const item = (mesh: string) => {
      fireEvent.click(
        within(tree).getByRole("button", { name: `Actions of ${mesh}` }),
      );
      return screen.getByRole("menuitem", { name: /Export mesh…/ });
    };
    // a mesh whose script fails cannot be exported
    await waitFor(() =>
      expect(item("other").getAttribute("title")).toBe(
        "The mesh has an error: NameError: name 'x' is not defined",
      ),
    );
    fireEvent.keyDown(screen.getByRole("menuitem", { name: /Export mesh…/ }), {
      key: "Escape",
    });

    fireEvent.click(item("plate"));
    const dialog = screen.getByRole("dialog", { name: "Export mesh plate" });
    expect(dialog.textContent).toContain(
      "Created by plate.py with 1 parameter, item rubber",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(exportMesh).toHaveBeenCalledWith("plate.py", "vtu", {
      parameters: { width: 2 },
      item: "rubber",
    });
    expect(download.mock.calls[0][0]).toBe("untitled-plate.vtu");
  });

  it("exports a mesh made by a tool, not a line (ADR 0019)", async () => {
    const solid = {
      cell_type: "hexahedron",
      cells: 2,
      bounds: [
        [0, 0, 0],
        [2, 1, 1],
      ] as [number[], number[]],
      tags: [],
    };
    const generate = vi.fn(
      async (_commands: readonly unknown[], name: string) => ({
        info:
          name === "block"
            ? {
                file: name,
                solids: [solid],
                dimension: { points: 3, cells: 3, cell_type: "hexahedron" },
              }
            : {
                file: name,
                solids: [],
                dimension: { points: 1, cells: 1, cell_type: "line" },
              },
      }),
    );
    const files = new MeshFiles(undefined, { generate });
    const exportMesh = vi.fn(async () => new Uint8Array([1]));
    const download = vi.fn();
    const store = new ModelStore({
      schema_version: 5,
      commands: [
        { command: "parameter.add", name: "width", value: 2 },
        {
          command: "mesh.generate",
          name: "block",
          tool: "Cube",
          parameters: { a: [0, 0, 0], b: ["width", 1, 1], n: [3, 2, 2] },
        },
        {
          command: "mesh.generate",
          name: "edge",
          tool: "Line",
          parameters: { a: 0, b: 1, n: 3 },
        },
      ],
    } as CommandList);
    render(
      <App
        store={store}
        files={files}
        client={client(Promise.resolve(readyValue), { exportMesh })}
        download={download}
      />,
    );
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
    const tree = screen.getByRole("tree", { name: "Model" });
    const item = (mesh: string) => {
      fireEvent.click(
        within(tree).getByRole("button", { name: `Actions of ${mesh}` }),
      );
      return screen.getByRole("menuitem", { name: /Export mesh…/ });
    };
    // a construction mesh of lines has no solid cells
    await waitFor(() =>
      expect(item("edge").getAttribute("title")).toBe(
        "A mesh of line cells has no solid cells to export.",
      ),
    );
    fireEvent.keyDown(screen.getByRole("menuitem", { name: /Export mesh…/ }), {
      key: "Escape",
    });

    fireEvent.click(item("block"));
    const dialog = screen.getByRole("dialog", { name: "Export mesh block" });
    expect(dialog.textContent).toContain("Created by the tool Cube");
    fireEvent.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    // the commands of the tools with the values of their expressions
    expect(exportMesh).toHaveBeenCalledWith("block", "vtu", {
      commands: [
        {
          command: "mesh.generate",
          name: "block",
          tool: "Cube",
          parameters: { a: [0, 0, 0], b: [2, 1, 1], n: [3, 2, 2] },
        },
      ],
    });
  });

  it("runs the jobs with progress and shows the outcome", async () => {
    const store = new ModelStore(fixture as CommandList);
    const jobs = runner();
    render(
      <App
        store={store}
        files={await files()}
        client={client(Promise.resolve(readyValue), jobs)}
      />,
    );
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    expect(JSON.parse(jobs.run.mock.calls[0][0]).commands).toEqual(
      store.commands,
    );

    const panel = screen.getByRole("region", { name: "Job" });
    expect(panel.textContent).toContain("Preparing model");
    jobs.emit({ event: "start", jobs: ["job_1"], substeps: { job_1: [4] } });
    jobs.emit({
      event: "substep",
      job: "job_1",
      step: 0,
      steps: 1,
      substep: 2,
      substeps: 4,
    });
    jobs.emit({ event: "iteration", iteration: 3, fnorm: 1.5e-7, xnorm: 1 });
    expect(panel.textContent).toContain("Solving job_1");
    // the steps count from 1, the substeps from 0
    expect(panel.textContent).toContain("Step 1 of 1 · substep 2 of 4");
    expect(panel.textContent).toContain(
      "Newton iteration 3 of 8 · residuals 1.50e-7",
    );
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(
      "50",
    );
    // the next substep keeps the line of the Newton iteration
    const height = panel.querySelectorAll(".job-line").length;
    jobs.emit({
      event: "substep",
      job: "job_1",
      step: 0,
      steps: 1,
      substep: 3,
      substeps: 4,
    });
    expect(panel.querySelectorAll(".job-line").length).toBe(height);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();

    await act(async () =>
      jobs.settle().resolve({
        job_1: {
          substeps: 4,
          time: 0.25,
          x: [
            [0, 0, 0],
            [0.5, 0, 0],
          ],
          y: [
            [0, 0, 0],
            [12.5, 0.1, 0],
          ],
        },
      }),
    );
    expect(panel.textContent).toContain("Solved");
    expect(panel.textContent).toContain("job_1: 4 substeps in 0.25 s");
    expect(panel.textContent).toContain("Last substep: ux = 0.5, Fx = 12.5");
    act(() => store.apply({ type: "remove", name: "job_1" }));
    expect(panel.textContent).toContain("The model was changed after solving.");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "Job" })).toBeNull();
    expect(solveButton().getAttribute("aria-disabled")).toBe("true");
  });

  it("shows a failed run with the traceback and cancels a run", async () => {
    const jobs = runner();
    render(
      <App
        store={new ModelStore(fixture as CommandList)}
        files={await files()}
        client={client(Promise.resolve(readyValue), jobs)}
      />,
    );
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    const traceback =
      'Traceback (most recent call last):\n  File "model.py", line 40\nfelupe.NewtonConvergenceError: The solution did not converge.';
    await act(async () => jobs.settle().reject(new Error(traceback)));
    const panel = screen.getByRole("region", { name: "Job" });
    expect(panel.textContent).toContain("Solving failed");
    expect(panel.querySelector(".error")?.textContent).toBe(
      "NewtonConvergenceError: The solution did not converge.",
    );
    // the job has the cutback by default
    expect(panel.textContent).toContain("a smaller factor or more cutbacks");
    expect(panel.querySelector("pre")?.textContent).toBe(traceback);

    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(2));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    });
    expect(jobs.restart).toHaveBeenCalledTimes(1);
    expect(panel.textContent).toContain("Cancelled");
  });

  it("solves a job from the kept end state of its start (#576)", async () => {
    const jobs = runner();
    const kept = vi.fn().mockResolvedValue(["job_1"]);
    const list = fixture as CommandList;
    const store = new ModelStore({
      ...list,
      commands: [
        ...list.commands,
        {
          command: "job.add",
          name: "job_2",
          steps: ["step_1"],
          curve: "move",
          start: "job_1",
        },
      ] as Command[],
    });
    render(
      <App
        store={store}
        files={await files()}
        client={client(Promise.resolve(readyValue), { ...jobs, kept })}
      />,
    );
    await waitFor(() => expect(kept).toHaveBeenCalled());
    // the runtime tells which end states it kept, for the hints of the menu
    const document = JSON.parse(kept.mock.calls[0][0] as string) as {
      commands: { name?: string }[];
    };
    expect(document.commands.some((c) => c.name === "job_2")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Solve a job" }));
    const menu = screen.getByRole("menu", { name: "Solve a job" });
    const items = within(menu).getAllByRole("menuitem");
    expect(items[1].textContent).toContain("From the undeformed model");
    expect(items[2].textContent).toContain("From the kept end of job_1");
    fireEvent.click(items[2]);
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    expect(jobs.run.mock.calls[0][3]).toEqual(["job_2"]);
    // the job panel says that job_1 did not run again
    jobs.emit({
      event: "start",
      jobs: ["job_2"],
      substeps: { job_2: [4] },
      kept: ["job_1"],
    });
    const panel = screen.getByRole("region", { name: "Job" });
    const note = "Continued from the kept end of job_1 (not solved again).";
    expect(panel.textContent).toContain(note);
    await act(async () =>
      jobs.settle().resolve({ job_2: { substeps: 4, time: 0.1 } }),
    );
    expect(panel.textContent).toContain("job_2: 4 substeps");
    expect(panel.textContent).toContain(note);
  });

  it("solves a job with the jobs that it starts from (#574)", async () => {
    const jobs = runner();
    const list = fixture as CommandList;
    const job = (name: string, start?: string) => ({
      command: "job.add",
      name,
      steps: ["step_1"],
      curve: "move",
      ...(start ? { start } : {}),
    });
    const store = new ModelStore({
      ...list,
      commands: [
        ...list.commands,
        job("job_2", "job_1"),
        job("job_3"),
      ] as Command[],
    });
    render(
      <App
        store={store}
        files={await files()}
        client={client(Promise.resolve(readyValue), jobs)}
      />,
    );
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    const result = { substeps: 4, time: 0.1 };

    // the menu of Solve: all jobs, or one job with the jobs that it starts from
    fireEvent.click(screen.getByRole("button", { name: "Solve a job" }));
    const menu = screen.getByRole("menu", { name: "Solve a job" });
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringContaining("Solve all jobs"),
      expect.stringContaining("Solve job_1"),
      expect.stringContaining("Solve job_2"),
      expect.stringContaining("Solve job_3"),
    ]);
    expect(items[1].textContent).toContain("From the undeformed model");
    expect(items[2].textContent).toContain("Also solves job_1");
    fireEvent.click(items[2]);
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    expect(jobs.run.mock.calls[0][3]).toEqual(["job_2"]);
    // a start of the chosen job is marked in the job panel
    jobs.emit({
      event: "start",
      jobs: ["job_1", "job_2"],
      substeps: { job_1: [4], job_2: [4] },
    });
    jobs.emit({
      event: "substep",
      job: "job_1",
      step: 0,
      steps: 1,
      substep: 1,
      substeps: 4,
    });
    const panel = screen.getByRole("region", { name: "Job" });
    expect(panel.textContent).toContain("Solving job_1 (start of job_2)");
    jobs.emit({
      event: "substep",
      job: "job_2",
      step: 0,
      steps: 1,
      substep: 1,
      substeps: 4,
    });
    expect(panel.textContent).toContain("Solving job_2");
    expect(panel.textContent).not.toContain("(start of");
    await act(async () =>
      jobs.settle().resolve({ job_1: result, job_2: result }),
    );
    expect(panel.textContent).toContain("job_2: 4 substeps");
    expect(panel.textContent).not.toContain("job_3:");

    // Solve this job in the context menu of a job of the browser
    fireEvent.click(screen.getByRole("button", { name: "Actions of job_3" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Solve this job/ }));
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(2));
    expect(jobs.run.mock.calls[1][3]).toEqual(["job_3"]);
    await act(async () => jobs.settle().resolve({ job_3: result }));

    // and in the properties of a job
    fireEvent.click(screen.getByRole("treeitem", { name: /^job_1/ }));
    fireEvent.click(screen.getByRole("button", { name: "Solve this job" }));
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(3));
    expect(jobs.run.mock.calls[2][3]).toEqual(["job_1"]);
    // the main button solves all jobs
    await act(async () => jobs.settle().resolve({ job_1: result }));
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(4));
    expect(jobs.run.mock.calls[3][3]).toBeUndefined();
  });

  it("shows the results of the substeps", async () => {
    const jobs = runner();
    const scenes: [string, number, string][] = [];
    let resolveScene: (scene: ResultScene) => void = () => {};
    const resultScene = vi.fn(
      (job: string, substep: number, quantity: string) => {
        scenes.push([job, substep, quantity]);
        return new Promise<ResultScene>((r) => (resolveScene = r));
      },
    );
    const download = vi.fn();
    const exportResults = vi.fn(async () => new Uint8Array([1]));
    const scene = (label: string): ResultScene => ({
      label,
      at: "point",
      range: [0, 1],
      // a control point with the force of a constraint and a rotation point
      points: [
        {
          name: "plate",
          position: [3.5, 0.5, 0.5],
          displacement: [0.5, 0, 0],
          force: [5, 1e-18, 0],
        },
        {
          name: "turn",
          position: [4, 0.5, 0.5],
          displacement: [0.1, 0, 0],
          force: [2, 0, 0],
          rotation: true,
        },
      ],
      surfaces: [],
    });
    render(
      <App
        store={new ModelStore(fixture as CommandList)}
        files={await files()}
        client={client(Promise.resolve(readyValue), {
          ...jobs,
          resultScene,
          exportResults,
        })}
        download={download}
      />,
    );
    const workspace = (name: string) =>
      fireEvent.click(screen.getByRole("button", { name }));
    workspace("Results");
    const results = screen.getByRole("main", { name: "Results" });
    expect(results.textContent).toContain("Solve the model to show results");
    expect(screen.getByRole("tabpanel").textContent).toContain(
      "Results appear here",
    );

    workspace("Model");
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    jobs.emit({ event: "start", jobs: ["job_1"], substeps: { job_1: [6] } });
    await act(async () =>
      jobs.settle().resolve({
        job_1: {
          substeps: 6,
          time: 0.1,
          x: [0, 0.1, 0.2, 0.3, 0.4, 0.5].map((u) => [u, 0, 0]),
          y: [0, 1, 2, 3, 4, 5].map((f) => [f, 0, 0]),
        },
      }),
    );
    // no scene is loaded while the results are not shown
    expect(resultScene).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Show results" }));
    expect(screen.queryByRole("region", { name: "Job" })).toBeNull();
    expect(
      document.querySelector<HTMLElement>('main[aria-label="Viewport"]')!
        .hidden,
    ).toBe(true);
    await waitFor(() => expect(scenes).toEqual([["job_1", 5, "displacement"]]));
    expect(results.textContent).toContain("Loading results");

    const panel = screen.getByRole("tabpanel");
    // the last substep, counted from 0
    expect(panel.textContent).toContain("Substep 5 of 6");
    expect(panel.textContent).toContain("step_1: 5 of 6");
    expect(panel.textContent).toContain("ux = 0.5, Fx = 5");
    // one style of the controls: toggle buttons instead of checkboxes, and
    // the step and the values of the curve as readouts with a small label
    expect(within(panel).queryAllByRole("checkbox")).toEqual([]);
    for (const name of ["Undeformed", "Curve", "Live results"])
      expect(
        within(panel)
          .getByRole("button", { name })
          .getAttribute("aria-pressed"),
      ).toMatch(/^(true|false)$/);
    const readouts = [...panel.querySelectorAll(".readout")].map((r) => [
      r.querySelector("span")!.textContent,
      r.querySelector("output")!.textContent,
    ]);
    expect(readouts).toEqual([
      ["Step", "step_1: 5 of 6"],
      ["Curve values", "ux = 0.5, Fx = 5"],
    ]);
    // the readouts take the width of their longest texts over all substeps
    const widest = () =>
      [...panel.querySelectorAll(".readout output")].map((o) =>
        o.getAttribute("data-widest"),
      );
    expect(widest()).toEqual(["step_1: 0 of 6", "ux = 0.1, Fx = 1"]);

    // the latest substep wins while a scene is loading
    const slider = within(panel).getByRole("slider") as HTMLInputElement;
    fireEvent.input(slider, { target: { value: "1" } });
    fireEvent.input(slider, { target: { value: "2" } });
    expect(panel.textContent).toContain("ux = 0.2, Fx = 2");
    expect(widest()).toEqual(["step_1: 0 of 6", "ux = 0.1, Fx = 1"]);
    await act(async () => resolveScene(scene("Displacement")));
    await waitFor(() => expect(scenes).toHaveLength(2));
    expect(scenes[1]).toEqual(["job_1", 2, "displacement"]);
    await act(async () => resolveScene(scene("Displacement")));

    fireEvent.change(within(panel).getByLabelText("Contour"), {
      target: { value: "stress_mises" },
    });
    await waitFor(() =>
      expect(scenes.at(-1)).toEqual(["job_1", 2, "stress_mises"]),
    );
    await act(async () => resolveScene(scene("Von Mises")));
    expect(scenes).toHaveLength(3);
    // the control points of the substep, without round-off noise
    const points = screen.getByRole("region", { name: "Control points" });
    // a wide force scrolls inside the card
    expect(points.querySelector(".points-scroll table")).not.toBeNull();
    const cells = within(points)
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.textContent);
    expect(cells).toEqual([
      "plateu = (0.5, 0, 0)F = (5, 0, 0)",
      "turnφ = (0.1, 0, 0) radM = (2, 0, 0)",
    ]);
    fireEvent.click(
      within(points).getByRole("button", { name: "Close the control points" }),
    );
    expect(screen.queryByRole("region", { name: "Control points" })).toBeNull();
    // the scale and the undeformed shape need no new scene
    fireEvent.change(within(panel).getByLabelText("Scale"), {
      target: { value: "10" },
    });
    fireEvent.click(within(panel).getByRole("button", { name: "Undeformed" }));
    expect(scenes).toHaveLength(3);

    // the force-displacement curve of the job, with the current substep
    const card = screen.getByRole("region", {
      name: "Force-displacement curve",
    });
    expect(card.textContent).toContain("Force–displacement · move");
    expect(within(card).getByRole("img").getAttribute("aria-label")).toBe(
      "Force Fx over the displacement ux, 6 substeps",
    );
    expect(card.querySelector(".current-point")).not.toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Table" }));
    const rows = within(card).getAllByRole("row");
    expect(rows).toHaveLength(7);
    expect(rows[3].getAttribute("aria-current")).toBe("true");
    expect(rows[3].textContent).toBe("20.22");
    fireEvent.click(rows[5]);
    expect(panel.textContent).toContain("Substep 4 of 6");
    expect(panel.textContent).toContain("ux = 0.4, Fx = 4");
    await act(async () => resolveScene(scene("Von Mises")));

    fireEvent.click(within(card).getByRole("button", { name: "CSV" }));
    await waitFor(() =>
      expect(download).toHaveBeenCalledWith(
        "job_1.csv",
        expect.stringContaining(
          "substep,step,u_x,u_y,u_z,F_x,F_y,F_z\n0,step_1,0,0,0,0,0,0\n",
        ),
      ),
    );
    // the quantities of the axes: any component over any other
    fireEvent.change(within(card).getByLabelText("Horizontal axis"), {
      target: { value: "uy" },
    });
    fireEvent.change(within(card).getByLabelText("Vertical axis"), {
      target: { value: "Fy" },
    });
    expect(panel.textContent).toContain("uy = 0, Fy = 0");
    expect(card.textContent).toContain("Force–displacement · move");
    fireEvent.change(within(card).getByLabelText("Horizontal axis"), {
      target: { value: "substep" },
    });
    expect(card.textContent).toContain("Force–substep · move");
    // the table has a column of each axis, the substep once
    expect(
      within(card)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Substep", "Fy"]);
    fireEvent.click(within(card).getByRole("button", { name: "Table" }));
    expect(within(card).getByRole("img").getAttribute("aria-label")).toBe(
      "Force Fy over the substep, 6 substeps",
    );
    expect(panel.textContent).toContain("Fy = 0");
    expect(panel.textContent).not.toContain("uy =");

    fireEvent.click(
      within(card).getByRole("button", { name: "Close the curve" }),
    );
    expect(
      screen.queryByRole("region", { name: "Force-displacement curve" }),
    ).toBeNull();
    const toggle = within(panel).getByRole("button", { name: "Curve" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(
      screen.getByRole("region", { name: "Force-displacement curve" }),
    ).toBeTruthy();

    // the results of the job and of the shown substep as files
    const exportItem = (name: RegExp) => {
      fireEvent.click(screen.getByRole("button", { name: "Export" }));
      return within(screen.getByRole("menu", { name: "Export" })).getByRole(
        "menuitem",
        { name },
      );
    };
    expect(exportItem(/Results of the substep/).textContent).toContain(
      "Substep 4 of job_1",
    );
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(exportItem(/Results of the substep/));
    // the data to export: the tensors only if they are chosen, and nothing
    // that the model does not have
    const dialog = () => screen.getByRole("dialog", { name: /Export results/ });
    const box = (name: string) =>
      within(dialog()).getByLabelText(name, {
        exact: false,
      }) as HTMLInputElement;
    const exportButton = () =>
      within(dialog()).getByRole("button", { name: "Export" });
    expect(dialog().textContent).toContain("Substep 4 of job_1");
    expect(box("Principal strains").checked).toBe(true);
    expect(box("Strain tensor").checked).toBe(false);
    expect(within(dialog()).queryByLabelText("Contact pressure")).toBeNull();
    fireEvent.click(exportButton());
    await waitFor(() =>
      expect(download).toHaveBeenCalledWith(
        "untitled-job_1-4.vtu",
        expect.any(Blob),
      ),
    );
    fireEvent.click(exportItem(/Results of the job/));
    fireEvent.click(box("Von Mises stress"));
    fireEvent.click(box("Strain tensor"));
    fireEvent.click(exportButton());
    await waitFor(() =>
      expect(download).toHaveBeenCalledWith(
        "untitled-job_1.xdmf.zip",
        expect.any(Blob),
      ),
    );
    // (the strains and the stresses at the cells, as in the view; the XDMF and the HDF5
    // file in the ZIP have its name)
    expect(exportResults.mock.calls).toEqual([
      ["job_1", "vtu", 4, "cells", undefined, ["strain", "stress", "mises"]],
      [
        "job_1",
        "xdmf",
        undefined,
        "cells",
        "untitled-job_1",
        ["strain", "stress", "strain_tensor"],
      ],
    ]);
    // the next export starts with the last choice
    fireEvent.click(exportItem(/Results of the job/));
    expect(box("Von Mises stress").checked).toBe(false);
    expect(box("Strain tensor").checked).toBe(true);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    expect(exportResults).toHaveBeenCalledTimes(2);

    // the substeps with the keyboard, not while the focus is in the tree
    const key = (k: string) => fireEvent.keyDown(document.body, { key: k });
    key("ArrowRight");
    expect(panel.textContent).toContain("Substep 5 of 6");
    key("ArrowRight");
    expect(panel.textContent).toContain("Substep 5 of 6");
    key("Home");
    expect(panel.textContent).toContain("Substep 0 of 6");
    key("ArrowLeft");
    expect(panel.textContent).toContain("Substep 0 of 6");
    key("End");
    expect(panel.textContent).toContain("Substep 5 of 6");
    key("ArrowLeft");
    expect(panel.textContent).toContain("Substep 4 of 6");
  });

  it("leaves the results for the properties of a clicked object (#196)", async () => {
    const jobs = runner();
    const list = fixture as CommandList;
    const store = new ModelStore({
      ...list,
      commands: [
        ...list.commands,
        { command: "job.add", name: "job_2", steps: ["step_1"], curve: "move" },
      ] as Command[],
    });
    render(
      <App
        store={store}
        files={await files()}
        client={client(Promise.resolve(readyValue), {
          ...jobs,
          resultScene: () => new Promise<ResultScene>(() => {}),
        })}
      />,
    );
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    const result = (substeps: number) => ({
      substeps,
      time: 0.1,
      x: Array.from({ length: substeps }, () => [0, 0, 0]),
      y: Array.from({ length: substeps }, () => [0, 0, 0]),
    });
    jobs.emit({
      event: "start",
      jobs: ["job_1", "job_2"],
      substeps: { job_1: [6], job_2: [3] },
    });
    await act(async () =>
      jobs.settle().resolve({ job_1: result(6), job_2: result(3) }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show results" }));
    const panel = () => screen.getByRole("tabpanel");
    const inResults = () =>
      !document.querySelector<HTMLElement>('main[aria-label="Results"]')!
        .hidden;
    expect(inResults()).toBe(true);
    expect(panel().textContent).toContain("Substep 5 of 6");
    const tree = screen.getByRole("tree", { name: "Model" });

    // a job with results: its results
    fireEvent.click(within(tree).getByRole("treeitem", { name: "job_2" }));
    expect(inResults()).toBe(true);
    expect(panel().textContent).toContain("Substep 2 of 3");
    expect(screen.queryByRole("region", { name: "Properties" })).toBeNull();
    // the eye keeps the results
    fireEvent.click(
      within(tree).getByRole("button", { name: "Hide section_soft" }),
    );
    expect(inResults()).toBe(true);

    // another object: its properties in the Model workspace
    fireEvent.click(
      within(tree).getByRole("treeitem", { name: "section_soft" }),
    );
    expect(inResults()).toBe(false);
    const properties = screen.getByRole("region", { name: "Properties" });
    expect(
      (within(properties).getByLabelText("Name") as HTMLInputElement).value,
    ).toBe("section_soft");
    // the results keep their view
    fireEvent.click(screen.getByRole("button", { name: "Results" }));
    expect(inResults()).toBe(true);
    expect(panel().textContent).toContain("Substep 2 of 3");
  });

  it("shows the results with the units of the model (#132)", async () => {
    const jobs = runner();
    let resolveScene: (scene: ResultScene) => void = () => {};
    const resultScene = vi.fn(
      () => new Promise<ResultScene>((r) => (resolveScene = r)),
    );
    const list = fixture as CommandList;
    const settings = {
      command: "model.settings",
      name: "settings",
      units: { length: "mm", force: "N" },
    } as Command;
    render(
      <App
        store={
          new ModelStore({ ...list, commands: [settings, ...list.commands] })
        }
        files={await files()}
        client={client(Promise.resolve(readyValue), { ...jobs, resultScene })}
      />,
    );
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    await act(async () =>
      jobs.settle().resolve({
        job_1: { substeps: 1, time: 0.1, x: [[0.5, 0, 0]], y: [[5, 0, 0]] },
      }),
    );
    const job = screen.getByRole("region", { name: "Job" });
    expect(job.textContent).toContain("Last substep: ux = 0.5 mm, Fx = 5 N");
    fireEvent.click(screen.getByRole("button", { name: "Show results" }));
    expect(screen.getByRole("tabpanel").textContent).toContain(
      "ux = 0.5 mm, Fx = 5 N",
    );
    await waitFor(() => expect(resultScene).toHaveBeenCalled());
    await act(async () =>
      resolveScene({
        label: "Displacement",
        at: "point",
        range: [0, 1],
        points: [
          {
            name: "plate",
            position: [3.5, 0.5, 0.5],
            displacement: [0.5, 0, 0],
            force: [5, 0, 0],
          },
        ],
        surfaces: [],
      }),
    );
    const points = screen.getByRole("region", { name: "Control points" });
    expect(within(points).getAllByRole("row")[1].textContent).toBe(
      "plateu = (0.5, 0, 0) mmF = (5, 0, 0) N",
    );
    const card = screen.getByRole("region", {
      name: "Force-displacement curve",
    });
    const labels = [...card.querySelectorAll(".axis-label")].map(
      (l) => l.textContent,
    );
    expect(labels).toEqual(["Displacement ux [mm]", "Force Fx [N]"]);
    // the scalar bar of the app, with the unit
    expect(
      document.querySelector(".app-scalar-bar .fv-bar-title")!.textContent,
    ).toBe("Displacement [mm]");
  });

  it("shows the results of a file, whatever model is loaded (#414)", async () => {
    const jobs = runner();
    const resultScene = vi.fn(async (): Promise<ResultScene> => ({
      label: "Displacement",
      at: "point",
      range: [0, 1],
      surfaces: [],
    }));
    const file: ResultFile = {
      file: "bushing-radial.xdmf",
      job: "bushing-radial",
      substeps: 4,
      sections: ["rubber", "sleeve"],
      planar: false,
      units: { length: "mm", force: "N" },
      quantities: ["displacement", "displacement_x", "stress_mises"],
    };
    const importResults = vi
      .fn<RuntimeClient["importResults"]>()
      .mockRejectedValueOnce(
        new Error(
          "Traceback ...\nValueError: other.xdmf is not an XDMF time series.",
        ),
      )
      .mockResolvedValue(file);
    // a model of other sections, without units
    render(
      <App
        store={new ModelStore(fixture as CommandList)}
        files={await files()}
        client={client(Promise.resolve(readyValue), {
          ...jobs,
          resultScene,
          importResults,
        })}
      />,
    );
    // File ▸ Import results… and the empty Results ribbon open the file dialog
    const input = screen.getByTestId("import-results") as HTMLInputElement;
    const dialog = vi.spyOn(input, "click").mockImplementation(() => {});
    fileMenu("Import results…");
    expect(dialog).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Results" }));
    const panel = screen.getByRole("tabpanel");
    expect(panel.textContent).toContain("Results appear here");
    fireEvent.click(
      within(panel).getByRole("button", { name: "Import results…" }),
    );
    expect(dialog).toHaveBeenCalledTimes(2);
    const choose = (name: string) =>
      fireEvent.change(input, {
        target: { files: [new File(["<Xdmf/>"], name)] },
      });

    // a file of other content: the error of Python
    choose("other.xdmf");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The results could not be imported.");
    expect(alert.textContent).toContain(
      "ValueError: other.xdmf is not an XDMF time series.",
    );

    choose("bushing-radial.xdmf");
    await waitFor(() =>
      expect(panel.textContent).toContain("Results of bushing-radial.xdmf"),
    );
    expect(importResults).toHaveBeenLastCalledWith(
      "bushing-radial.xdmf",
      expect.any(ArrayBuffer),
      {},
    );
    expect(panel.textContent).toContain("Substep 3 of 4");
    expect(panel.textContent).not.toContain("changed after solving");

    // with the HDF5 file of its data, chosen together with it
    fireEvent.change(input, {
      target: {
        files: [
          new File(["HDF"], "bushing-radial.h5"),
          new File(["<Xdmf/>"], "bushing-radial.xdmf"),
        ],
      },
    });
    await waitFor(() =>
      expect(importResults).toHaveBeenLastCalledWith(
        "bushing-radial.xdmf",
        expect.any(ArrayBuffer),
        { "bushing-radial.h5": expect.any(ArrayBuffer) },
      ),
    );
    // without an XDMF file: which files to choose
    const calls = importResults.mock.calls.length;
    choose("bushing-radial.h5");
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "Choose one XDMF file of results (.xdmf)",
      ),
    );
    expect(importResults).toHaveBeenCalledTimes(calls);
    fireEvent.click(
      within(screen.getByRole("alert")).getByRole("button", {
        name: "Dismiss",
      }),
    );
    // with results, the import is in the File menu only: the ribbon keeps its rows
    expect(within(panel).queryByRole("button", { name: /Import/ })).toBeNull();
    // the quantities of the file, and its units in the scalar bar
    const contour = within(panel).getByLabelText(
      "Contour",
    ) as HTMLSelectElement;
    expect([...contour.options].map((o) => o.value)).toEqual(file.quantities);
    await waitFor(() =>
      expect(resultScene).toHaveBeenCalledWith(
        "bushing-radial",
        3,
        "displacement",
        "cells",
      ),
    );
    await waitFor(() =>
      expect(
        document.querySelector(".app-scalar-bar .fv-bar-title")?.textContent,
      ).toBe("Displacement [mm]"),
    );
    // the job panel of a run does not open
    expect(screen.queryByRole("region", { name: "Job" })).toBeNull();
    // the file is the export of its results
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    const item = within(screen.getByRole("menu", { name: "Export" })).getByRole(
      "menuitem",
      { name: /Results of the job/ },
    );
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.textContent).toContain("The results shown are from a file");
    fireEvent.keyDown(document, { key: "Escape" });

    // a run replaces them; no import while it runs
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "File" }));
    const importItem = within(
      screen.getByRole("menu", { name: "File" }),
    ).getByRole("menuitem", { name: /Import results/ });
    expect(importItem.getAttribute("aria-disabled")).toBe("true");
    expect(importItem.title).toBe("Wait until the jobs have finished.");
    fireEvent.keyDown(document, { key: "Escape" });
    await act(async () =>
      jobs.settle().resolve({ job_1: { substeps: 2, time: 0.1 } }),
    );
    await waitFor(() => expect(panel.textContent).toContain("Substep 1 of 2"));
    expect(panel.textContent).not.toContain("bushing-radial.xdmf");
  });

  it("opens the Results workspace for the results of a file (#414)", async () => {
    const importResults = vi.fn(async (): Promise<ResultFile> => ({
      file: "plate-job.xdmf",
      job: "plate-job",
      substeps: 2,
      sections: ["plate"],
      planar: true,
      units: null,
      quantities: ["displacement"],
    }));
    render(
      <App
        store={new ModelStore()}
        client={client(Promise.resolve(readyValue), {
          ...runner(),
          resultScene: () => new Promise<ResultScene>(() => {}),
          importResults,
        })}
      />,
    );
    const results = () =>
      document.querySelector<HTMLElement>('main[aria-label="Results"]')!;
    expect(results().hidden).toBe(true);
    fireEvent.change(screen.getByTestId("import-results"), {
      target: { files: [new File(["<Xdmf/>"], "plate-job.xdmf")] },
    });
    await waitFor(() => expect(results().hidden).toBe(false));
    expect(screen.getByRole("tabpanel").textContent).toContain(
      "Results of plate-job.xdmf",
    );
  });

  it("shows a running job live in the results (#207)", async () => {
    const jobs = runner();
    const resultScene = vi.fn(() => new Promise<ResultScene>(() => {}));
    render(
      <App
        store={new ModelStore(fixture as CommandList)}
        files={await files()}
        client={client(Promise.resolve(readyValue), { ...jobs, resultScene })}
      />,
    );
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    // the scenes show the quantity of the view, live results are on by default
    expect(jobs.run.mock.calls[0][2]).toEqual({
      quantity: "displacement",
      method: "cells",
    });
    jobs.emit({
      event: "start",
      jobs: ["job_1"],
      substeps: { job_1: [4] },
    });
    jobs.emit({
      event: "substep",
      job: "job_1",
      step: 0,
      steps: 1,
      substep: 1,
      substeps: 4,
    });
    const job = screen.getByRole("region", { name: "Job" });
    fireEvent.click(
      within(job).getByRole("button", { name: "Show live results" }),
    );
    const live = (substep: number, withScene = true) =>
      jobs.emit({
        event: "live",
        job: "job_1",
        substep,
        x: [0.1 * substep, 0, 0],
        y: [substep, 0, 0],
        ...(withScene
          ? {
              scene: {
                label: "Displacement",
                at: "point",
                range: [0, 0.1 * substep],
                surfaces: [],
              } as ResultScene,
            }
          : {}),
      });
    // the converged substeps count from 0
    live(0, false);
    const results = () => screen.getByRole("main", { name: "Results" });
    expect(results().textContent).toContain(
      "Solving… The view shows the converged substeps.",
    );
    live(1);
    live(2, false);
    expect(within(results()).getByRole("status").textContent).toBe(
      "Live · substep 1 of 4",
    );
    // no scene is requested from the busy worker
    expect(resultScene).not.toHaveBeenCalled();
    // the curve grows with every converged substep
    const card = screen.getByRole("region", {
      name: "Force-displacement curve",
    });
    fireEvent.click(within(card).getByRole("button", { name: "Table" }));
    expect(within(card).getAllByRole("row")).toHaveLength(4);
    // the controls: the status, no substeps to choose, a quantity for the next run
    const panel = screen.getByRole("tabpanel");
    expect(panel.textContent).toContain("Live · substep 1 of 4");
    const slider = within(panel).getByRole("slider") as HTMLInputElement;
    expect(slider.disabled).toBe(true);
    fireEvent.change(within(panel).getByLabelText("Contour"), {
      target: { value: "stress_mises" },
    });
    expect(panel.textContent).toContain(
      "Live: Displacement (magnitude). Changes apply after the run.",
    );
    // at the end, the results replace the live view, with the chosen quantity
    await act(async () =>
      jobs.settle().resolve({
        job_1: {
          substeps: 4,
          time: 0.1,
          x: [1, 2, 3, 4].map((i) => [0.1 * i, 0, 0]),
          y: [1, 2, 3, 4].map((i) => [i, 0, 0]),
        },
      }),
    );
    await waitFor(() =>
      expect(resultScene).toHaveBeenCalledWith(
        "job_1",
        3,
        "stress_mises",
        "cells",
      ),
    );
    expect(within(results()).queryByText(/Live ·/)).toBeNull();
    // the next run shows the scenes of the chosen quantity, and none when off
    fireEvent.click(
      within(screen.getByRole("tabpanel")).getByRole("button", {
        name: "Live results",
      }),
    );
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(2));
    expect(jobs.run.mock.calls[1][2]).toBeUndefined();
  });

  it("changes the color map, the bands and the range of the contour (#139)", async () => {
    localStorage.clear();
    const jobs = runner();
    const resultScene = vi.fn(async (): Promise<ResultScene> => ({
      label: "Displacement",
      at: "point",
      range: [0, 1],
      points: [],
      surfaces: [],
    }));
    let resolveRanges: (ranges: ResultRanges) => void = () => {};
    const resultRanges = vi.fn(
      () => new Promise<ResultRanges>((r) => (resolveRanges = r)),
    );
    render(
      <App
        store={new ModelStore(fixture as CommandList)}
        files={await files()}
        client={client(Promise.resolve(readyValue), {
          ...jobs,
          resultScene,
          resultRanges,
        })}
      />,
    );
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    await act(async () =>
      jobs.settle().resolve({
        job_1: {
          substeps: 2,
          time: 0.1,
          x: [
            [0.5, 0, 0],
            [1, 0, 0],
          ],
          y: [
            [5, 0, 0],
            [9, 0, 0],
          ],
        },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show results" }));
    await waitFor(() =>
      expect(document.querySelector(".app-scalar-bar")).toBeTruthy(),
    );
    const ticks = () =>
      [...document.querySelectorAll(".app-scalar-bar .fv-ticks span")].map(
        (t) => t.textContent,
      );
    expect(ticks()).toEqual(["0", "0.25", "0.5", "0.75", "1"]);

    fireEvent.click(screen.getByRole("button", { name: "Contour settings" }));
    const popover = screen.getByRole("dialog", { name: "Contour settings" });
    fireEvent.change(within(popover).getByLabelText("Color map"), {
      target: { value: "viridis" },
    });
    fireEvent.change(within(popover).getByLabelText("Bands"), {
      target: { value: "8" },
    });
    fireEvent.click(within(popover).getByLabelText("All substeps"));
    await waitFor(() =>
      expect(resultRanges).toHaveBeenCalledWith(
        "job_1",
        "displacement",
        "cells",
      ),
    );
    await act(async () =>
      resolveRanges({ range: [[0, 1], null, [0, 3]], sections: {} }),
    );
    // the viewer draws in a microtask
    await waitFor(() =>
      expect(ticks()).toEqual(["0", "0.75", "1.5", "2.25", "3"]),
    );
    // kept in the browser
    expect(JSON.parse(localStorage.getItem("felupe-studio.contour")!)).toEqual({
      map: "viridis",
      bands: 8,
      range: "job",
      values: "cells",
      others: "contour",
    });

    // a manual range starts at the range of the substep; values above it get
    // the extra color
    fireEvent.click(within(popover).getByLabelText("Manual"));
    const max = within(popover).getByLabelText("Max") as HTMLInputElement;
    expect(max.value).toBe("1");
    fireEvent.input(max, { target: { value: "0.5" } });
    await waitFor(() => expect(ticks().at(-1)).toBe("0.5"));
    expect(document.querySelector(".app-scalar-bar canvas.above")).toBeTruthy();
    fireEvent.input(max, { target: { value: "-1" } });
    expect(popover.textContent).toContain(
      "The minimum must be less than the maximum.",
    );
    fireEvent.click(within(popover).getByRole("button", { name: "Defaults" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "Contour settings" }),
    ).toBeNull();
    await waitFor(() =>
      expect(ticks()).toEqual(["0", "0.25", "0.5", "0.75", "1"]),
    );
    localStorage.clear();
  });

  it("takes the range of the contour from chosen sections (#377)", async () => {
    localStorage.clear();
    const jobs = runner();
    const resultScene = vi.fn(async (): Promise<ResultScene> => ({
      label: "Von Mises",
      at: "cell",
      range: [0, 8],
      sections: {
        section_hard: { range: [0, 8], extremes: null },
        section_soft: { range: [0, 2], extremes: null },
      },
      points: [],
      surfaces: [],
    }));
    render(
      <App
        store={new ModelStore(fixture as CommandList)}
        files={await files()}
        client={client(Promise.resolve(readyValue), {
          ...jobs,
          resultScene,
        })}
      />,
    );
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    const result = {
      job_1: {
        substeps: 1,
        time: 0.1,
        x: [[1, 0, 0]],
        y: [[9, 0, 0]],
      },
    };
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    await act(async () => jobs.settle().resolve(result));
    fireEvent.click(screen.getByRole("button", { name: "Show results" }));
    const ticks = () =>
      [...document.querySelectorAll(".app-scalar-bar .fv-ticks span")].map(
        (t) => t.textContent,
      );
    await waitFor(() => expect(ticks()).toEqual(["0", "2", "4", "6", "8"]));

    // the sections of the model in the contour settings
    fireEvent.click(screen.getByRole("button", { name: "Contour settings" }));
    const popover = screen.getByRole("dialog", { name: "Contour settings" });
    const group = within(popover).getByRole("group", { name: "Range of" });
    expect(
      within(group)
        .getAllByRole("checkbox")
        .map((c) => c.parentElement!.textContent),
    ).toEqual(["All sections", "section_hard", "section_soft"]);
    fireEvent.click(within(group).getByLabelText("section_soft"));
    await waitFor(() => expect(ticks()).toEqual(["0", "0.5", "1", "1.5", "2"]));
    expect(document.querySelector(".fv-bar-note")!.textContent).toBe(
      "Range: section_soft",
    );
    // a part of the view, not of the stored settings
    expect(localStorage.getItem("felupe-studio.contour")).toBeNull();

    // kept for the next run
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(2));
    await act(async () => jobs.settle().resolve(result));
    await waitFor(() =>
      expect(document.querySelector(".fv-bar-note")?.textContent).toBe(
        "Range: section_soft",
      ),
    );
    expect(ticks().at(-1)).toBe("2");

    // a manual range for the chosen sections: it starts with their range,
    // and the scalar bar names them
    fireEvent.click(screen.getByRole("button", { name: "Contour settings" }));
    const settings = screen.getByRole("dialog", { name: "Contour settings" });
    fireEvent.click(within(settings).getByLabelText("Manual"));
    expect(
      (within(settings).getByLabelText("Max") as HTMLInputElement).value,
    ).toBe("2");
    expect(
      within(settings).getByRole("group", { name: "Range of" }),
    ).toBeTruthy();
    fireEvent.input(within(settings).getByLabelText("Max"), {
      target: { value: "4" },
    });
    await waitFor(() => expect(ticks().at(-1)).toBe("4"));
    expect(document.querySelector(".fv-bar-note")!.textContent).toBe(
      "Range: section_soft",
    );
    localStorage.clear();
  });

  it("shows the strains and the stresses at the points (#231)", async () => {
    localStorage.clear();
    const jobs = runner();
    const resultScene = vi.fn(
      async (
        _job: string,
        _substep: number,
        quantity: Quantity,
        method?: ValuesMethod,
      ): Promise<ResultScene> => ({
        label: quantity,
        at:
          quantity === "displacement" || method !== "cells" ? "point" : "cell",
        // the cells of the model are tetrahedrons: projected instead of shifted
        shift: false,
        range: [0, 1],
        points: [],
        surfaces: [],
      }),
    );
    const resultRanges = vi.fn(async (): Promise<ResultRanges> => ({
      range: [[0, 1]],
      sections: {},
    }));
    const exportResults = vi.fn(async () => new Uint8Array([1]));
    render(
      <App
        store={new ModelStore(fixture as CommandList)}
        files={await files()}
        client={client(Promise.resolve(readyValue), {
          ...jobs,
          resultScene,
          resultRanges,
          exportResults,
        })}
        download={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    await act(async () =>
      jobs.settle().resolve({
        job_1: { substeps: 1, time: 0.1, x: [[0.5, 0, 0]], y: [[5, 0, 0]] },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show results" }));
    const last = () => resultScene.mock.calls.at(-1)?.slice(1);
    await waitFor(() => expect(last()).toEqual([0, "displacement", "cells"]));
    const panel = screen.getByRole("tabpanel");
    fireEvent.change(within(panel).getByLabelText("Contour"), {
      target: { value: "stress_mises" },
    });
    await waitFor(() => expect(last()).toEqual([0, "stress_mises", "cells"]));

    fireEvent.click(screen.getByRole("button", { name: "Contour settings" }));
    const popover = screen.getByRole("dialog", { name: "Contour settings" });
    const values = within(popover).getByLabelText(
      "Values at",
    ) as HTMLSelectElement;
    expect(values.value).toBe("cells");
    const shifted = within(values).getByRole("option", {
      name: "Points: shifted",
    }) as HTMLOptionElement;
    expect(shifted.disabled).toBe(true);
    // (a choice of another model: projected instead)
    fireEvent.change(values, { target: { value: "topoints" } });
    await waitFor(() =>
      expect(last()).toEqual([0, "stress_mises", "topoints"]),
    );
    expect(values.value).toBe("project");
    expect(popover.textContent).toContain("projected instead of shifted");
    fireEvent.change(values, { target: { value: "project" } });
    await waitFor(() => expect(last()).toEqual([0, "stress_mises", "project"]));
    expect(popover.textContent).toContain("L2 projection");
    // the range over all substeps and the exports take the method
    fireEvent.click(within(popover).getByLabelText("All substeps"));
    await waitFor(() =>
      expect(resultRanges).toHaveBeenCalledWith(
        "job_1",
        "stress_mises",
        "project",
      ),
    );
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(
      within(screen.getByRole("menu", { name: "Export" })).getByRole(
        "menuitem",
        { name: /Results of the substep/ },
      ),
    );
    fireEvent.click(
      within(screen.getByRole("dialog", { name: /Export results/ })).getByRole(
        "button",
        { name: "Export" },
      ),
    );
    await waitFor(() =>
      expect(exportResults).toHaveBeenCalledWith(
        "job_1",
        "vtu",
        0,
        "project",
        undefined,
        ["strain", "stress", "mises"],
      ),
    );
    // kept in the browser, and for the live scenes of the next run
    expect(
      JSON.parse(localStorage.getItem("felupe-studio.contour")!),
    ).toMatchObject({ values: "project" });
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(2));
    expect(jobs.run.mock.calls[1][2]).toEqual({
      quantity: "stress_mises",
      method: "project",
    });
    localStorage.clear();
  });

  it("shows the minimum and the maximum of the contour (#140)", async () => {
    const jobs = runner();
    const extreme = (value: number, index: number, surface = true) => ({
      value,
      section: "section_hard",
      at: "cell" as const,
      index,
      surface,
      position: [1, 0.5, 0.5] as [number, number, number],
      displacement: [0.1, 0, 0] as [number, number, number],
    });
    const resultScene = vi.fn(async (): Promise<ResultScene> => ({
      label: "Max. principal Cauchy stress",
      at: "cell",
      range: [0.5, 2],
      extremes: { min: extreme(0.5, 3), max: extreme(2, 7, false) },
      points: [],
      surfaces: [],
    }));
    render(
      <App
        store={new ModelStore(fixture as CommandList)}
        files={await files()}
        client={client(Promise.resolve(readyValue), { ...jobs, resultScene })}
      />,
    );
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    await act(async () =>
      jobs.settle().resolve({
        job_1: { substeps: 1, time: 0.1, x: [[0.5, 0, 0]], y: [[5, 0, 0]] },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show results" }));
    const toggle = await screen.findByRole("button", { name: "Min/Max" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector(".fv-label")).toBeNull();

    // (the toolbar goes away without WebGL2 once the viewer exists)
    fireEvent.click(toggle);
    const labels = () =>
      [...document.querySelectorAll<HTMLButtonElement>(".fv-label")].map(
        (l) => l.textContent,
      );
    expect(labels()).toEqual(["Min. 0.5", "Max. 2"]);
    // a click selects the maximum: where it is
    fireEvent.click(
      document.querySelectorAll<HTMLButtonElement>(".fv-label")[1],
    );
    expect(labels()).toEqual([
      "Min. 0.5",
      "Max. 2Cell 7 of section_hard (inside)",
    ]);
    // Esc unselects it, but keeps the results
    fireEvent.keyDown(window, { key: "Escape" });
    expect(labels()).toEqual(["Min. 0.5", "Max. 2"]);
  });

  it("plays the substeps, loads them ahead and keeps them (#141)", async () => {
    const jobs = runner();
    const calls: [number, string][] = [];
    const resultScene = vi.fn(
      async (_: string, substep: number, quantity: string) => {
        calls.push([substep, quantity]);
        if (substep === 1 && quantity === "stress_mises") {
          throw new Error("No scene");
        }
        return {
          label: "Displacement",
          at: "point",
          range: [0, substep],
          points: [],
          surfaces: [],
        } as ResultScene;
      },
    );
    render(
      <App
        store={new ModelStore(fixture as CommandList)}
        files={await files()}
        client={client(Promise.resolve(readyValue), { ...jobs, resultScene })}
      />,
    );
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    await act(async () =>
      jobs.settle().resolve({
        job_1: {
          substeps: 6,
          time: 0.1,
          x: [0, 0.1, 0.2, 0.3, 0.4, 0.5].map((u) => [u, 0, 0]),
          y: [0, 1, 2, 3, 4, 5].map((f) => [f, 0, 0]),
        },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show results" }));
    const panel = screen.getByRole("tabpanel");
    // the substeps count from 0
    await waitFor(() => expect(calls).toEqual([[5, "displacement"]]));
    // nothing is loaded ahead while not playing
    await act(async () => {});
    expect(calls).toHaveLength(1);

    // the fastest speed; after the last substep the first one follows, and the
    // scenes ahead are loaded
    fireEvent.change(within(panel).getByLabelText("Speed"), {
      target: { value: "20" },
    });
    fireEvent.click(within(panel).getByRole("button", { name: "Play" }));
    await waitFor(() => expect(panel.textContent).toContain("Substep 2 of 6"));
    expect(calls.slice(0, 5).map(([s]) => s)).toEqual([5, 0, 1, 2, 3]);
    // the curve follows the substep
    fireEvent.click(within(panel).getByRole("button", { name: "Pause" }));
    const substep = Number(/Substep (\d)/.exec(panel.textContent!)![1]);
    await new Promise((r) => setTimeout(r, 150));
    expect(panel.textContent).toContain(`Substep ${substep} of 6`);
    expect(panel.textContent).toContain(
      `ux = ${[0, 0.1, 0.2, 0.3, 0.4, 0.5][substep]}`,
    );

    // kept scenes are not loaded again
    const loaded = calls.length;
    const key = (k: string) => fireEvent.keyDown(document.body, { key: k });
    key("Home");
    key("End");
    await act(async () => {});
    expect(calls).toHaveLength(loaded);

    // Space plays and pauses; a scene that fails stops playing
    key("Home");
    fireEvent.change(within(panel).getByLabelText("Contour"), {
      target: { value: "stress_mises" },
    });
    await waitFor(() => expect(calls.at(-1)).toEqual([0, "stress_mises"]));
    key(" ");
    await waitFor(() =>
      expect(
        within(panel).queryByRole("button", { name: "Play" }),
      ).not.toBeNull(),
    );
    expect(panel.textContent).toContain("Substep 1 of 6");
    expect(screen.getByRole("main", { name: "Results" }).textContent).toContain(
      "No scene",
    );
    // playing again goes on with the next substep
    key(" ");
    await waitFor(() => expect(panel.textContent).toContain("Substep 2 of 6"));
    expect(within(panel).getByRole("button", { name: "Pause" })).toBeTruthy();
    key(" ");
    expect(within(panel).getByRole("button", { name: "Play" })).toBeTruthy();

    // playing stops in the model workspace
    key(" ");
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    fireEvent.click(screen.getByRole("button", { name: "Results" }));
    expect(
      within(screen.getByRole("tabpanel")).getByRole("button", {
        name: "Play",
      }),
    ).toBeTruthy();
  });

  it("plays the substeps back and forth (#141)", async () => {
    const jobs = runner();
    const calls: number[] = [];
    const resultScene = vi.fn(async (_: string, substep: number) => {
      calls.push(substep);
      return {
        label: "Displacement",
        at: "point",
        range: [0, substep],
        points: [],
        surfaces: [],
      } as ResultScene;
    });
    render(
      <App
        store={new ModelStore(fixture as CommandList)}
        files={await files()}
        client={client(Promise.resolve(readyValue), { ...jobs, resultScene })}
      />,
    );
    await waitFor(() =>
      expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
    );
    fireEvent.click(solveButton());
    await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
    await act(async () =>
      jobs.settle().resolve({
        job_1: {
          substeps: 6,
          time: 0.1,
          x: [0, 0.1, 0.2, 0.3, 0.4, 0.5].map((u) => [u, 0, 0]),
          y: [0, 1, 2, 3, 4, 5].map((f) => [f, 0, 0]),
        },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show results" }));
    const panel = screen.getByRole("tabpanel");
    await waitFor(() => expect(calls).toEqual([5]));

    // from the last substep backward: the scenes ahead are the ones before it
    const bounce = within(panel).getByRole("button", {
      name: "Back and forth",
    });
    expect(bounce.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(bounce);
    expect(bounce.getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(within(panel).getByLabelText("Speed"), {
      target: { value: "20" },
    });
    fireEvent.click(within(panel).getByRole("button", { name: "Play" }));
    await waitFor(() => expect(panel.textContent).toContain("Substep 3 of 6"));
    expect(calls.slice(0, 5)).toEqual([5, 4, 3, 2, 1]);
    // at the first substep it turns forward again
    await waitFor(() => expect(panel.textContent).toContain("Substep 0 of 6"));
    await waitFor(() => expect(panel.textContent).toContain("Substep 2 of 6"));
    fireEvent.click(within(panel).getByRole("button", { name: "Pause" }));
    expect(calls).toEqual([5, 4, 3, 2, 1, 0]);
  });

  it("exports the script and a picture of the view", async () => {
    const download = vi.fn();
    const script = vi.fn<(document: string) => Promise<string>>(
      async () => "import felupe as fem\n",
    );
    const store = new ModelStore(fixture as CommandList);
    render(
      <App
        store={store}
        client={client(Promise.resolve(readyValue), { script })}
        download={download}
      />,
    );
    const open = () =>
      fireEvent.click(screen.getByRole("button", { name: "Export" }));
    const item = (name: RegExp) =>
      within(screen.getByRole("menu", { name: "Export" })).getByRole(
        "menuitem",
        { name },
      );
    open();
    await waitFor(() =>
      expect(item(/Python script/).getAttribute("aria-disabled")).toBeNull(),
    );
    expect(item(/Python script/).textContent).toContain(
      "Reads the mesh files from its folder",
    );
    fireEvent.click(item(/Python script/));
    expect(screen.queryByRole("menu", { name: "Export" })).toBeNull();
    await waitFor(() =>
      expect(download).toHaveBeenCalledWith(
        "untitled.py",
        "import felupe as fem\n",
      ),
    );
    expect(JSON.parse(script.mock.calls[0][0]).commands).toEqual(
      store.commands,
    );

    open();
    expect(item(/Results of the job/).textContent).toContain(
      "Solve the model first.",
    );
    fireEvent.keyDown(document, { key: "Escape" });

    // without a view, the picture is not exported
    open();
    fireEvent.click(item(/Picture of the view/));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "The picture could not be exported.The view shows nothing yet.",
      ),
    );

    // a model with an issue has no script; Escape closes the list
    act(() => store.apply({ type: "remove", name: "umat_soft" }));
    open();
    expect(item(/Python script/).getAttribute("aria-disabled")).toBe("true");
    expect(item(/Python script/).textContent).toContain(
      "Resolve the model issues first.",
    );
    fireEvent.click(item(/Python script/));
    expect(script).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "Export" })).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Export" }),
    );
  });

  it("explains why the jobs cannot be run", () => {
    render(<App store={new ModelStore(fixture as CommandList)} />);
    expect(solveButton().getAttribute("aria-disabled")).toBe("true");
    expect(solveButton().title).toBe(
      "Load the model files first and resolve their errors.",
    );
  });

  it("shows the results of a phone in one row, without the cards (#378)", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === NARROW || query === COMPACT,
      addEventListener() {},
      removeEventListener() {},
    }));
    const jobs = runner();
    const resultScene = vi.fn(async (): Promise<ResultScene> => ({
      label: "Displacement",
      at: "point",
      range: [0, 1],
      points: [
        {
          name: "plate",
          position: [3.5, 0.5, 0.5],
          displacement: [0.5, 0, 0],
          force: [5, 0, 0],
        },
      ],
      surfaces: [],
    }));
    try {
      render(
        <App
          store={new ModelStore(fixture as CommandList)}
          files={await files()}
          client={client(Promise.resolve(readyValue), {
            ...jobs,
            resultScene,
          })}
        />,
      );
      await waitFor(() =>
        expect(solveButton().getAttribute("aria-disabled")).toBeNull(),
      );
      fireEvent.click(solveButton());
      await waitFor(() => expect(jobs.run).toHaveBeenCalledTimes(1));
      await act(async () =>
        jobs.settle().resolve({
          job_1: {
            substeps: 6,
            time: 0.1,
            x: [0, 0.1, 0.2, 0.3, 0.4, 0.5].map((u) => [u, 0, 0]),
            y: [0, 1, 2, 3, 4, 5].map((f) => [f, 0, 0]),
          },
        }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Show results" }));
      await waitFor(() => expect(resultScene).toHaveBeenCalled());
      const panel = screen.getByRole("tabpanel");

      // the contour, play and the substep in one row, with their names
      const row = panel.querySelector<HTMLElement>(".results-row")!;
      expect(
        within(row).getByRole("combobox", { name: "Contour" }),
      ).toBeTruthy();
      expect(within(row).getByRole("button", { name: "Play" })).toBeTruthy();
      // the last of 6 substeps, counted from 0
      const slider = within(row).getByRole("slider", {
        name: "Substep 5 of 6",
      });
      expect(row.textContent).toContain("5/6");
      fireEvent.input(slider, { target: { value: "2" } });
      expect(
        within(row).getByRole("slider", { name: "Substep 2 of 6" }),
      ).toBeTruthy();

      // the other controls behind a button
      const more = within(row).getByRole("button", { name: "More controls" });
      const controls = document.getElementById("results-more")!;
      expect(more.getAttribute("aria-controls")).toBe("results-more");
      expect(more.getAttribute("aria-expanded")).toBe("false");
      expect(controls.hidden).toBe(true);
      expect(within(controls).getByLabelText("Scale")).toBeTruthy();
      expect(within(controls).getByLabelText(/Speed/)).toBeTruthy();
      expect(
        within(controls).getByRole("button", {
          name: "Back and forth",
          hidden: true,
        }),
      ).toBeTruthy();
      expect(controls.textContent).toContain("ux = 0.2, Fx = 2");
      fireEvent.click(more);
      expect(controls.hidden).toBe(false);
      expect(more.getAttribute("aria-expanded")).toBe("true");

      // the curve and the control points are off, so that the view keeps its size
      const curve = within(controls).getByRole("button", { name: "Curve" });
      expect(curve.getAttribute("aria-pressed")).toBe("false");
      expect(
        screen.queryByRole("region", { name: "Force-displacement curve" }),
      ).toBeNull();
      // (the scene with a control point is shown)
      const results = screen.getByRole("main", { name: "Results" });
      await waitFor(() =>
        expect(results.textContent).not.toContain("Loading results"),
      );
      expect(
        screen.queryByRole("region", { name: "Control points" }),
      ).toBeNull();
      fireEvent.click(curve);
      expect(
        screen.getByRole("region", { name: "Force-displacement curve" }),
      ).toBeTruthy();
      fireEvent.click(more);
      expect(controls.hidden).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("samples", () => {
  /** File ▸ Samples… once the app has loaded the list of its samples. */
  async function openSamples() {
    fireEvent.click(screen.getByRole("button", { name: "File" }));
    const item = await screen.findByRole("menuitem", { name: "Samples…" });
    fireEvent.click(item);
  }

  it("opens a sample like a project with its mesh files", async () => {
    const store = new ModelStore();
    render(<App store={store} fetchSample={serve} />);
    await openSamples();
    const dialog = screen.getByRole("dialog", { name: "Samples" });
    expect(within(dialog).queryByRole("note")).toBeNull();
    const samples = within(dialog)
      .getAllByRole("listitem")
      .filter((item) => item.querySelector("h3"));
    expect(
      samples.map((item) => item.querySelector("h3")?.textContent),
    ).toEqual(SAMPLES.map((sample) => sample.title));
    // a sample with a mesh file and without parameters
    const spring = samples.find((item) =>
      item.textContent?.includes("Hyperelastic spring with end stops"),
    )!;
    expect(spring.textContent).toContain("self contact");
    fireEvent.click(within(spring).getByRole("button", { name: /Open/ }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Samples" })).toBeNull(),
    );
    const text = readFileSync(
      resolve(
        "samples",
        SAMPLES.find((s) => s.id === "hyperelastic-spring")!.folder,
        "model.felupe.json",
      ),
      "utf8",
    );
    expect(store.commands).toEqual(JSON.parse(text).commands);
    // a sample is an archive
    expect(screen.getByRole("banner").textContent).toContain(
      "hyperelastic-spring.felupe.zip",
    );
  });

  it("saves a sample as an archive, with the script and as a project file (#150)", async () => {
    const store = new ModelStore();
    const files = new MeshFiles(async (name) => ({
      info: { file: name, points: 8, solids: [] },
    }));
    const download = vi.fn();
    const script = vi.fn(async () => "import felupe as fem\n");
    render(
      <App
        store={store}
        files={files}
        fetchSample={serve}
        download={download}
        client={client(Promise.resolve(readyValue), { script })}
      />,
    );
    const sample = SAMPLES.find((s) => s.id === "hyperelastic-spring")!;
    await openSamples();
    const dialog = screen.getByRole("dialog", { name: "Samples" });
    const card = within(dialog)
      .getAllByRole("listitem")
      .find((item) => item.textContent?.includes(sample.title))!;
    fireEvent.click(within(card).getByRole("button", { name: /Open/ }));
    await waitFor(() => expect(store.commands.length).toBeGreaterThan(0));
    await waitFor(() => expect(files.names).toEqual(sample.files));
    const { readArchive } = await import("../core/archive");
    const saved = async (call: number) => {
      const [name, blob] = download.mock.calls[call] as [string, Blob];
      return {
        name,
        archive: readArchive(new Uint8Array(await blob.arrayBuffer())),
      };
    };

    // Save: an archive that opens again to the same commands and mesh files
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const first = await saved(0);
    expect(first.name).toBe("hyperelastic-spring.felupe.zip");
    expect(JSON.parse(await first.archive.project!.text()).commands).toEqual(
      store.commands,
    );
    expect(first.archive.files.map((f) => f.name)).toEqual(sample.files);
    for (const file of first.archive.files) {
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(
        files.dataOf(file.name),
      );
    }
    expect(first.archive.script).toBeUndefined();

    // Save as: another name, with the script
    fireEvent.keyDown(window, { key: "S", ctrlKey: true, shiftKey: true });
    let saveAs = screen.getByRole("dialog", { name: "Save project as" });
    const name = within(saveAs).getByLabelText("Name") as HTMLInputElement;
    expect(name.value).toBe("hyperelastic-spring");
    expect(
      (within(saveAs).getByLabelText(/Project archive/) as HTMLInputElement)
        .checked,
    ).toBe(true);
    const meshes = within(saveAs).getByLabelText("Mesh files");
    expect(meshes.textContent).toContain(sample.files[0]);
    expect(meshes.textContent).toMatch(/\d+(\.\d)? kB/);
    fireEvent.input(name, { target: { value: "a/b" } });
    expect(saveAs.textContent).toContain(
      "A name cannot contain any of the characters",
    );
    expect(
      (
        within(saveAs).getByRole("button", {
          name: "Save",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.input(name, { target: { value: "mount" } });
    fireEvent.click(within(saveAs).getByLabelText(/Include the Python script/));
    fireEvent.click(within(saveAs).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
    const second = await saved(1);
    expect(second.name).toBe("mount.felupe.zip");
    expect(await second.archive.script?.text()).toBe("import felupe as fem\n");
    expect(script).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("banner").textContent).toContain(
      "mount.felupe.zip",
    );

    // Save as a project file, and Save keeps that format
    fileMenu(/Save project as/);
    saveAs = screen.getByRole("dialog", { name: "Save project as" });
    fireEvent.click(within(saveAs).getByLabelText(/Project file/));
    expect(within(saveAs).queryByLabelText("Mesh files")).toBeNull();
    fireEvent.click(within(saveAs).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(3));
    const [jsonName, text] = download.mock.calls[2] as [string, string];
    expect(jsonName).toBe("mount.felupe.json");
    expect(JSON.parse(text).commands).toEqual(store.commands);
    expect(screen.getByRole("banner").textContent).toContain(
      "mount.felupe.json",
    );
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(4));
    expect(download.mock.calls[3][0]).toBe("mount.felupe.json");
    expect(typeof download.mock.calls[3][1]).toBe("string");
  });

  it("are offered with their pictures by the welcome panel", async () => {
    const store = new ModelStore();
    render(<App store={store} fetchSample={serve} />);
    const welcome = screen.getByRole("region", {
      name: "Welcome to FElupe Studio",
    });
    const cards = await within(welcome).findAllByRole("listitem");
    expect(cards.map((card) => card.querySelector("h3")?.textContent)).toEqual(
      SAMPLES.map((sample) => sample.title),
    );
    for (const [i, card] of cards.entries()) {
      const src = card.querySelector("img")?.getAttribute("src") ?? "";
      expect(src).toMatch(
        new RegExp(`samples/${SAMPLES[i].folder}/thumbnail.svg$`),
      );
      expect(existsSync(resolve(new URL(src).pathname.slice(1)))).toBe(true);
    }
    const spring = cards.find((card) =>
      card.textContent?.includes("Hyperelastic spring with end stops"),
    )!;
    // the whole card is the button
    fireEvent.click(
      within(spring).getByRole("button", {
        name: "Open Hyperelastic spring with end stops",
      }),
    );
    await waitFor(() => expect(store.commands.length).toBeGreaterThan(0));
    expect(
      screen.queryByRole("region", { name: "Welcome to FElupe Studio" }),
    ).toBeNull();
    expect(screen.getByRole("banner").textContent).toContain(
      "hyperelastic-spring.felupe.zip",
    );
  });

  it("warns before replacing changes and reports a missing file", async () => {
    const store = new ModelStore(fixture as CommandList);
    // the list of the samples, but not their files
    const missing = (async (url: string | URL | Request) =>
      String(url).endsWith(INDEX)
        ? serve(url)
        : new Response("", { status: 404 })) as typeof fetch;
    render(<App store={store} fetchSample={missing} />);
    act(() => store.apply({ type: "remove", name: "job_1" }));
    await openSamples();
    const dialog = screen.getByRole("dialog", { name: "Samples" });
    expect(within(dialog).getByRole("note").textContent).toContain(
      "unsaved changes",
    );
    fireEvent.click(
      within(dialog).getAllByRole("button", { name: /^Open / })[0],
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "The sample could not be opened.",
      ),
    );
    expect(store.commands).not.toContain(undefined);
    expect(screen.queryByRole("dialog", { name: "Samples" })).toBeNull();
  });
});

describe("project archives (#149, #150)", () => {
  // a mesh file with the tag of the sections of the fixture
  const meshFiles = () =>
    new MeshFiles(async (name) => ({
      info: {
        file: name,
        points: 8,
        solids: [
          {
            cell_type: "hexahedron",
            cells: 2,
            bounds: [
              [0, 0, 0],
              [1, 1, 1],
            ] as [number[], number[]],
            tags: [
              {
                name: "material",
                values: [
                  { value: 1, cells: 1 },
                  { value: 2, cells: 1 },
                ],
              },
            ],
          },
        ],
      },
    }));
  const vtu = new Uint8Array([1, 2, 3]);
  const archive = async (
    entries: { name: string; data: Uint8Array }[],
    project?: string,
  ) => {
    const { writeArchive } = await import("../core/archive");
    const { zipSync } = await import("fflate");
    return project === undefined
      ? zipSync(Object.fromEntries(entries.map((e) => [e.name, e.data])))
      : writeArchive({ name: "bar", project, files: entries });
  };
  const open = (...list: File[]) =>
    fireEvent.change(screen.getByTestId("open-file"), {
      target: { files: list },
    });
  const solve = () => screen.getByRole("button", { name: /^Solve$/ });

  it("opens an archive with its mesh files and saves it again", async () => {
    const store = new ModelStore();
    const files = meshFiles();
    await files.add("old.vtu", new Uint8Array([9]));
    const download = vi.fn();
    render(
      <App
        store={store}
        files={files}
        download={download}
        client={client(Promise.resolve(readyValue))}
      />,
    );
    const zip = await archive(
      [
        { name: "specimen.vtu", data: vtu },
        { name: "notes.txt", data: new Uint8Array([1]) },
      ],
      projectText,
    );
    // a .zip is recognized by its content
    open(new File([zip], "bar (1).zip"));
    await waitFor(() => expect(store.commands).toEqual(fixture.commands));
    expect(screen.getByRole("banner").textContent).toContain(
      "bar (1).felupe.zip",
    );
    expect(screen.queryByLabelText("modified")).toBeNull();
    // the mesh files of the archive replace the ones of the previous project
    await waitFor(() => expect(files.dataOf("specimen.vtu")).toEqual(vtu));
    expect(files.names).toEqual(["specimen.vtu"]);
    await waitFor(() =>
      expect(solve().getAttribute("aria-disabled")).toBeNull(),
    );
    const note = screen.getByRole("status", { name: "Note" });
    expect(note.textContent).toContain(
      "Files not used by bar (1).felupe.zip were not opened:notes.txt",
    );

    // saved in its format, with the mesh files
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, blob] = download.mock.calls[0] as [string, Blob];
    expect(name).toBe("bar (1).felupe.zip");
    expect(blob.type).toBe("application/zip");
    const { readArchive } = await import("../core/archive");
    const saved = readArchive(new Uint8Array(await blob.arrayBuffer()));
    expect(saved.project?.name).toBe("bar (1).felupe.json");
    expect(JSON.parse(await saved.project!.text()).commands).toEqual(
      fixture.commands,
    );
    expect(saved.files.map((f) => f.name)).toEqual(["specimen.vtu"]);
    expect(new Uint8Array(await saved.files[0].arrayBuffer())).toEqual(vtu);
  });

  it("counts a replaced file as an unsaved change (#756)", async () => {
    const store = new ModelStore();
    const files = meshFiles();
    const download = vi.fn();
    render(<App store={store} files={files} download={download} />);
    const project = async () =>
      new File(
        [await archive([{ name: "specimen.vtu", data: vtu }], projectText)],
        "bar.felupe.zip",
      );
    open(await project());
    await waitFor(() => expect(files.dataOf("specimen.vtu")).toEqual(vtu));
    const replace = (data: Uint8Array) =>
      act(async () => void (await files.add("specimen.vtu", data)));
    // the same content is no change
    await replace(vtu.slice());
    expect(screen.queryByLabelText("modified")).toBeNull();
    await replace(new Uint8Array([4]));
    expect(screen.getByLabelText("modified")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByLabelText("modified")).toBeNull());
    // another project replaces the files only after asking
    await replace(vtu);
    open(await project());
    expect(
      await screen.findByText(/bar\.felupe\.zip has unsaved changes/),
    ).toBeTruthy();
  });

  it("reports missing mesh files and opens mesh files to import", async () => {
    const store = new ModelStore();
    const files = meshFiles();
    const download = vi.fn();
    render(
      <App
        store={store}
        files={files}
        download={download}
        client={client(Promise.resolve(readyValue))}
      />,
    );
    open(new File([await archive([], projectText)], "bar.felupe.zip"));
    await waitFor(() => expect(store.commands).toEqual(fixture.commands));
    await waitFor(() =>
      expect(solve().title).toContain(
        "Load the model files first and resolve their errors.",
      ),
    );
    // saved without the missing file, with a note
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("status", { name: "Note" }).textContent).toContain(
      "bar.felupe.zip was saved without these mesh files, which are not loaded:specimen.vtu",
    );

    // an archive without a project: its mesh files are imported
    cleanup();
    render(<App store={new ModelStore()} files={meshFiles()} />);
    open(
      new File(
        [await archive([{ name: "specimen.vtu", data: vtu }])],
        "meshes.zip",
      ),
    );
    expect(
      await screen.findByRole("dialog", { name: /Import mesh/ }),
    ).toBeTruthy();
  });

  it("makes a new project an archive with its first mesh file (#150)", async () => {
    const store = new ModelStore();
    render(<App store={store} files={meshFiles()} />);
    const banner = () => screen.getByRole("banner").textContent;
    expect(banner()).toContain("untitled.felupe.json");
    act(() =>
      store.apply({
        type: "add",
        command: {
          command: "mesh.import",
          name: "specimen",
          file: "specimen.vtu",
        } as Command,
      }),
    );
    await waitFor(() => expect(banner()).toContain("untitled.felupe.zip"));
    // a mesh file that is not loaded is listed as missing
    fireEvent.keyDown(window, { key: "S", ctrlKey: true, shiftKey: true });
    const saveAs = screen.getByRole("dialog", { name: "Save project as" });
    expect(within(saveAs).getByLabelText("Mesh files").textContent).toContain(
      "specimen.vtu not loaded",
    );
    expect(within(saveAs).getByRole("note").textContent).toContain(
      "are missing from the archive",
    );
    // without Python, no script
    expect(
      (
        within(saveAs).getByLabelText(
          /Include the Python script/,
        ) as HTMLInputElement
      ).disabled,
    ).toBe(true);
  });

  it("restores the format of the project from the session (#150)", async () => {
    const storage = new IndexedDBSession(new IDBFactory());
    await storage.save({
      project: projectText,
      fileName: "bar.felupe.zip",
      modified: false,
      files: [{ name: "specimen.vtu", data: vtu }],
    });
    const store = new ModelStore();
    const files = meshFiles();
    const download = vi.fn();
    render(
      <App store={store} files={files} session={storage} download={download} />,
    );
    await waitFor(() => expect(store.commands).toEqual(fixture.commands));
    await waitFor(() => expect(files.dataOf("specimen.vtu")).toEqual(vtu));
    expect(screen.getByRole("banner").textContent).toContain("bar.felupe.zip");
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, blob] = download.mock.calls[0] as [string, Blob];
    expect(name).toBe("bar.felupe.zip");
    expect(blob.type).toBe("application/zip");
  });

  it("keeps the model if an archive cannot be opened, and asks first", async () => {
    const store = new ModelStore(fixture as CommandList);
    render(<App store={store} files={meshFiles()} />);
    act(() => store.apply({ type: "remove", name: "job_1" }));
    const changed = store.commands;

    open(new File(["no zip"], "broken.felupe.zip"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "broken.felupe.zip could not be opened.",
    );
    expect(alert.textContent).toContain("This is not a ZIP file");
    const { zipSync } = await import("fflate");
    const text = new TextEncoder().encode(projectText);
    open(
      new File(
        [zipSync({ "a.felupe.json": text, "b.felupe.json": text })],
        "two.zip",
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "more than one project file",
      ),
    );
    expect(store.commands).toBe(changed);

    // unsaved changes: the project is opened after asking
    const zip = await archive(
      [{ name: "specimen.vtu", data: vtu }],
      projectText,
    );
    open(new File([zip], "bar.felupe.zip"));
    let dialog = await screen.findByRole("dialog", { name: "Open project" });
    expect(dialog.textContent).toContain(
      "Opening bar.felupe.zip discards them",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(store.commands).toBe(changed);
    open(new File([zip], "bar.felupe.zip"));
    dialog = await screen.findByRole("dialog", { name: "Open project" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Open" }));
    await waitFor(() => expect(store.commands).toEqual(fixture.commands));
    expect(screen.getByRole("banner").textContent).toContain("bar.felupe.zip");
  });
});

describe("session in the browser", () => {
  const inspector = async (name: string) => ({
    info: { file: name, points: 8, solids: [] },
  });
  const status = () => screen.getByRole("status").textContent ?? "";

  it("restores the last session after a reload", async () => {
    const storage = new IndexedDBSession(new IDBFactory());
    await storage.save({
      project: projectText,
      fileName: "specimen.felupe.json",
      modified: true,
      files: [{ name: "specimen.vtu", data: new Uint8Array([1, 2]) }],
    });
    const store = new ModelStore();
    const files = new MeshFiles(inspector);
    render(<App store={store} files={files} session={storage} />);
    await waitFor(() => expect(store.commands).toEqual(fixture.commands));
    expect(screen.getByRole("banner").textContent).toContain(
      "specimen.felupe.json",
    );
    // the restored project has unsaved changes
    expect(screen.getByLabelText("modified")).toBeTruthy();
    await waitFor(() =>
      expect(files.dataOf("specimen.vtu")).toEqual(new Uint8Array([1, 2])),
    );
    // the status bar mentions only a session that is not kept
    await waitFor(() => expect(status()).not.toContain("Restoring"));
    expect(status()).not.toContain("browser");
  });

  it("keeps the project and its mesh files after changes", async () => {
    const storage = new IndexedDBSession(new IDBFactory());
    const store = new ModelStore();
    const files = new MeshFiles(inspector);
    render(<App store={store} files={files} session={storage} />);
    await files.add("specimen.vtu", new Uint8Array([7]));
    await files.add("unused.vtu", new Uint8Array([8]));
    act(() => store.load(fixture as CommandList));
    await waitFor(
      async () => {
        const kept = await storage.load();
        expect(kept?.files).toEqual([
          { name: "specimen.vtu", data: new Uint8Array([7]) },
        ]);
        expect(JSON.parse(kept!.project).commands).toEqual(fixture.commands);
        // a new project with a mesh file is an archive
        expect(kept?.fileName).toBe("untitled.felupe.zip");
      },
      { timeout: 3000 },
    );
    // a renamed project is kept with its name
    const banner = screen.getByRole("banner");
    fireEvent.click(
      within(banner).getByRole("button", { name: /untitled\.felupe\.zip/ }),
    );
    const name = within(banner).getByLabelText("Project name");
    fireEvent.input(name, { target: { value: "specimen" } });
    fireEvent.submit(name);
    await waitFor(
      async () =>
        expect((await storage.load())?.fileName).toBe("specimen.felupe.zip"),
      { timeout: 3000 },
    );

    // a new project (with a confirmation of the unsaved changes) clears it
    fileMenu("New project");
    const dialog = screen.getByRole("dialog", { name: "New project" });
    expect(dialog.textContent).toContain(
      "discards them, including the copy in this browser",
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "New project" }),
    );
    expect(store.commands).toEqual([]);
    expect(files.names).toEqual([]);
    await waitFor(async () => expect(await storage.load()).toBeUndefined(), {
      timeout: 3000,
    });
  });

  it("reports a storage that does not work", async () => {
    const broken: SessionStorage = {
      load: async () => undefined,
      clear: async () => {
        throw new Error("The storage is blocked.");
      },
      save: async () => {
        throw new Error("The storage is blocked.");
      },
    };
    const store = new ModelStore(fixture as CommandList);
    render(<App store={store} session={broken} />);
    await waitFor(() => expect(status()).toContain("Not stored in browser"), {
      timeout: 3000,
    });
    expect(screen.getByText("Not stored in browser").title).toBe(
      "The storage is blocked.",
    );
    // without changes, a new project needs no confirmation
    fileMenu("New project");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.commands).toEqual([]);
  });
});

describe("the save dialog of the system (#400)", () => {
  /**
   * A fake save dialog: it records its options and the written files, and chooses
   * `next.name`, or *Cancel* without one.
   */
  function fakePicker() {
    const next: { name?: string } = {};
    const written: { name: string; data: FileData }[] = [];
    const picker = vi.fn(
      async (options: PickerOptions): Promise<SaveHandle> => {
        const name = "name" in next ? next.name : options.suggestedName;
        if (name === undefined)
          throw new DOMException("The user aborted a request.", "AbortError");
        return {
          name,
          createWritable: async () => {
            let data: FileData = "";
            return {
              write: async (d: FileData) => void (data = d),
              close: async () => void written.push({ name, data }),
              abort: async () => {},
            };
          },
        };
      },
    );
    return { picker, next, written };
  }

  const banner = () => screen.getByRole("banner");
  const save = () =>
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));

  it("saves a project into the chosen file, then into it again without asking", async () => {
    const store = new ModelStore(fixture as CommandList);
    const download = vi.fn();
    const { picker, next, written } = fakePicker();
    render(<App store={store} download={download} savePicker={picker} />);
    // the first save asks, with the name of today; the chosen name is the project's
    next.name = "spring.felupe.json";
    save();
    await waitFor(() => expect(written).toHaveLength(1));
    expect(picker).toHaveBeenCalledWith({
      suggestedName: "untitled.felupe.json",
      id: "felupe-studio-projects",
      types: [
        {
          description: "Project file",
          accept: { "application/json": [".felupe.json"] },
        },
      ],
    });
    expect(written[0].name).toBe("spring.felupe.json");
    expect(JSON.parse(written[0].data as string).commands).toEqual(
      store.commands,
    );
    expect(banner().textContent).toContain("spring.felupe.json");
    expect(screen.queryByLabelText("modified")).toBeNull();
    // a change, saved into the same file without the dialog (Ctrl+S)
    act(() => store.apply({ type: "remove", name: "job_1" }));
    expect(screen.getByLabelText("modified")).toBeTruthy();
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    await waitFor(() => expect(written).toHaveLength(2));
    expect(picker).toHaveBeenCalledTimes(1);
    expect(written[1].name).toBe("spring.felupe.json");
    expect(written[1].data).not.toContain("job_1");
    expect(screen.queryByLabelText("modified")).toBeNull();
    // a renamed project asks again, with its new name
    fireEvent.click(within(banner()).getByRole("button", { name: /spring/ }));
    const field = within(banner()).getByLabelText("Project name");
    fireEvent.input(field, { target: { value: "bar" } });
    fireEvent.submit(field);
    delete next.name;
    save();
    await waitFor(() => expect(written).toHaveLength(3));
    expect(picker).toHaveBeenCalledTimes(2);
    expect(picker.mock.calls[1][0].suggestedName).toBe("bar.felupe.json");
    // Save project as… asks every time
    fileMenu(/Save project as/);
    const saveAs = screen.getByRole("dialog", { name: "Save project as" });
    expect(saveAs.textContent).toContain(
      "Suggested in the save dialog: bar.felupe.json",
    );
    fireEvent.click(within(saveAs).getByRole("button", { name: "Save…" }));
    await waitFor(() => expect(written).toHaveLength(4));
    expect(picker).toHaveBeenCalledTimes(3);
    // a new project asks again
    fileMenu("New project");
    save();
    await waitFor(() => expect(picker).toHaveBeenCalledTimes(4));
    expect(picker.mock.calls[3][0].suggestedName).toBe("untitled.felupe.json");
    expect(download).not.toHaveBeenCalled();
  });

  it("saves nothing and shows no error after Cancel", async () => {
    const store = new ModelStore(fixture as CommandList);
    const { picker, next, written } = fakePicker();
    render(<App store={store} download={vi.fn()} savePicker={picker} />);
    act(() => store.apply({ type: "remove", name: "job_1" }));
    next.name = undefined;
    save();
    await waitFor(() => expect(picker).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(written).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(banner().textContent).toContain("untitled.felupe.json");
    expect(screen.getByLabelText("modified")).toBeTruthy();
  });

  it("asks again after a reload", async () => {
    const store = new ModelStore(fixture as CommandList);
    const first = fakePicker();
    const { unmount } = render(
      <App store={store} download={vi.fn()} savePicker={first.picker} />,
    );
    save();
    await waitFor(() => expect(first.written).toHaveLength(1));
    unmount();
    // the file is kept in memory only
    const second = fakePicker();
    render(<App store={store} download={vi.fn()} savePicker={second.picker} />);
    save();
    await waitFor(() => expect(second.written).toHaveLength(1));
    expect(second.picker).toHaveBeenCalledTimes(1);
  });

  it("does not write an archive whose script fails", async () => {
    const store = new ModelStore(fixture as CommandList);
    const script = vi.fn(async () => {
      throw new Error("SyntaxError: invalid syntax");
    });
    const { picker, written } = fakePicker();
    render(
      <App
        store={store}
        download={vi.fn()}
        savePicker={picker}
        client={client(Promise.resolve(readyValue), { script })}
      />,
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("ready"),
    );
    fileMenu(/Save project as/);
    const saveAs = screen.getByRole("dialog", { name: "Save project as" });
    fireEvent.click(within(saveAs).getByLabelText(/Project archive/));
    fireEvent.click(within(saveAs).getByLabelText(/Include the Python script/));
    fireEvent.click(within(saveAs).getByRole("button", { name: "Save…" }));
    // the dialog first, as it needs the click; then the script, which fails
    await waitFor(() => expect(script).toHaveBeenCalledTimes(1));
    expect(picker.mock.invocationCallOrder[0]).toBeLessThan(
      script.mock.invocationCallOrder[0],
    );
    expect(picker.mock.calls[0][0].suggestedName).toBe("untitled.felupe.zip");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "The script could not be made; the project was not saved.",
    );
    expect(written).toEqual([]);
    expect(banner().textContent).toContain("untitled.felupe.json");
  });

  it("downloads where the browser refuses the dialog (#439)", async () => {
    const store = new ModelStore(fixture as CommandList);
    const download = vi.fn();
    // e.g. the site setting File editing of Chrome or Edge is Block
    const picker = vi.fn(async (): Promise<SaveHandle> => {
      throw new DOMException(
        "The request is not allowed by the user agent or the platform in the current context.",
        "NotAllowedError",
      );
    });
    render(<App store={store} download={download} savePicker={picker} />);
    const hint = () => {
      fireEvent.click(screen.getByRole("button", { name: "File" }));
      // the hint of the item, its tooltip
      const text = within(screen.getByRole("menu", { name: "File" }))
        .getByRole("menuitem", { name: /^Save project(?! as)/ })
        .getAttribute("title")!;
      fireEvent.keyDown(screen.getByRole("menu", { name: "File" }), {
        key: "Escape",
      });
      return text;
    };
    expect(hint()).toContain("In the save dialog");
    save();
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0][0]).toBe("untitled.felupe.json");
    // a note, not an error, and the project is saved
    const note = screen.getByRole("status", { name: "Note" });
    expect(note.textContent).toContain(
      "This browser does not allow choosing a save location, so files are downloaded.",
    );
    expect(note.textContent).toContain("site setting File editing");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByLabelText("modified")).toBeNull();
    // the next saves download without the dialog, and say so
    expect(hint()).toContain("As a download");
    act(() => store.apply({ type: "remove", name: "job_1" }));
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
    expect(picker).toHaveBeenCalledTimes(1);
    fileMenu(/Save project as/);
    const saveAs = screen.getByRole("dialog", { name: "Save project as" });
    expect(saveAs.textContent).toContain("Saved as untitled.felupe.json");
    expect(within(saveAs).getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("names the file that a save writes into again (#439)", async () => {
    const store = new ModelStore(fixture as CommandList);
    const { picker, next, written } = fakePicker();
    render(<App store={store} download={vi.fn()} savePicker={picker} />);
    next.name = "spring.felupe.json";
    save();
    await waitFor(() => expect(written).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "File" }));
    expect(
      within(screen.getByRole("menu", { name: "File" }))
        .getByRole("menuitem", { name: /^Save project(?! as)/ })
        .getAttribute("title"),
    ).toBe("To spring.felupe.json, the file of the last save");
  });

  it("asks for an export with the folder of the exports", async () => {
    const store = new ModelStore(fixture as CommandList);
    const script = vi.fn(async () => "import felupe as fem\n");
    const { picker, written } = fakePicker();
    render(
      <App
        store={store}
        download={vi.fn()}
        savePicker={picker}
        client={client(Promise.resolve(readyValue), { script })}
      />,
    );
    const item = () =>
      within(screen.getByRole("menu", { name: "Export" })).getByRole(
        "menuitem",
        { name: /Python script/ },
      );
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() =>
      expect(item().getAttribute("aria-disabled")).toBeNull(),
    );
    fireEvent.click(item());
    await waitFor(() => expect(written).toHaveLength(1));
    expect(picker).toHaveBeenCalledWith({
      suggestedName: "untitled.py",
      id: "felupe-studio-exports",
      types: [
        { description: "Python script", accept: { "text/x-python": [".py"] } },
      ],
    });
    expect(written[0]).toEqual({
      name: "untitled.py",
      data: "import felupe as fem\n",
    });
    // an export is not the file of the project
    expect(banner().textContent).toContain("untitled.felupe.json");
  });
});
