// The report of the project (#631): the model and the jobs with their curves, and
// the pictures of the views of the model and of the results at the end of every
// step, as an HTML file that the browser prints as a PDF.
import { useRef, useState } from "preact/hooks";
import { analysisOf, is2d } from "../core/analysis";
import { exportName, stemOf } from "../core/files";
import { type Finished, resultModel, viewOf } from "../core/results";
import type { FileData } from "../core/save";
import type { ModelStore } from "../core/store";
import type { Capture } from "../viewer/viewer";
import type { RuntimeClient } from "../worker/client";
import type { Workspace } from "./Ribbon";
import type { Results } from "./useResults";

interface Options {
  store: ModelStore;
  client?: RuntimeClient;
  results: Results;
  fileName: string;
  workspace: Workspace;
  setWorkspace: (workspace: Workspace) => void;
  /** Shows the light theme for the pictures (#631). */
  borrowTheme: (theme: "light" | undefined) => void;
  captureModel: Capture;
  captureResults: Capture;
  exportFile: (
    name: string,
    make: () => FileData | Promise<FileData>,
  ) => Promise<unknown>;
}

export function useReport({
  store,
  client,
  results,
  fileName,
  workspace,
  setWorkspace,
  borrowTheme,
  captureModel,
  captureResults,
  exportFile,
}: Options) {
  const { finished, view } = results;
  // the pictures being taken, and whether the user stopped them
  const [reporting, setReporting] = useState<{ done: number; total: number }>();
  const stopped = useRef(false);

  /**
   * The report of the project (#631): the model, the jobs with their curves, as an
   * HTML file that the browser prints as a PDF.
   */
  const exportReport = async () => {
    await exportFile(exportName(fileName, "-report.html"), async () => {
      const [{ reportHtml }, { loadCurves }, pictures] = await Promise.all([
        import("../core/report"),
        import("../core/curve"),
        import("./reportPictures"),
      ]);
      // the results of a run, not of a file (#414): those have no model
      const solved = finished && !finished.imported ? finished : undefined;
      const taken = await reportPictures(pictures, solved);
      const html = reportHtml({
        title: stemOf(fileName) || "untitled",
        date: new Date().toISOString().slice(0, 10),
        version: __APP_VERSION__,
        commands: store.commands,
        ...(solved
          ? { run: { commands: solved.commands, results: solved.results } }
          : {}),
        curves: loadCurves(),
        ...(taken
          ? {
              model: taken.model,
              pictures: taken.pictures,
              ...(taken.taken < taken.total
                ? {
                    note: `Picture capture was stopped after ${taken.taken} of ${taken.total}.`,
                  }
                : {}),
            }
          : {}),
      });
      return new Blob([html], { type: "text/html" });
    });
  };

  /**
   * The pictures of the report (#631): of the model, and of the end of every step
   * of the jobs of a run; none without WebGL or without Python.
   */
  const reportPictures = async (
    { takePictures, resultShots }: typeof import("./reportPictures"),
    solved: Finished | undefined,
  ) => {
    if (!client) return undefined;
    const { groups } = solved ? resultModel(solved) : { groups: [] };
    const quantities = groups.flatMap((g) => g.options.map((o) => o.id));
    const shots = solved
      ? resultShots(
          Object.entries(solved.results).map(([name, result]) => {
            const job = solved.commands.find(
              (c) => c.command === "job.add" && c.name === name,
            );
            return {
              name,
              steps: job?.command === "job.add" ? job.steps : [],
              plan: solved.progress.plan[name],
              substeps: result.substeps,
              quantities,
            };
          }),
        )
      : [];
    const before = { workspace, view };
    stopped.current = false;
    try {
      return await takePictures({
        model: captureModel,
        results: captureResults,
        planar: is2d(analysisOf(store.resolved)),
        shots,
        showModel: () => setWorkspace("model"),
        showResults: (choice) => {
          if (!solved) return;
          results.setView({ ...viewOf(solved, results.view), ...choice });
          setWorkspace("results");
        },
        contour: results.contour,
        setContour: results.setContour,
        borrowTheme,
        restore: () => {
          if (before.view) results.setView(before.view);
          setWorkspace(before.workspace);
        },
        progress: (done, total) => setReporting({ done, total }),
        cancelled: () => stopped.current,
      });
    } finally {
      setReporting(undefined);
    }
  };

  return {
    exportReport,
    /** The pictures being taken: done of total. */
    reporting,
    /** Stop the pictures: the report has those taken so far. */
    stop: () => {
      stopped.current = true;
    },
  };
}
