// The pictures of the report of a project (#631): the model from the preset
// directions of the camera, and the results at the end of every step of every job,
// of the displacement, the largest principal strain and stress and the von Mises
// stress, at the points (the means of the cells). The shown views are driven like
// the user would do: the workspace, the job, the substep, the quantity, the values
// of the contour and the camera; afterwards they are shown as before, in the theme
// chosen before (the pictures are taken in the light theme, for a printer).
import type { ReportPicture } from "../core/report";
import type { ContourSettings } from "../core/contour";
import { quantityLabel, type ResultView } from "../core/results";
import type { Quantity, ValuesMethod } from "../worker/protocol";
import type { Box } from "../viewer/snapshot";
import type { CameraView, Capture, Picture, Shown } from "../viewer/viewer";
import { VIEWS } from "../viewer/viewer";

/** The quantities of the pictures of the results, if the results have them. */
export const REPORT_QUANTITIES: readonly Quantity[] = [
  "displacement",
  "strain_max",
  "stress_max",
  "stress_mises",
];

/** The values of the strains and the stresses: the means of the cells at the points. */
export const REPORT_METHOD: ValuesMethod = "mean";

/**
 * The substeps at the ends of the steps of a job (counted from 0 over all its
 * steps, #656), from the substeps of every step; the last substep without them,
 * e.g. of a job that did not run again (#576) or of results of a file (#414).
 */
export function stepEnds(
  plan: readonly number[] | undefined,
  substeps: number,
): number[] {
  if (!plan?.length || plan.reduce((a, b) => a + b, 0) !== substeps)
    return substeps > 0 ? [substeps - 1] : [];
  let sum = 0;
  return plan.map((count) => (sum += count) - 1);
}

/** The directions of the camera of the pictures: only XY of a planar model. */
export const reportViews = (planar: boolean): CameraView[] =>
  planar ? ["xy"] : ["xy", "xz", "yz", "iso"];

const viewLabel = (view: CameraView) =>
  view === "iso" ? "3D" : (VIEWS.find((v) => v.id === view)?.label ?? view);

/** A picture of a job to take: the step, its last substep and the quantity. */
export interface ResultShot {
  job: string;
  /** The name of the step, and its number in the job. */
  step: string;
  index: number;
  substep: number;
  quantity: Quantity;
}

/** The scenes of the results to take pictures of, in the order of the report. */
export function resultShots(
  jobs: readonly {
    name: string;
    steps: readonly string[];
    plan?: readonly number[];
    substeps: number;
    quantities: readonly Quantity[];
  }[],
): ResultShot[] {
  return jobs.flatMap((job) => {
    const ends = stepEnds(job.plan, job.substeps);
    const named = ends.length === job.steps.length;
    return ends.flatMap((substep, i) =>
      REPORT_QUANTITIES.filter((q) => job.quantities.includes(q)).map(
        (quantity) => ({
          job: job.name,
          step: named ? job.steps[i] : "end",
          index: named ? i + 1 : job.steps.length,
          substep,
          quantity,
        }),
      ),
    );
  });
}

/** The caption of a picture of the results, e.g. "cycle · step 2 unload …". */
export const resultCaption = (shot: ResultShot, view: CameraView): string =>
  `${shot.job} · step ${shot.index} ${shot.step} (substep ${shot.substep}) · ${quantityLabel(shot.quantity)} · ${viewLabel(view)}`;

export const modelCaption = (view: CameraView): string =>
  `Model · ${viewLabel(view)}`;

const inside = (x: number, y: number, boxes: readonly Box[]) =>
  boxes.some(
    (b) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height,
  );

/**
 * The box of the pixels that differ from the background (the color of the top
 * left pixel) in RGBA data, without the pixels in the boxes to skip (the
 * overlays), with a margin; none if all are background.
 */
export function contentBox(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  skip: readonly Box[] = [],
  margin = 8,
): Box | undefined {
  const [r, g, b] = [data[0], data[1], data[2]];
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      const differs =
        Math.abs(data[i] - r) +
          Math.abs(data[i + 1] - g) +
          Math.abs(data[i + 2] - b) >
        12;
      if (!differs || inside(x, y, skip)) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return undefined;
  const x = Math.max(0, left - margin);
  const y = Math.max(0, top - margin);
  return {
    x,
    y,
    width: Math.min(width, right + margin + 1) - x,
    height: Math.min(height, bottom + margin + 1) - y,
  };
}

/** A part of a picture copied to a position of the composed picture. */
export interface Part {
  from: Box;
  x: number;
  y: number;
}

/**
 * The layout of a picture of a report (#631): the model cut out tightly, and
 * below it its overlays in a row (the axis triad, the scalar bars, the legend), so
 * the model is as large as the printed picture allows.
 */
export function pictureLayout(
  model: Box,
  overlays: readonly Box[],
  gap = 16,
): { width: number; height: number; parts: Part[] } {
  // in the order of the picture: the triad at the left, then the bars
  const row = [...overlays].sort((a, b) => a.x - b.x);
  const rowWidth =
    row.reduce((sum, b) => sum + b.width, 0) +
    gap * Math.max(row.length - 1, 0);
  const rowHeight = Math.max(0, ...row.map((b) => b.height));
  const width = Math.max(model.width, rowWidth);
  const parts: Part[] = [
    { from: model, x: Math.round((width - model.width) / 2), y: 0 },
  ];
  let x = Math.round((width - rowWidth) / 2);
  for (const box of row) {
    parts.push({
      from: box,
      x,
      y: model.height + gap + Math.round((rowHeight - box.height) / 2),
    });
    x += box.width + gap;
  }
  return {
    width,
    height: model.height + (row.length ? gap + rowHeight : 0),
    parts,
  };
}

