// The styles use the design tokens of the :root block only (#125), with a light
// value of every color in the block of the light theme (#375). The colors of the
// view (`VIEW_COLORS`) are checked against the background of the view of each theme.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { THEME_COLORS } from "../core/theme";
import { VIEW_COLORS } from "../viewer/palette";
import { accentTokens, lightAccent, UPSTREAM_ACCENTS } from "../vite/brand";

// read as a file: CSS modules are empty in the tests
const source = readFileSync(new URL("./shell.css", import.meta.url), "utf-8");
const css = source.replace(/\/\*[\s\S]*?\*\//g, "");

/** A block of tokens: where it is in the stylesheet, and its tokens. */
function block(selector: string) {
  const start = css.indexOf(`${selector} {`);
  const end = css.indexOf("}", start) + 1;
  const tokens = new Map(
    [...css.slice(start, end).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(
      (m): [string, string] => [m[1], m[2].trim()],
    ),
  );
  return { start, end, tokens };
}

const dark = block(":root");
const light = block(':root[data-theme="light"]');
const rest =
  css.slice(0, dark.start) +
  css.slice(dark.end, light.start) +
  css.slice(light.end);

const defined = new Set(dark.tokens.keys());
const used = new Set([...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]));

/** The values of a property outside the token blocks. */
function values(property: string): string[] {
  const pattern = new RegExp(`(?:^|[\\s;{])${property}:\\s*([^;]+);`, "g");
  return [...rest.matchAll(pattern)].map((m) => m[1].trim());
}

const COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(/;

type Rgba = [number, number, number, number];

/** The channels of a color of a token: #rrggbb or rgba(). */
function rgba(value: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex)
    return [0, 2, 4]
      .map((i) => parseInt(hex[1].slice(i, i + 2), 16))
      .concat(1) as Rgba;
  const parts = /^rgba?\(([^)]*)\)$/.exec(value);
  if (!parts) throw new Error(`no color: ${value}`);
  const [r, g, b, a = 1] = parts[1].split(",").map(Number);
  return [r, g, b, a];
}

/** A color over an opaque one. */
const over = (top: Rgba, below: Rgba): Rgba => [
  ...([0, 1, 2].map((i) => top[i] * top[3] + below[i] * (1 - top[3])) as [
    number,
    number,
    number,
  ]),
  1,
];

