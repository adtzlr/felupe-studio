// The export of the results: of a job (XDMF) or of a substep (VTU), with the choice of
// its data in a dialog (#720), and of the control points (CSV).
import { useState } from "preact/hooks";
import {
  exportName,
  mediaType,
  RESULTS_SUFFIX,
  resultsStem,
} from "../core/files";
import { EXPORT_DEFAULT, exportChoices, resultModel } from "../core/results";
import type { Save } from "../core/save";
import type { RuntimeClient } from "../worker/client";
import type { ExportData } from "../worker/protocol";
import type { Results } from "./useResults";

interface Options {
  client?: RuntimeClient;
  results: Results;
  fileName: string;
  /** Saves a file that is made after the save dialog (#400). */
  exportFile: (name: string, make: Parameters<Save>[1]) => Promise<unknown>;
  /** Shows the error of an export. */
  failed: (message: string) => (error: unknown) => void;
}

export function useResultsExport({
  client,
  results,
  fileName,
  exportFile,
  failed,
}: Options) {
  const { finished, view } = results;
  // the format whose dialog is open, and the data of the last export
  const [format, setFormat] = useState<"vtu" | "xdmf">();
  const [chosen, setChosen] = useState(EXPORT_DEFAULT);

  const exportResults = async (
    format: "vtu" | "xdmf" | "csv",
    data?: ExportData[],
  ) => {
    if (!client || !finished || !view) return;
    const { job, substep } = view;
    const values = results.contour.values;
    const suffix =
      format === "vtu"
        ? `-${job}-${substep}.vtu`
        : format === "csv"
          ? `-${job}-points.csv`
          : `-${job}${RESULTS_SUFFIX}`;
    const name = exportName(fileName, suffix);
    await exportFile(name, async (file) => {
      // the strains and the stresses at the points too, as in the view (#231)
      const bytes = await client.exportResults(
        job,
        format,
        format === "vtu" ? substep : undefined,
        values,
        // the files of the ZIP archive named like it (#659)
        format === "xdmf" ? resultsStem(file) : undefined,
        data,
      );
      return new Blob([bytes as BlobPart], { type: mediaType(name) });
    });
  };

  const choices = finished ? exportChoices(resultModel(finished).groups) : [];

  return {
    /** Open the dialog of an export. */
    open: setFormat,
    /** The dialog of an export, if it is open. */
    dialog: format &&
      view && {
        title: `Export results (${format.toUpperCase()})`,
        subtitle:
          format === "vtu"
            ? `Substep ${view.substep} of ${view.job}`
            : `All substeps of ${view.job}`,
        choices,
        initial: chosen,
        onExport: (data: ExportData[]) => {
          setFormat(undefined);
          // the choice of data that this model does not have stays
          const offered = choices.map((c) => c.id);
          setChosen([...chosen.filter((id) => !offered.includes(id)), ...data]);
          void exportResults(format, data).catch(
            failed("The results could not be exported."),
          );
        },
        onClose: () => setFormat(undefined),
      },
    exportPoints: () =>
      void exportResults("csv").catch(
        failed("The control points could not be exported."),
      ),
  };
}
