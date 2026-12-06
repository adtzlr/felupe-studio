// @vitest-environment happy-dom
// The app of a brand (ADR 0020): its name, its links, its welcome text and its
// units, read from the JSON block of the page; based on FElupe Studio.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/preact";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Brand } from "../brand";
import { ModelStore } from "../core/store";

const acme: Brand = {
  brand_version: 1,
  name: "ACME FEM",
  short_name: "ACME",
  logo: "brand/logo.svg",
  storage: "acme",
  welcome: "Simulate the rubber parts of ACME.",
  links: {
    help: "https://fem.acme.example/help",
    issues: "mailto:fem@acme.example",
    source: "https://gitlab.acme.example/fem/brand",
  },
  defaults: { units: { length: "mm", force: "N" } },
};

beforeEach(() => {
  // the JSON block that the build writes into index.html
  const block = document.createElement("script");
  block.type = "application/json";
  block.id = "brand";
  block.textContent = JSON.stringify(acme);
  document.head.append(block);
  vi.resetModules();
});

afterEach(() => {
  cleanup();
  document.getElementById("brand")?.remove();
  vi.resetModules();
});

/** The modules of the app with the brand of the page. */
async function app() {
  return {
    App: (await import("./App")).App,
    form: await import("../core/form"),
    project: await import("../core/project"),
    brand: await import("../brand"),
  };
}

const list = (async (url: string | URL | Request) =>
  String(url).endsWith("samples/index.json")
    ? new Response("[]")
    : new Response("", { status: 404 })) as typeof fetch;

