// The view of a picture for a report: a size of its own, the same for every window and
// display, and the camera fitted to what it sees, so the model fills the picture (#752).
import type { ViewerHandle } from "../vendor/felupe-viewer/viewer.js";

interface Size {
  width: number;
  height: number;
}

/** A box in the pixels of a picture. */
export interface Box extends Size {
  x: number;
  y: number;
}

/** The pixels of a picture per CSS pixel of its view: 1600 px on the width of A4. */
export const REPORT_RATIO = 2.5;

/** The room of the model in CSS pixels: with its overlays, half of an A4 page. */
export const REPORT_MODEL: Size = { width: 640, height: 350 };

/** The space around it, for what does not grow with the model, e.g. labels. */
const BORDER = 32;

/**
 * Do the work with the viewer in the size of a report. The viewer draws its lines,
 * symbols and axes in the pixel ratio of the window, so that is the one of the report
 * for this time.
 */
export async function inReportSize<T>(
  root: HTMLElement,
  work: () => Promise<T>,
): Promise<T> {
  const { width, height } = root.style;
  const ratio = Object.getOwnPropertyDescriptor(window, "devicePixelRatio")!;
  root.style.width = `${REPORT_MODEL.width + 2 * BORDER}px`;
  root.style.height = `${REPORT_MODEL.height + 2 * BORDER}px`;
  Object.defineProperty(window, "devicePixelRatio", {
    configurable: true,
    value: REPORT_RATIO,
  });
  try {
    return await work();
  } finally {
    Object.defineProperty(window, "devicePixelRatio", ratio);
    Object.assign(root.style, { width, height });
  }
}

/** Move and zoom the camera so that a box of its picture fills the room of the model. */
export function fitCamera(
  camera: NonNullable<ViewerHandle["camera"]>,
  box: Box,
  picture: Size,
): void {
  const [right, up] = camera.basis;
  // the viewer shows 2.2 times the radius over the height
  const scale = (2.2 * camera.radius) / camera.zoom / picture.height;
  const dx = (box.x + box.width / 2 - picture.width / 2) * scale;
  const dy = (box.y + box.height / 2 - picture.height / 2) * scale;
  camera.target = camera.target.map((x, k) => x + right[k] * dx - up[k] * dy);
  camera.zoom *= Math.min(
    (REPORT_MODEL.width * REPORT_RATIO) / box.width,
    (REPORT_MODEL.height * REPORT_RATIO) / box.height,
  );
}

/**
 * The box of the pixels that differ from the background (the top left pixel) in RGBA
 * data; none if all are background.
 */
export function contentBox(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Box | undefined {
  const [r, g, b] = [data[0], data[1], data[2]];
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      const difference =
        Math.abs(data[i] - r) +
        Math.abs(data[i + 1] - g) +
        Math.abs(data[i + 2] - b);
      if (difference <= 12) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return undefined;
  return { x: left, y: top, width: right + 1 - left, height: bottom + 1 - top };
}

/** The box of the content of a canvas; none if it is empty. */
export function contentOf(canvas: HTMLCanvasElement): Box | undefined {
  const { width, height } = canvas;
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, width, height);
  return contentBox(data, width, height);
}
