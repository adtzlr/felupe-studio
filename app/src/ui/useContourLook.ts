// The contour of the shown scene of the results: its map, bands and range (automatic,
// over all substeps, or manual), which may be those of chosen sections. A discrete
// quantity, e.g. the contact status, has a band per value instead.
import { useMemo } from "preact/hooks";
import {
  type ContourSettings,
  categoricalLook,
  contourLook,
  contourRange,
  jobRangeOf,
  otherSectionsOf,
  rangeNote,
  rangeSectionsOf,
  sectionValues,
} from "../core/contour";
import { CATEGORIES, type ResultView } from "../core/results";
import type { ResultScene, ValuesMethod } from "../worker/protocol";
import { type ResultSource, useJobRanges } from "./useResultScene";

interface Options {
  source?: ResultSource;
  /** The loaded or the live scene. */
  scene?: ResultScene;
  view?: ResultView;
  contour: ContourSettings;
  /** The values of the strains and the stresses. */
  method: ValuesMethod;
  /** The scenes are loaded: the ranges of all substeps can be, too. */
  shown: boolean;
  /** The results of a run: a new run has other ranges. */
  generation: number;
}

export function useContourLook({
  source,
  scene: loaded,
  view,
  contour,
  method,
  shown,
  generation,
}: Options) {
  const sections = Object.keys(loaded?.sections ?? {});
  const chosen = rangeSectionsOf(view?.rangeSections, sections);
  const chosenKey = chosen.join("\n");
  const own = useMemo(
    () => loaded && sectionValues(loaded, chosen),
    [loaded, chosenKey],
  );
  // the extremes of the chosen sections, so the markers match the scale
  const scene = useMemo(
    () =>
      loaded && chosen.length
        ? { ...loaded, extremes: own?.extremes ?? null }
        : loaded,
    [loaded, own],
  );
  const jobRanges = useJobRanges(
    source,
    view && shown && contour.range === "job"
      ? `${generation}/${view.job}/${method}/${view.quantity}`
      : undefined,
    view?.job ?? "",
    view?.quantity ?? "displacement",
    method,
  );
  const jobRange = useMemo(
    () => jobRanges && jobRangeOf(jobRanges, chosen),
    [jobRanges, chosenKey],
  );
  // the range of all sections, and of the chosen ones (if they have values)
  const values = loaded?.range ?? undefined;
  const range = own?.range ?? values;
  const categories = view && CATEGORIES[view.quantity];
  const look = useMemo(() => {
    if (!loaded) return undefined;
    if (categories) return categoricalLook(contour, categories);
    const all: [number, number] = values ?? [0, 0];
    const result = contourLook(
      contour,
      contourRange(contour, range ?? all, jobRange),
      all,
    );
    const note = rangeNote(chosen);
    const others = otherSectionsOf(contour, chosen, sections);
    return {
      ...result,
      ...(note ? { note } : {}),
      ...(others ? { others } : {}),
    };
  }, [
    loaded,
    categories,
    contour,
    chosenKey,
    jobRange?.[0],
    jobRange?.[1],
    range?.[0],
    range?.[1],
  ]);
  // the range over all substeps is still loading
  const pending =
    !!view &&
    shown &&
    !categories &&
    contour.range === "job" &&
    jobRanges === undefined;
  return { scene, look, range, pending };
}