describe("the app of a brand (ADR 0020)", () => {
  it("has the name, the links and the welcome text of the brand", async () => {
    const { App } = await app();
    render(<App store={new ModelStore()} fetchSample={list} />);
    const welcome = screen.getByRole("region", { name: "Welcome to ACME FEM" });
    expect(welcome.textContent).toContain(
      "Simulate the rubber parts of ACME. Python runs here in the browser",
    );
    expect(
      within(welcome).getByRole("link", { name: "User guide" }),
    ).toHaveProperty("href", "https://fem.acme.example/help");
    // a brand without a tutorial and a command reference has no links to them
    expect(
      within(welcome).queryByRole("link", { name: "Tutorial" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    const help = screen.getByRole("menu", { name: "Help" });
    const items = within(help)
      .getAllByRole("menuitem")
      .map((item) => item.querySelector(".menu-label")?.textContent);
    expect(items).not.toContain("Command reference");
    expect(items).toContain("About ACME FEM");

    fireEvent.click(screen.getByRole("menuitem", { name: "About ACME FEM" }));
    const about = screen.getByRole("dialog", { name: "ACME FEM" });
    // based on FElupe Studio, with its license; the source of the brand
    expect(about.textContent).toContain(
      `Based on FElupe Studio ${__APP_VERSION__}.`,
    );
    expect(
      within(about).getByRole("link", { name: "FElupe Studio" }),
    ).toHaveProperty("href", "https://github.com/adtzlr/felupe-studio");
    expect(
      within(about).getByRole("link", { name: "Source code" }),
    ).toHaveProperty("href", "https://gitlab.acme.example/fem/brand");
    expect(
      within(about).getByRole("link", { name: "GPL-3.0-or-later" }),
    ).toBeTruthy();
  });

  it("keeps its data apart from other brands on one origin", async () => {
    const brand = await import("../brand");
    expect(brand.storageKey("curve")).toBe("acme.curve");
    expect(brand.bytecodeCache()).toBe("/acme-pycache");
    expect((await import("../worker/local")).TOKEN_KEY).toBe("acme.token");
    const { workerUrl } = await import("../service-worker");
    expect(workerUrl("https://fem.acme.example/app/")).toBe(
      "https://fem.acme.example/app/sw.js?storage=acme",
    );
    // the session of the brand in IndexedDB
    const { IndexedDBSession } = await import("../core/session");
    const factory = new IDBFactory();
    const open = vi.spyOn(factory, "open");
    await new IndexedDBSession(factory).load();
    expect(open).toHaveBeenCalledWith("acme", 1);
  });

  it("keeps the theme with the storage prefix of the brand (#375)", async () => {
    const { App } = await app();
    render(<App store={new ModelStore()} fetchSample={list} />);
    fireEvent.click(screen.getByRole("button", { name: "Theme" }));
    fireEvent.click(
      within(screen.getByRole("menu", { name: "Theme" })).getByRole(
        "menuitemradio",
        { name: /^Light/ },
      ),
    );
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("acme.theme")).toBe("light");
    expect(localStorage.getItem("felupe-studio.theme")).toBeNull();
    localStorage.removeItem("acme.theme");
    delete document.documentElement.dataset.theme;
  });

  it("starts in the theme of the brand without a choice (#375)", async () => {
    document.getElementById("brand")!.textContent = JSON.stringify({
      ...acme,
      defaults: { ...acme.defaults, theme: "light" },
    });
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.append(meta);
    const { App } = await app();
    render(<App store={new ModelStore()} fetchSample={list} />);
    expect(document.documentElement.dataset.theme).toBe("light");
    // the bar of the light theme, also of the browser
    expect(meta.content).toBe("#e9ecf1");
    fireEvent.click(screen.getByRole("button", { name: "Theme" }));
    const choice = within(
      screen.getByRole("menu", { name: "Theme" }),
    ).getByRole("menuitemradio", { name: /^Light/ });
    expect(choice.getAttribute("aria-checked")).toBe("true");
    // a choice replaces it
    fireEvent.click(
      within(screen.getByRole("menu", { name: "Theme" })).getByRole(
        "menuitemradio",
        { name: /^Dark/ },
      ),
    );
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(meta.content).toBe("#171a21");
    expect(localStorage.getItem("acme.theme")).toBe("dark");
    localStorage.removeItem("acme.theme");
    delete document.documentElement.dataset.theme;
    meta.remove();
  });

  it("starts the contours in the color map of the brand (#596)", async () => {
    document.getElementById("brand")!.textContent = JSON.stringify({
      ...acme,
      defaults: { ...acme.defaults, colormap: "viridis" },
    });
    const contour = await import("../core/contour");
    const { ContourSettings } = await import("./ContourSettings");
    const defaults = { ...contour.DEFAULT_CONTOUR, map: "viridis" };
    expect(contour.defaultContour()).toEqual(defaults);
    // without a choice in the browser, and for a stored value that is no color map
    expect(contour.loadContour()).toEqual(defaults);
    localStorage.setItem("acme.contour", '{"map": "jet", "bands": 8}');
    expect(contour.loadContour()).toEqual({ ...defaults, bands: 8 });
    // a choice replaces it
    localStorage.setItem("acme.contour", '{"map": "turbo"}');
    expect(contour.loadContour().map).toBe("turbo");
    localStorage.removeItem("acme.contour");

    // Defaults takes the color map of the brand
    const onChange = vi.fn();
    render(
      <ContourSettings
        settings={{ ...defaults, map: "coolwarm" }}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Contour settings" }));
    const dialog = screen.getByRole("dialog", { name: "Contour settings" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Defaults" }));
    expect(onChange).toHaveBeenLastCalledWith(defaults);
  });

  it("keeps turbo without a color map of the brand (#596)", async () => {
    const contour = await import("../core/contour");
    expect(contour.defaultContour()).toBe(contour.DEFAULT_CONTOUR);
    expect(contour.DEFAULT_CONTOUR.map).toBe("turbo");
  });

  it("loads Pyodide of the CDN, or its own copy (ADR 0020)", async () => {
    const { pyodideUrl } = await import("../pyodide");
    const base = "https://fem.acme.example/app/";
    expect(pyodideUrl("314.0.7", base)).toBe(
      "https://cdn.jsdelivr.net/pyodide/v314.0.7/full/",
    );
    document.getElementById("brand")!.textContent = JSON.stringify({
      ...acme,
      pyodide: "self-hosted",
    });
    expect(pyodideUrl("314.0.7", base)).toBe(
      "https://fem.acme.example/app/pyodide/v314.0.7/",
    );
  });

  it("gives new model settings its units", async () => {
    const { form } = await app();
    const draft = form.initialDraft("model.settings", {
      commands: [],
    } as unknown as Parameters<typeof form.initialDraft>[1]);
    expect(draft.units).toEqual({ length: "mm", force: "N" });
  });

  it("names itself in the messages of a project of a newer version", async () => {
    const { project, brand } = await app();
    expect(brand.appName()).toBe("ACME FEM");
    expect(project.newerMessage(["`mesh.circle`"], "0.8.0")).toContain(
      "which ACME FEM 0.8.0 does not know",
    );
  });
});

describe("the default brand", () => {
  it("is FElupe Studio without a based on", async () => {
    document.getElementById("brand")?.remove();
    const { App } = await app();
    render(<App store={new ModelStore()} fetchSample={list} />);
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    fireEvent.click(
      screen.getByRole("menuitem", { name: "About FElupe Studio" }),
    );
    const about = screen.getByRole("dialog", { name: "FElupe Studio" });
    expect(about.textContent).not.toContain("Based on");
  });
});
