// The settings of the contour of results (#139): the color map, the bands and the
// range, and what the viewer draws from them (its lookup table, bands and range),
// and the values of the strains and the stresses at the cells or the points (#231).
// The automatic range may come from chosen sections (#377), a manual one may be for
// chosen sections (#627), and the other sections are then drawn with their contour,
// in one color or not at all (#396).
import { currentBrand, storageKey } from "../brand";
import type {
  Quantity,
  ResultExtremes,
  ResultRanges,
  ResultScene,
  ValuesMethod,
} from "../worker/protocol";
import {
  type ColorMapId,
  colorMap,
  colorOf,
  COLOR_MAPS,
  isColor,
  lookupTable,
  type RGB,
} from "./colormaps";

/** Where the range of the contour comes from. */
export type RangeMode = "substep" | "job" | "manual";

/**
 * How the other sections of a range of chosen sections are drawn (#396): with their
 * contour, in one color or not at all.
 */
export type OthersMode = "contour" | "color" | "hidden";

export interface ContourSettings {
  map: ColorMapId;
  /** The number of discrete bands, 0 for a continuous map. */
  bands: number;
  range: RangeMode;
  /** The limits of a manual range. */
  min?: number;
  max?: number;
  /** The values of the strains and the stresses at the cells or the points (#231). */
  values: ValuesMethod;
  /** The other sections of a range of chosen sections (#396). */
  others: OthersMode;
  /** The own color of the other sections in one color, `#rrggbb` (else a gray). */
  othersColor?: string;
}

export const DEFAULT_CONTOUR: ContourSettings = {
  map: "turbo",
  bands: 0,
  range: "substep",
  values: "cells",
  others: "contour",
};

/**
 * The settings without a choice in the browser: those of FElupe Studio, with the
 * color map of the brand (`defaults.colormap`, #596). *Defaults* takes them too.
 */
export function defaultContour(): ContourSettings {
  const map = currentBrand()?.defaults?.colormap;
  return COLOR_MAPS.some((m) => m.id === map)
    ? { ...DEFAULT_CONTOUR, map: map as ColorMapId }
    : DEFAULT_CONTOUR;
}

/** The numbers of bands that can be chosen, besides continuous (0). */
export const BAND_COUNTS = [6, 8, 10, 12, 14, 16, 20] as const;

export const RANGE_MODES: readonly { id: RangeMode; label: string }[] = [
  { id: "substep", label: "Substep" },
  { id: "job", label: "All substeps" },
  { id: "manual", label: "Manual" },
];

export const OTHERS_MODES: readonly {
  id: OthersMode;
  label: string;
  hint: string;
}[] = [
  {
    id: "contour",
    label: "Contour",
    hint: "Values of other sections outside the range are drawn in a separate color.",
  },
  {
    id: "color",
    label: "One color",
    hint: "Other sections are drawn semi-transparent without a contour (Grayscale). Values are still shown under the pointer.",
  },
  {
    id: "hidden",
    label: "Hidden",
    hint: "Other sections are not drawn, including their undeformed shape.",
  },
];

/** The methods of the values of the strains and the stresses (#231). */
export const VALUES_METHODS: readonly {
  id: ValuesMethod;
  label: string;
  hint: string;
}[] = [
  {
    id: "cells",
    label: "Cells",
    hint: "Mean of the quadrature points, constant per cell.",
  },
  {
    id: "mean",
    label: "Points: means of the cells",
    hint: "Cell means averaged at the points. Principal values and von Mises stress are evaluated at the points.",
  },
  {
    id: "project",
    label: "Points: projected",
    hint: "Quadrature point tensors projected to the points (L2 projection, fem.project). Better resolves peaks, e.g. at a notch.",
  },
  {
    id: "topoints",
    label: "Points: shifted",
    hint: "Quadrature point values shifted to the points and averaged (fem.topoints). For cells with quadrature points at their nodes, e.g. hexahedrons and quads.",
  },
];

/**
 * The method of the values of a quantity (#231): the displacements and the results of
 * the contacts are values of the points, and further data of a file are its values
 * (#659): their scenes and ranges do not depend on the method.
 */
export const methodOf = (
  quantity: Quantity,
  settings: ContourSettings,
): ValuesMethod =>
  quantity.startsWith("displacement") ||
  quantity.startsWith("data:") ||
  quantity.startsWith("contact")
    ? "cells"
    : settings.values;

type Range = readonly [number, number];

/** A manual range of the settings, if it is valid (min < max). */
export function manualRange(settings: ContourSettings): Range | undefined {
  const { min, max } = settings;
  return typeof min === "number" &&
    typeof max === "number" &&
    Number.isFinite(min) &&
    Number.isFinite(max) &&
    min < max
    ? [min, max]
    : undefined;
}

