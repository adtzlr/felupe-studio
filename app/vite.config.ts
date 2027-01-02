import { defineConfig } from "vitest/config";
import pkg from "./package.json" with { type: "json" };
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { brand, brandOptions, pageBrand } from "./src/vite/brand";
import { pyodide } from "./src/vite/pyodide";
import { samples } from "./src/vite/samples";
import { wheelFile } from "./scripts/wheels.js";

// wheels served from public/wheels, pure-Python or of a tag (felupe-faer for
// WebAssembly); the versions of FElupe, felupe-contact and felupe-faer must
// match FELUPE_VERSION, FELUPE_CONTACT_VERSION and FELUPE_FAER_VERSION in
// .github/workflows/ci.yml
const wheel = (name: string, w: Wheel) =>
  `wheels/${wheelFile(name, w.version, w.tag)}`;
type Wheel = { version: string; lazy?: boolean; tag?: string };
const entries = Object.entries(pkg.config.wheels as Record<string, Wheel>);
// loaded at startup, and loaded when needed (tensortrax for its material models,
// felupe-contact for the contact between bodies)
const WHEELS = entries
  .filter(([, w]) => !w.lazy)
  .map(([name, w]) => wheel(name, w));
const LAZY_WHEELS = Object.fromEntries(
  entries.filter(([, w]) => w.lazy).map(([name, w]) => [name, wheel(name, w)]),
);
const FELUPE_VERSION = pkg.config.wheels.felupe.version;

// the brand of the build (ADR 0020): BRAND_DIR, else app/brand (FElupe Studio)
const ROOT = fileURLToPath(new URL(".", import.meta.url));
const BRAND = brandOptions(process.env, ROOT);
const PYODIDE_VERSION = pkg.devDependencies.pyodide;

// the build, e.g. the commit on GitHub Pages; written to version.json, so that an
// open app finds out about a newer deployment
const BUILD_ID =
  process.env.GITHUB_SHA?.slice(0, 12) ?? new Date().toISOString();

const FONT = "@fontsource-variable/ibm-plex-sans";

export default defineConfig({
  // Relative base: works on GitHub Pages below /felupe-studio/ and locally
  base: "./",
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    // shown with the version, set for the page of main only (pages.yml)
    __APP_COMMIT__: JSON.stringify(process.env.APP_COMMIT ?? ""),
    __PYODIDE_VERSION__: JSON.stringify(PYODIDE_VERSION),
    __FELUPE_VERSION__: JSON.stringify(FELUPE_VERSION),
    __WHEELS__: JSON.stringify(WHEELS),
    __LAZY_WHEELS__: JSON.stringify(LAZY_WHEELS),
    __BUILD_ID__: JSON.stringify(BUILD_ID),
    __BRAND__: JSON.stringify(pageBrand(BRAND.brand)),
  },
  plugins: [
    // the brand in the pages (ADR 0020), and its samples or SAMPLES_DIR
    brand(BRAND),
    samples(BRAND.samples),
    // Pyodide of the CDN, or copied into the build (ADR 0020)
    pyodide({
      source: BRAND.brand.pyodide ?? "cdn",
      version: PYODIDE_VERSION,
      dir: `${ROOT}node_modules/pyodide`,
      cache: `${ROOT}node_modules/.cache/pyodide`,
    }),
    {
      name: "version-file",
      apply: "build",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "version.json",
          source: JSON.stringify({ build: BUILD_ID }) + "\n",
        });
      },
    },
    {
      name: "font-license",
      apply: "build",
      generateBundle() {
        // the license of the fonts has to be distributed with them
        this.emitFile({
          type: "asset",
          fileName: "assets/ibm-plex-LICENSE.txt",
          source: readFileSync(`${ROOT}node_modules/${FONT}/LICENSE`),
        });
      },
    },
  ],
  build: {
    rollupOptions: {
      input: {
        main: "index.html",
        spike: "spike.html",
      },
    },
  },
  worker: {
    format: "es",
  },
  server: {
    // the worker imports Python sources from ../python
    fs: { allow: [".."] },
  },
  test: {
    environment: "node",
  },
});