/** The relative luminance (WCAG 2). */
function luminance([r, g, b]: Rgba): number {
  const linear = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The contrast ratio of two opaque colors (WCAG 2). */
function contrast(a: Rgba, b: Rgba): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const THEMES = {
  dark: dark.tokens,
  light: new Map([...dark.tokens, ...light.tokens]),
};

/** The opaque surfaces of the app. */
const SURFACES = [
  "bar",
  "bg",
  "surface",
  "raised",
  "view",
  "hover",
  "selected",
  "active",
];

/** The contrast of the text and the markers of the tokens of a theme (WCAG AA). */
function expectContrast(tokens: ReadonlyMap<string, string>) {
  const color = (name: string) => rgba(tokens.get(`--color-${name}`)!);
  const pairs: [string, Rgba, string, Rgba][] = [];
  const add = (texts: string[], surfaces: [string, Rgba][]) => {
    for (const text of texts)
      for (const [name, surface] of surfaces)
        pairs.push([text, color(text), name, surface]);
  };
  const opaque = (names: string[]): [string, Rgba][] =>
    names.map((name) => [name, color(name)]);
  // the texts of the app on its surfaces, and over the viewport
  const panel = over(color("overlay"), color("view"));
  add(
    ["text", "text-secondary", "text-muted", "accent", "warning", "error"],
    [...opaque(SURFACES), ["overlay", panel]],
  );
  add(
    ["accent"],
    [["accent-soft", over(color("accent-soft"), color("surface"))]],
  );
  add(["on-accent"], opaque(["accent", "accent-hover"]));
  add(["text", "error"], opaque(["error-surface"]));
  add(["text"], opaque(["info-surface"]));
  // the script view (#130): its lines on the bar, hovered and selected
  const code = [...tokens.keys()]
    .filter((name) => name.startsWith("--color-code-"))
    .map((name) => name.slice("--color-".length));
  expect(code).toHaveLength(6);
  add(
    [...code, "text", "text-muted"],
    [
      ...opaque(["bar", "hover"]),
      ["selected line", over(color("accent-soft"), color("bar"))],
    ],
  );
  const low = pairs
    .map(([text, t, surface, s]) => [text, surface, contrast(t, s)] as const)
    .filter(([, , ratio]) => ratio < 4.5);
  expect(low).toEqual([]);
  // the markers of the minimum and the maximum (#140) on the view, as graphics
  // and the lines of the load cases of the curves of a material (#644)
  for (const series of ["series-ux", "series-ps", "series-bx"])
    for (const surface of ["bar", "surface"])
      expect(contrast(color(series), color(surface))).toBeGreaterThanOrEqual(3);
  for (const marker of ["min", "max"])
    for (const surface of [color("view"), panel])
      expect(contrast(color(marker), surface)).toBeGreaterThanOrEqual(3);
}

describe("design tokens", () => {
  it("has no colors outside the token blocks", () => {
    expect(rest.length).toBeGreaterThan(10000);
    expect(rest.match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull();
    expect(rest.match(/\brgba?\(/g)).toBeNull();
  });

  it("uses tokens for type, shapes, depth and stacking", () => {
    for (const v of values("font-size"))
      expect(v).toMatch(/^var\(--text-[\w-]+\)$|em$/);
    for (const v of values("font-weight")) expect(v).toMatch(/^var\(--weight-/);
    for (const v of values("border-radius"))
      expect(v).toMatch(/^var\(--radius-|^50%$/);
    for (const v of values("box-shadow"))
      expect(v).toMatch(/^(var\(--[\w-]+\)|none)$/);
    for (const v of values("z-index")) expect(v).toMatch(/^var\(--z-/);
  });

  it("has a type scale of four steps (#536)", () => {
    const sizes = [...dark.tokens]
      .filter(([name]) => name.startsWith("--text-"))
      .map(([name, value]) => [name, value]);
    expect(sizes).toEqual([
      ["--text-sm", "11px"],
      ["--text-md", "13px"],
      ["--text-lg", "15px"],
      ["--text-xl", "18px"],
      ["--text-input", "16px"],
    ]);
    // 16 px is for the fields of a touch screen only
    expect(css.match(/var\(--text-input\)/g)).toHaveLength(1);
    expect(css).toMatch(
      /@media \(pointer: coarse\) \{[^}]*select[^}]*var\(--text-input\)/,
    );
  });

  it("uses the spacing scale for gaps, margins and paddings", () => {
    const properties = ["gap", "margin", "padding"].flatMap((p) => [
      p,
      ...["top", "right", "bottom", "left"].map((side) => `${p}-${side}`),
    ]);
    // a hairline, a negative offset or a relative length is fine, and so is a
    // safe area of a phone (#378)
    const length =
      /^(0|auto|1px|-\d+px|\d+(vh|vw|%)|var\(--space-\d+\)|var\(--safe-(top|right|bottom|left)\))$/;
    for (const property of properties) {
      for (const value of values(property)) {
        // the parts of the value, split at the spaces outside of parentheses
        const parts = value.match(
          /(?:[^\s(]+|\([^()]*(?:\([^()]*\)[^()]*)*\))+/g,
        );
        for (const part of parts ?? []) {
          // a sum or a maximum of them, e.g. a padding and a safe area
          const combined = /^(?:calc|max)\((.*)\)$/.exec(part);
          for (const term of combined
            ? combined[1].split(/\s*[+,]\s*/)
            : [part])
            expect(term).toMatch(length);
        }
      }
    }
  });

  it("has a light value of every color of the dark theme (#375)", () => {
    const colors = [...dark.tokens]
      .filter(([, value]) => COLOR.test(value))
      .map(([name]) => name);
    expect(colors.length).toBeGreaterThan(30);
    expect([...light.tokens.keys()].sort()).toEqual(colors.sort());
    expect(css.slice(light.start, light.end)).toContain("color-scheme: light;");
  });

  it.each(Object.entries(THEMES))(
    "keeps the contrast of the text in the %s theme (WCAG AA)",
    (_, tokens) => expectContrast(tokens),
  );

  // the accent of a brand in the light theme: as it is, or a darker shade (#375)
  it.each(["#ffcc00", "#f08c3a", "#5aa9ff", "#22c55e", "#0b3d91", "#e66767"])(
    "keeps the contrast of the text with the accent %s of a brand in the light theme",
    (accent) =>
      expectContrast(
        new Map([
          ...THEMES.light,
          ...Object.entries(accentTokens(lightAccent(accent), "light")),
        ]),
      ),
  );

  it.each(Object.entries(THEMES))(
    "has the accent of FElupe Studio for the accents of brands in the %s theme",
    (theme, tokens) => {
      const { accent } = UPSTREAM_ACCENTS[theme as keyof typeof THEMES];
      const brand = accentTokens(accent, theme as keyof typeof THEMES);
      expect(tokens.get("--color-accent")).toBe(accent);
      expect(tokens.get("--color-accent-soft")).toBe(
        brand["--color-accent-soft"],
      );
    },
  );

  it.each(Object.entries(THEMES))(
    "has the theme colors of the page of the %s theme (#375)",
    (theme, tokens) => {
      expect(THEME_COLORS[theme as keyof typeof THEME_COLORS]).toEqual({
        bar: tokens.get("--color-bar"),
        background: tokens.get("--color-bg"),
      });
    },
  );

  it.each(Object.entries(THEMES))(
    "keeps the colors of the view apart from its background in the %s theme (#375)",
    (theme, tokens) => {
      const colors = VIEW_COLORS[theme as keyof typeof VIEW_COLORS];
      const view = rgba(tokens.get("--color-view")!);
      // drawn on the background: at least 3:1, like other graphics (WCAG 1.4.11);
      // the ghost of results is translucent and faint by design
      const drawn = {
        highlight: colors.highlight,
        marker: colors.marker,
        force: colors.force,
        control: colors.control,
        rigid: colors.rigid,
        other: colors.other,
        construction: colors.construction,
        ...colors.extremes,
      };
      const low = Object.entries(drawn)
        .map(([name, value]) => [name, contrast(rgba(value), view)] as const)
        .filter(([, ratio]) => ratio < 3);
      expect(low).toEqual([]);
      // the markers of the extremes in the colors of their labels (#140)
      expect(colors.extremes).toEqual({
        min: tokens.get("--color-min"),
        max: tokens.get("--color-max"),
      });
    },
  );

  it("defines every token that is used, and uses every token", () => {
    const external = [...used].filter((name) => name.startsWith("--fv-"));
    expect([...used].filter((name) => !defined.has(name))).toEqual(external);
    expect([...defined].filter((name) => !used.has(name))).toEqual([]);
  });
});

/** The declarations of the rule of a selector of its own. */
function rule(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  return start < 0 ? "" : css.slice(start, css.indexOf("}", start));
}

describe("tabular figures (#522)", () => {
  // numbers in columns, or numbers that change in place, keep their width
  it.each([
    ".tree-detail",
    ".tree-issue",
    ".status",
    ".substep",
    ".live-status",
    ".probe-tooltip",
    ".points-card table",
    ".curve-table table",
    ".derived-value",
    ".job-panel .job-line",
    ".readout output",
  ])("sets digits of equal width in %s", (selector) => {
    expect(rule(selector)).toMatch(/font-variant-numeric:\s*tabular-nums;/);
  });
});

describe("the rows of the browser (#524)", () => {
  it("has the detail in a column at the right edge, cut at its end", () => {
    // the width of the tree is the measure of the column, the same for all levels
    expect(rule(".tree")).toMatch(/container-type:\s*inline-size;/);
    const detail = rule(".tree-detail");
    expect(detail).toMatch(/margin-left:\s*auto;/);
    expect(detail).toMatch(/max-width:\s*\d+cqi;/);
    expect(detail).toMatch(/text-align:\s*right;/);
    expect(detail).toMatch(/text-overflow:\s*ellipsis;/);
    // the name first, cut only when it is long
    const label = rule(".tree-label");
    expect(label).toMatch(/flex:\s*0 0 auto;/);
    expect(label).toMatch(/max-width:\s*\d+cqi;/);
    expect(label).toMatch(/text-overflow:\s*ellipsis;/);
  });

  it("shows the eye of a shown object on hover on the desktop only", () => {
    const start = css.indexOf("@media (hover: hover) {");
    expect(start).toBeGreaterThan(0);
    const block = css.slice(start, css.indexOf("\n}", start));
    // of an object (.item), not of a group, and not a crossed eye (aria-pressed false)
    expect(block.replace(/\s+/g, " ")).toContain(
      '.tree-row.item:not(:hover, :focus-visible, .selected) .tree-eye[aria-pressed="true"] { visibility: hidden; }',
    );
  });
});

describe("the head of the properties (#525)", () => {
  it("puts the command quiet at the right edge, not as a second title", () => {
    const code = rule(".properties-head code");
    expect(code).toMatch(/margin-left:\s*auto;/);
    expect(code).toMatch(/font-size:\s*var\(--text-sm\);/);
  });
});

describe("the workspaces as a segmented control (#528)", () => {
  it("puts the workspaces in one frame before the tabs, the commands below", () => {
    const ribbon = rule(".ribbon");
    expect(ribbon).toMatch(/display:\s*grid;/);
    expect(ribbon).toMatch(/grid-template-columns:\s*auto minmax\(0, 1fr\);/);
    expect(rule(".ribbon-tabs")).toMatch(/display:\s*contents;/);
    expect(rule(".ribbon-panel")).toMatch(/grid-column:\s*1 \/ -1;/);
    // one surface without a frame (#532), and a separator before the tabs
    expect(rule(".workspace")).not.toMatch(/border:/);
    expect(rule(".workspace")).toMatch(/background:\s*var\(--color-surface\);/);
    expect(rule(".segment")).toMatch(/border:\s*none;/);
    expect(rule(".ribbon-tablist")).toMatch(/border-left:\s*1px solid/);
  });

  it("keeps the single icons of a compact layout (#378)", () => {
    expect(rule(".shell.compact .workspace")).toMatch(/border:\s*none;/);
    expect(rule(".shell.compact .ribbon-tablist")).toMatch(
      /border-left:\s*none;/,
    );
    expect(rule(".shell.compact .segment")).toMatch(/border:\s*1px solid/);
  });
});

describe("one style of the controls of the results (#529)", () => {
  it("has toggle buttons and readouts of the height of the fields", () => {
    expect(rule(".toggle-button")).toMatch(
      /height:\s*var\(--control-height-sm\);/,
    );
    expect(rule(".readout output")).toMatch(
      /min-height:\s*var\(--control-height-sm\);/,
    );
    expect(
      rule('.results-controls select,\n.results-controls input[type="number"]'),
    ).toMatch(/min-height:\s*var\(--control-height-sm\);/);
    // the controls stand on one line at their bottom, below the labels
    expect(rule(".results-controls")).toMatch(/align-items:\s*flex-end;/);
  });
});