/**
 * The range of the contour: of the substep, over all substeps of the job (if known,
 * else of the substep) or manual. An automatic range of a diverging map is centered
 * at zero for signed values.
 */
export function contourRange(
  settings: ContourSettings,
  substep: Range,
  job?: Range,
): Range {
  if (settings.range === "manual") return manualRange(settings) ?? substep;
  const [low, high] = settings.range === "job" && job ? job : substep;
  if (colorMap(settings.map).diverging && low < 0 && high > 0) {
    const m = Math.max(-low, high);
    return [-m, m];
  }
  return [low, high];
}

/**
 * The chosen sections of the range of a contour (#377), among the sections of the
 * results and in their order: those of an automatic range, or those of a manual one
 * (#627), whose minimum and maximum the scene shows. None, for all sections:
 * without a choice, if all of them are chosen, or if none of them is in the results
 * (e.g. removed or renamed).
 */
export function rangeSectionsOf(
  chosen: readonly string[] | undefined,
  sections: readonly string[],
): string[] {
  if (!chosen?.length) return [];
  const result = sections.filter((s) => chosen.includes(s));
  return result.length === sections.length ? [] : result;
}

/**
 * The other sections of a range of chosen sections (#396), drawn in one color or
 * not drawn at all.
 */
export interface OtherSections {
  /** The sections that are not chosen. */
  names: readonly string[];
  mode: "color" | "hidden";
  /** The own color of the sections in one color, else the gray of the view. */
  color?: string;
  /** Semi-transparent with a map of grays, not to be mistaken for a value. */
  opacity: number;
}

/** The opacity of the other sections in one color with a map of grays (#396). */
export const GRAY_OTHERS_OPACITY = 0.35;

/**
 * The other sections of chosen sections (#396), if they are not drawn with their
 * contour: none with all sections, or if they keep their contour.
 */
export function otherSectionsOf(
  settings: ContourSettings,
  chosen: readonly string[],
  sections: readonly string[],
): OtherSections | undefined {
  const mode = settings.others;
  if (!chosen.length || (mode !== "color" && mode !== "hidden")) return;
  const names = sections.filter((s) => !chosen.includes(s));
  if (!names.length) return;
  return {
    names,
    mode,
    ...(isColor(settings.othersColor) ? { color: settings.othersColor } : {}),
    opacity:
      mode === "color" && settings.map === "grayscale"
        ? GRAY_OTHERS_OPACITY
        : 1,
  };
}

/** The range of ranges (null without any). */
function unionOf(ranges: readonly (Range | null | undefined)[]): Range | null {
  const finite = ranges.filter((r): r is Range => !!r);
  if (!finite.length) return null;
  return [
    Math.min(...finite.map((r) => r[0])),
    Math.max(...finite.map((r) => r[1])),
  ];
}

/** The smallest minimum and the largest maximum of extremes (the first of equals). */
function extremesOf(
  all: readonly (ResultExtremes | null | undefined)[],
): ResultExtremes | null {
  const found = all.filter((e): e is ResultExtremes => !!e);
  if (!found.length) return null;
  return {
    min: found.reduce((a, b) => (b.min.value < a.min.value ? b : a)).min,
    max: found.reduce((a, b) => (b.max.value > a.max.value ? b : a)).max,
  };
}

/**
 * The range and the extremes of the values of the chosen sections of a scene
 * (#377), of all sections without a choice. The range is null if the chosen
 * sections have no finite values.
 */
export function sectionValues(
  scene: ResultScene,
  chosen: readonly string[],
): { range: Range | null; extremes: ResultExtremes | null } {
  if (!chosen.length || !scene.sections)
    return { range: scene.range, extremes: scene.extremes ?? null };
  const parts = chosen.flatMap((s) => scene.sections?.[s] ?? []);
  return {
    range: unionOf(parts.map((p) => p.range)),
    extremes: extremesOf(parts.map((p) => p.extremes)),
  };
}

/**
 * The range over all substeps of a job (#139), of the chosen sections (#377) or of
 * all sections; undefined without finite values.
 */
export function jobRangeOf(
  ranges: ResultRanges,
  chosen: readonly string[],
): Range | undefined {
  const lists = chosen.length
    ? chosen.map((s) => ranges.sections[s] ?? [])
    : [ranges.range];
  return unionOf(lists.flat()) ?? undefined;
}

/**
 * The note of the scalar bar of a range of chosen sections (#377), also in a picture
 * of the view, e.g. "Range: soft_body"; none for all sections.
 */
