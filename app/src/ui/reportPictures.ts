// The pictures of the report: the model, and the results at the end of every step. They
// are taken from the shown views, driven like the user would do, in the light theme for
// a printer; afterwards the views are restored.
import type { ReportPicture } from "../core/report";
import type { ContourSettings } from "../core/contour";
import { quantityLabel, type ResultView } from "../core/results";
import type { Quantity, ValuesMethod } from "../worker/protocol";
import { contentOf, REPORT_MODEL, REPORT_RATIO } from "../viewer/reportView";
import type { Picture } from "../viewer/snapshot";
import type { CameraView, Capture, Shown } from "../viewer/viewer";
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
 * The substeps at the ends of the steps of a job, counted from 0 over all steps. Only
 * the last one if the steps are unknown, e.g. of results of a file.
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

/** The gap between the model and its overlays, and around the model, in pixels. */
const GAP = 16 * REPORT_RATIO;
const MARGIN = 4 * REPORT_RATIO;

interface Size {
  width: number;
  height: number;
}

/**
 * The layout of a picture of a report: the model, and its overlays in a row below, so
 * the model is as large as possible. All pictures have the same width, so the report
 * shows them, and their texts, in the same scale; only wider parts widen a picture.
 */
export function pictureLayout(
  model: Size,
  overlays: readonly Size[],
): Size & { model: { x: number; y: number }; row: { x: number; y: number }[] } {
  const rowWidth =
    overlays.reduce((sum, o) => sum + o.width, 0) +
    GAP * Math.max(overlays.length - 1, 0);
  const rowHeight = Math.max(0, ...overlays.map((o) => o.height));
  const width = Math.max(
    REPORT_MODEL.width * REPORT_RATIO,
    model.width,
    rowWidth,
  );
  const top = model.height + 2 * MARGIN;
  let x = Math.round((width - rowWidth) / 2);
  const row = overlays.map((overlay) => {
    const at = { x, y: top + Math.round((rowHeight - overlay.height) / 2) };
    x += overlay.width + GAP;
    return at;
  });
  return {
    width,
    height: top + rowHeight,
    model: { x: Math.round((width - model.width) / 2), y: MARGIN },
    row,
  };
}

/**
 * A picture of a report as a data URL of a JPEG: the model without the background
 * around it, its overlays below it. None if the model is not drawn yet.
 */
export function composed(picture: Picture): string | undefined {
  const content = contentOf(picture.model);
  if (!content) return undefined;
  const { x, y, width, height } = content;
  const layout = pictureLayout(content, picture.overlays);
  const out = document.createElement("canvas");
  out.width = layout.width;
  out.height = layout.height;
  const context = out.getContext("2d")!;
  context.fillStyle = picture.background;
  context.fillRect(0, 0, out.width, out.height);
  const at = layout.model;
  context.drawImage(
    picture.model,
    x,
    y,
    width,
    height,
    at.x,
    at.y,
    width,
    height,
  );
  picture.overlays.forEach((overlay, i) =>
    context.drawImage(overlay, layout.row[i].x, layout.row[i].y),
  );
  return out.toDataURL("image/jpeg", 0.8);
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

/** Take the pictures of a report, then show the views as before. */
export async function takePictures(
  host: PictureHost,
  compose: (picture: Picture) => string | undefined = composed,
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
      const src = compose(picture);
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
