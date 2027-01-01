// The brand of the app (ADR 0020): its name, links, welcome text and defaults. The
// build writes it into index.html as a JSON block; tests in Node take `__BRAND__`.
//
// The upstream project, its license and the header of the script are not part of a
// brand (app.ts).

export interface Brand {
  brand_version: 1;
  name: string;
  short_name: string;
  /**
   * The command of the wheel of the brand beside `felupe-studio`, e.g.
   * `example-lab-fem`; the app does not use it.
   */
  command?: string;
  /** The logo (SVG): in brand.json relative to the brand folder, in the page its URL. */
  logo: string;
  /** The icons of the manifest (PNG of 192 and 512 px); the build copies them. */
  icons?: { "192": string; "512": string };
  /** The prefix of the browser storage, e.g. `felupe-studio` (see storageKey). */
  storage: string;
  /** The accent color of the dark theme, `#rrggbb` (the build sets the variables). */
  accent?: string;
  /**
   * The accent color of the light theme, `#rrggbb`; without it, a darker shade
   * of `accent` with a contrast of 4.5:1 on the light surfaces.
   */
  accent_light?: string;
  /** The text below the title of the welcome panel, also the description of the page. */
  welcome?: string;
  /** Whether search engines may list the page; they may by default. */
  indexed?: boolean;
  links: {
    help: string;
    documentation?: string;
    tutorial?: string;
    issues: string;
    source: string;
  };
  /** The folder of the samples, relative to the brand folder (the build reads it). */
  samples?: string;
  /** Pyodide from the CDN (the default), or copied into the build (src/pyodide.ts). */
  pyodide?: "cdn" | "self-hosted";
  defaults?: {
    /** The units of the model settings of a new model. */
    units?: { length: "mm" | "m"; force: "N" | "kN" };
    /** The theme without a stored choice; FElupe Studio is dark. */
    theme?: "dark" | "light" | "system";
    /** The color map of the contours without a stored choice; turbo. */
    colormap?: "turbo" | "viridis" | "coolwarm" | "grayscale";
  };
}

/** The name of the upstream project, which a brand is based on. */
export const UPSTREAM = "FElupe Studio";

/**
 * The brand of the page (its JSON block), else of the build; undefined where
 * neither is, e.g. in the config of Vite.
 */
export function currentBrand(): Brand | undefined {
  const block =
    typeof document === "undefined" ? null : document.getElementById("brand");
  if (block?.textContent) return JSON.parse(block.textContent) as Brand;
  return typeof __BRAND__ === "object" ? __BRAND__ : undefined;
}

/** The name of the app: of its brand, else of FElupe Studio (the config of Vite). */
export const appName = (): string => currentBrand()?.name ?? UPSTREAM;

/** The storage prefix of FElupe Studio, with the names of the storage of today. */
export const UPSTREAM_STORAGE = "felupe-studio";

/**
 * The prefix of the browser storage of the app (ADR 0020): of its brand, so that two
 * brands on one origin keep their data apart.
 */
export const storagePrefix = (): string =>
  currentBrand()?.storage ?? UPSTREAM_STORAGE;

/** A key of localStorage or sessionStorage, e.g. `felupe-studio.curve`. */
export const storageKey = (name: string): string =>
  `${storagePrefix()}.${name}`;

/**
 * The folder of the bytecode cache in IndexedDB (ADR 0017): `/pycache` of FElupe
 * Studio, `/<prefix>-pycache` of another brand.
 */
export function bytecodeCache(prefix = storagePrefix()): string {
  return prefix === UPSTREAM_STORAGE ? "/pycache" : `/${prefix}-pycache`;
}