export function rangeNote(chosen: readonly string[]): string | undefined {
  if (!chosen.length) return undefined;
  const names =
    chosen.length > 3
      ? `${chosen.slice(0, 2).join(", ")} and ${chosen.length - 2} more sections`
      : chosen.join(", ");
  return `Range: ${names}`;
}

/** What the viewer draws of a contour. */
export interface ContourLook {
  /** The lookup table (256 RGB colors) of the surfaces. */
  lut: Uint8Array;
  /** The bands of the surfaces (0 for continuous), with the outside bands. */
  bands: number;
  /** The range of the surfaces, extended by the outside entries or bands. */
  range: [number, number];
  /** The range of the scalar bar and the bands of the map. */
  shown: Range;
  mapBands: number;
  map: ColorMapId;
  /** Values below or above the shown range, drawn in the outside color. */
  below: boolean;
  above: boolean;
  /** The sections of the range, if chosen (#377), below the title of the bar. */
  note?: string;
  /** The other sections, in one color or hidden (#396). */
  others?: OtherSections;
  /**
   * The categories of a discrete quantity (#669), e.g. the contact status: the
   * label and the color of the values 0, 1, …, which the scalar bar lists instead
   * of a map.
   */
  categories?: { label: string; color: RGB }[];
}

/**
 * The look of a discrete quantity (#669), e.g. the contact status: a band of the
 * color map for each of its values 0, 1, …, whatever the range and the bands of
 * the contour; the faces between points of two values change their color halfway.
 */
export function categoricalLook(
  settings: ContourSettings,
  labels: readonly string[],
): ContourLook {
  const bands = labels.length;
  return {
    lut: lookupTable(settings.map, { bands }),
    bands,
    range: [0, bands - 1],
    shown: [0, bands - 1],
    mapBands: bands,
    map: settings.map,
    below: false,
    above: false,
    categories: labels.map((label, i) => ({
      label,
      color: colorOf(settings.map, (i + 0.5) / bands),
    })),
  };
}

/**
 * The look of a contour of values within `values` (their range): with values
 * outside of the range of the contour, the lookup table has an extra color at its
 * ends (an entry, or a band) and the range of the surfaces is extended by it, so the
 * values within the range keep their colors.
 */
export function contourLook(
  settings: ContourSettings,
  shown: Range,
  values: Range,
): ContourLook {
  const [low, high] = shown;
  const flat = !(high > low);
  const below = !flat && values[0] < low;
  const above = !flat && values[1] > high;
  const bands = settings.bands;
  const outside = below || above;
  const common = {
    shown,
    mapBands: bands,
    map: settings.map,
    below,
    above,
  };
  if (!outside) {
    return {
      ...common,
      lut: lookupTable(settings.map),
      bands,
      range: [low, high],
    };
  }
  const step = bands > 0 ? (high - low) / bands : (high - low) / 254;
  return {
    ...common,
    lut: lookupTable(settings.map, { bands, outside: true }),
    bands: bands > 0 ? bands + 2 : 0,
    range: [low - step, high + step],
  };
}

const KEY = storageKey("contour");

/** The settings kept in the browser, or the defaults (of the brand, #596). */
export function loadContour(storage?: Storage): ContourSettings {
  const defaults = defaultContour();
  try {
    const text = (storage ?? localStorage).getItem(KEY);
    if (!text) return defaults;
    const value = JSON.parse(text) as Partial<ContourSettings>;
    const settings: ContourSettings = {
      map: COLOR_MAPS.some((m) => m.id === value.map)
        ? (value.map as ColorMapId)
        : defaults.map,
      bands:
        value.bands === 0 ||
        BAND_COUNTS.includes(value.bands as (typeof BAND_COUNTS)[number])
          ? (value.bands as number)
          : defaults.bands,
      range: RANGE_MODES.some((r) => r.id === value.range)
        ? (value.range as RangeMode)
        : defaults.range,
      values: VALUES_METHODS.some((m) => m.id === value.values)
        ? (value.values as ValuesMethod)
        : defaults.values,
      others: OTHERS_MODES.some((m) => m.id === value.others)
        ? (value.others as OthersMode)
        : defaults.others,
    };
    if (typeof value.min === "number") settings.min = value.min;
    if (typeof value.max === "number") settings.max = value.max;
    if (isColor(value.othersColor)) settings.othersColor = value.othersColor;
    return settings;
  } catch {
    return defaults;
  }
}

/** Keep the settings in the browser (where it can). */
export function saveContour(settings: ContourSettings, storage?: Storage) {
  try {
    (storage ?? localStorage).setItem(KEY, JSON.stringify(settings));
  } catch {
    // e.g. storage disabled: the settings last for the session
  }
}