/**
 * A picture of a report (#631) as a data URL of a JPEG: the model without the
 * margins of the background, its overlays below it.
 */
export async function trimmed(picture: Picture): Promise<string | undefined> {
  const bitmap = await createImageBitmap(picture.png);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d")!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const model = contentBox(data, canvas.width, canvas.height, picture.overlays);
  // nothing drawn yet but the overlays
  if (!model) return undefined;
  const layout = pictureLayout(model, picture.overlays);
  const out = document.createElement("canvas");
  out.width = layout.width;
  out.height = layout.height;
  const target = out.getContext("2d")!;
  // the background of the view
  target.fillStyle = `rgb(${data[0]}, ${data[1]}, ${data[2]})`;
  target.fillRect(0, 0, out.width, out.height);
  for (const { from, x, y } of layout.parts)
    target.drawImage(
      canvas,
      from.x,
      from.y,
      from.width,
      from.height,
      x,
      y,
      from.width,
      from.height,
    );
  return out.toDataURL("image/jpeg", 0.92);
}

const frame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Wait until a condition holds, checked every 50 ms, or fail after a time. */
async function until(test: () => boolean, timeout: number, what: string) {
  const end = Date.now() + timeout;
  while (!test()) {
    if (Date.now() > end) throw new Error(`${what} could not be shown.`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  // drawn in the next frames
  await frame();
  await frame();
}

/** What the pictures of a report drive: the views, the workspace and the theme. */
export interface PictureHost {
  model: Capture;
  results: Capture;
  planar: boolean;
  shots: readonly ResultShot[];
  showModel(): void;
  showResults(view: Pick<ResultView, "job" | "substep" | "quantity">): void;
  /** The values of the strains and the stresses of the contour. */
  contour: ContourSettings;
  setContour(contour: ContourSettings): void;
  /** Show the light theme (a theme), or the chosen one again (none). */
  borrowTheme(theme: "light" | undefined): void;
  /** Show the workspace and the view of the results as before. */
  restore(): void;
  progress(done: number, total: number): void;
  /** Whether the user cancelled the pictures. */
  cancelled(): boolean;
  /** The time to wait for a scene (ms). */
  timeout?: number;
}

export interface ReportPictures {
  model: ReportPicture[];
  pictures: Record<string, ReportPicture[]>;
  /** Taken of all pictures; fewer if the user cancelled. */
  taken: number;
  total: number;
}

const matches = (shown: Shown | undefined, shot: ResultShot) =>
  !!shown?.ready &&
  shown.job === shot.job &&
  shown.substep === shot.substep &&
  shown.quantity === shot.quantity &&
  (shot.quantity.startsWith("displacement") || shown.method === REPORT_METHOD);

/** Take the pictures of a report (#631), then show the views as before. */
export async function takePictures(
  host: PictureHost,
  trim: (picture: Picture) => Promise<string | undefined> = trimmed,
): Promise<ReportPictures> {
  const views = reportViews(host.planar);
  const total = views.length * (1 + host.shots.length);
  const timeout = host.timeout ?? 120_000;
  const result: ReportPictures = { model: [], pictures: {}, taken: 0, total };
  // a view that is not drawn yet, e.g. in the new theme, is taken again
  const take = async (capture: Capture, view: CameraView) => {
    for (let attempt = 0; attempt < 40; attempt++) {
      const picture = await capture.from?.(view);
      if (!picture) throw new Error("The view shows nothing.");
      const src = await trim(picture);
      if (src) {
        result.taken++;
        host.progress(result.taken, result.total);
        return src;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("The view shows nothing.");
  };
  const contour = host.contour;
  host.progress(0, total);
  host.borrowTheme("light");
  try {
    host.showModel();
    // a model without a view (no meshes, or no WebGL) has no pictures
    const model = await until(
      () => !!host.model.shown?.().ready,
      Math.min(timeout, 10_000),
      "The model",
    ).then(
      () => true,
      () => false,
    );
    for (const view of model ? views : []) {
      if (host.cancelled()) return result;
      result.model.push({
        src: await take(host.model, view),
        caption: modelCaption(view),
      });
    }
    if (!model) result.total -= views.length;
    if (host.shots.length)
      host.setContour({ ...contour, values: REPORT_METHOD });
    for (const shot of host.shots) {
      if (host.cancelled()) return result;
      host.showResults({
        job: shot.job,
        substep: shot.substep,
        quantity: shot.quantity,
      });
      await until(
        () => matches(host.results.shown?.(), shot),
        timeout,
        `${shot.quantity} of ${shot.job} at substep ${shot.substep}`,
      );
      for (const view of views) {
        if (host.cancelled()) return result;
        (result.pictures[shot.job] ??= []).push({
          src: await take(host.results, view),
          caption: resultCaption(shot, view),
        });
      }
    }
    return result;
  } finally {
    host.setContour(contour);
    host.borrowTheme(undefined);
    host.restore();
  }
}
