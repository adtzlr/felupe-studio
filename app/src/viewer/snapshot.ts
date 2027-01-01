// A PNG of the viewer: the WebGL canvas with its overlays on the background of the
// viewport. The vendored viewer does not preserve its drawing buffer, so the canvas is
// read in the animation frame after its next draw.

const transparent = (color: string) =>
  !color || color === "transparent" || /^rgba\(.*,\s*0\)$/.test(color);

/** The first opaque background color of an element or of its ancestors. */
export function backgroundOf(element: Element | null): string {
  for (let e = element; e; e = e.parentElement) {
    const color = getComputedStyle(e).backgroundColor;
    if (!transparent(color)) return color;
  }
  return "#ffffff";
}

/** The opacity of an element, e.g. of a label behind faces. */
const opacityOf = (element: HTMLElement) =>
  Number(getComputedStyle(element).opacity) || 1;

/** The shown elements with text only in an element. */
function textElements(element: Element): HTMLElement[] {
  return [...element.querySelectorAll<HTMLElement>("*")].filter(
    (e) =>
      // not hidden, e.g. a label behind the camera, or the short title of the
      // scalar bar
      !e.closest("[hidden]") &&
      e.getClientRects().length > 0 &&
      e.childNodes.length > 0 &&
      [...e.childNodes].every((n) => n.nodeType === Node.TEXT_NODE) &&
      (e.textContent ?? "").trim() !== "",
  );
}

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * A PNG of the canvas of the viewer and its overlays.
 *
 * @param root The root element of the viewer (`.fv`).
 * @param redraw Draws the scene in the next animation frame.
 */
export async function snapshot(
  root: HTMLElement,
  redraw: () => void,
): Promise<Blob> {
  const out = await drawn(root, redraw, (gl) => {
    const canvas = drawModel(root, gl);
    for (const overlay of overlaysOf(root)) drawElement(canvas, overlay, gl);
    return canvas;
  });
  return new Promise<Blob>((resolve, reject) =>
    out.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("The PNG was not created.")),
      "image/png",
    ),
  );
}

/** A picture of the viewer in parts, to arrange them, e.g. for a report. */
export interface Picture {
  /** The model with its labels on the background, in the size of the view. */
  model: HTMLCanvasElement;
  background: string;
  /** The axis triad, the scalar bars and the legend, each cut out. */
  overlays: HTMLCanvasElement[];
}

/** The parts of a picture of the viewer. */
export const snapshotParts = (
  root: HTMLElement,
  redraw: () => void,
): Promise<Picture> =>
  drawn(root, redraw, (gl) => ({
    model: drawModel(root, gl),
    background: backgroundOf(root),
    overlays: overlaysOf(root).map((overlay) => {
      const canvas = document.createElement("canvas");
      const ratio = ratioOf(gl);
      const { width, height } = overlay.getBoundingClientRect();
      canvas.width = Math.ceil(width * ratio);
      canvas.height = Math.ceil(height * ratio);
      drawElement(canvas, overlay, gl, overlay);
      return canvas;
    }),
  }));

/** Draw the scene, then take a picture of its canvas. */
async function drawn<T>(
  root: HTMLElement,
  redraw: () => void,
  take: (gl: HTMLCanvasElement) => T,
): Promise<T> {
  const gl = root.querySelector<HTMLCanvasElement>("canvas.fv-gl");
  if (!gl) throw new Error("The viewer has no canvas.");
  redraw();
  // this frame callback runs after the one of the viewer that draws the scene
  await nextFrame();

  // the picture has the full title of the scalar bar, also of a narrow view
  // while it is drawn, at once, so the view does not show it
  root.classList.add(EXPORTING);
  try {
    return take(gl);
  } finally {
    root.classList.remove(EXPORTING);
  }
}

/** The pixels of the canvas of the viewer per CSS pixel. */
const ratioOf = (gl: HTMLCanvasElement) =>
  gl.width / Math.max(gl.clientWidth, 1);

/** The shown axis triad, scalar bars and legend, in this order. */
const overlaysOf = (root: HTMLElement): HTMLElement[] =>
  [".fv-axes", ".fv-bars", ".fv-legend"]
    .flatMap((name) => [...root.querySelectorAll<HTMLElement>(name)])
    .filter((e) => !e.closest("[hidden]") && e.getClientRects().length > 0);

/** The class of the root of the viewer while its picture is drawn. */
export const EXPORTING = "fv-exporting";

/** The canvas of the viewer with its labels on the background. */
function drawModel(
  root: HTMLElement,
  gl: HTMLCanvasElement,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = gl.width;
  canvas.height = gl.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("A 2D canvas is not available.");
  context.fillStyle = backgroundOf(root);
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(gl, 0, 0);
  for (const labels of root.querySelectorAll<HTMLElement>(".fv-labels"))
    drawElement(canvas, labels, gl);
  return canvas;
}

/**
 * Draw an overlay or the labels of the view onto a canvas, whose top left corner is
 * that of the view or of another element.
 */
function drawElement(
  canvas: HTMLCanvasElement,
  element: HTMLElement,
  gl: HTMLCanvasElement,
  corner: HTMLElement = gl,
): void {
  const context = canvas.getContext("2d")!;
  const ratio = ratioOf(gl);
  const origin = corner.getBoundingClientRect();
  const box = (e: Element) => {
    const r = e.getBoundingClientRect();
    return [
      (r.left - origin.left) * ratio,
      (r.top - origin.top) * ratio,
      r.width * ratio,
      r.height * ratio,
    ] as const;
  };

  // the axis triad and the gradients of the scalar bars
  for (const image of element instanceof HTMLCanvasElement
    ? [element]
    : element.querySelectorAll("canvas")) {
    const [x, y, w, h] = box(image);
    if (w > 0 && h > 0) context.drawImage(image, x, y, w, h);
  }
  // the color swatches of the legend
  if (element.matches(".fv-legend"))
    for (const swatch of element.querySelectorAll("span")) {
      context.fillStyle = getComputedStyle(swatch).backgroundColor;
      context.fillRect(...box(swatch));
    }
  // the boxes of the labels at points of the view
  for (const label of element.querySelectorAll<HTMLElement>(
    ".fv-label:not([hidden])",
  )) {
    const style = getComputedStyle(label);
    context.globalAlpha = opacityOf(label);
    context.fillStyle = style.backgroundColor;
    context.fillRect(...box(label));
    context.strokeStyle = style.borderLeftColor;
    context.lineWidth = ratio;
    context.strokeRect(...box(label));
  }
  context.globalAlpha = 1;
  // the labels, at the positions of their elements
  context.textBaseline = "middle";
  for (const line of textElements(element)) {
    const style = getComputedStyle(line);
    const label = line.closest<HTMLElement>(".fv-label");
    context.globalAlpha = label ? opacityOf(label) : 1;
    const size = parseFloat(style.fontSize) * ratio;
    context.font = `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`;
    context.fillStyle = style.color;
    const [x, y, w, h] = box(line);
    const text = (line.textContent ?? "").trim();
    const width = context.measureText(text).width;
    // centered or right-aligned texts keep their alignment
    const align = style.textAlign;
    const left =
      align === "center"
        ? x + (w - width) / 2
        : align === "right" || align === "end"
          ? x + w - width
          : x;
    context.fillText(text, left, y + h / 2);
  }
  context.globalAlpha = 1;
}
