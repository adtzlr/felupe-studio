// The scalar bar of a contour (#139), drawn by the app into the root of the viewer
// with the classes of the scalar bars of the viewer (so the picture export takes
// it): the map in its bands over the shown range, and the outside color below and
// above it if values are outside of the range. A note below the title names the
// sections of a range of chosen sections (#377). A discrete quantity, e.g. the
// contact status (#669), lists its categories with their colors instead.
import { colorMap, lookupTable } from "../core/colormaps";
import type { ContourLook } from "../core/contour";

export interface ScalarBar {
  label: string;
  /**
   * The short title of a narrow view (#535), e.g. "Von Mises stress [MPa]"; the
   * picture export has the full label.
   */
  short?: string;
  look: ContourLook;
}

const CLASS = "app-scalar-bar";

/** A number of a tick, like the viewer formats it. */
export function formatTick(x: number): string {
  if (x === 0 || !Number.isFinite(x)) return String(x);
  const a = Math.abs(x);
  return a >= 1e4 || a < 1e-3
    ? x.toExponential(2)
    : Number(x.toPrecision(3)).toString();
}

/** The parameters of the ticks: at the limits of the bands (at most 6 ticks). */
export function tickParameters(bands: number): number[] {
  if (!bands) return [0, 0.25, 0.5, 0.75, 1];
  let step = 1;
  while (bands / step > 5 || bands % step) step++;
  const result: number[] = [];
  for (let k = 0; k <= bands; k += step) result.push(k / bands);
  return result;
}

/** A canvas of one row of colors (a gradient), or of a single color. */
function strip(colors: Uint8Array, className: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.className = className;
  canvas.width = colors.length / 3;
  canvas.height = 1;
  const context = canvas.getContext("2d");
  if (context) {
    const image = context.createImageData(canvas.width, 1);
    for (let i = 0; i < canvas.width; i++) {
      image.data.set([...colors.subarray(3 * i, 3 * i + 3), 255], 4 * i);
    }
    context.putImageData(image, 0, 0);
  }
  return canvas;
}

/**
 * The title of a scalar bar, and the short title of a narrow view (#535) if it is
 * another one.
 */
function titles(label: string, short?: string): HTMLElement[] {
  const title = document.createElement("div");
  title.className = "fv-bar-title";
  title.textContent = label;
  if (!short || short === label) return [title];
  const brief = document.createElement("div");
  brief.className = "fv-bar-title fv-bar-short";
  brief.textContent = short;
  brief.title = label;
  title.classList.add("fv-bar-full");
  return [title, brief];
}

/** The list of the categories of a discrete quantity (#669), with their colors. */
function categories(look: ContourLook): HTMLElement {
  const list = document.createElement("div");
  list.className = "scalar-categories";
  for (const { label, color } of look.categories ?? []) {
    // a canvas, which the picture export draws (#30)
    const swatch = strip(Uint8Array.from(color), "scalar-category");
    const text = document.createElement("span");
    text.textContent = label;
    list.append(swatch, text);
  }
  return list;
}

/** Draw the scalar bar of a contour into the root of the viewer, or remove it. */
export function renderScalarBar(root: HTMLElement, bar?: ScalarBar): void {
  root.querySelector(`.${CLASS}`)?.remove();
  if (!bar) return;
  const { label, short, look } = bar;
  const [low, high] = look.shown;
  const flat = !(high > low);

  const container = document.createElement("div");
  container.className = `fv-bars ${CLASS}`;
  const element = document.createElement("div");
  element.className = "fv-bar";
  container.appendChild(element);
  root.appendChild(container);
  if (look.categories) {
    element.append(...titles(label, short), categories(look));
    return;
  }

  const note = look.note ? document.createElement("div") : undefined;
  if (note) {
    note.className = "fv-bar-note";
    note.textContent = look.note ?? "";
  }
  const scale = document.createElement("div");
  scale.className = "scalar-scale";
  const outside = Uint8Array.from(colorMap(look.map).outside);
  const swatch = (side: "below" | "above", value: number) => {
    const canvas = strip(outside, `scalar-outside ${side}`);
    canvas.title = `${side === "below" ? "Below" : "Above"} ${formatTick(value)}`;
    return canvas;
  };
  // the map in its bands, or the color of a uniform value (like the viewer)
  const table = lookupTable(look.map);
  const colors = new Uint8Array(768);
  for (let i = 0; i < 256; i++) {
    let t = flat ? 0.5 : (i + 0.5) / 256;
    if (look.mapBands > 0)
      t =
        (Math.min(Math.floor(t * look.mapBands), look.mapBands - 1) + 0.5) /
        look.mapBands;
    const j = Math.min(Math.round(t * 255), 255);
    colors.set(table.subarray(3 * j, 3 * j + 3), 3 * i);
  }
  const ticks = document.createElement("div");
  ticks.className = "fv-ticks";
  for (const s of flat ? [0] : tickParameters(look.mapBands)) {
    const tick = document.createElement("span");
    tick.textContent = formatTick(low + s * (high - low));
    ticks.appendChild(tick);
  }
  scale.append(
    look.below ? swatch("below", low) : document.createElement("span"),
    strip(colors, "scalar-gradient"),
    look.above ? swatch("above", high) : document.createElement("span"),
    ticks,
  );
  element.append(...titles(label, short), ...(note ? [note] : []), scale);
}
