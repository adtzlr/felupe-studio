// Export the results of a job or of a substep, with the data beside the displacements.
// The tensors make the file larger, so they are off by default.
import { useState } from "preact/hooks";
import type { ExportChoice } from "../core/results";
import type { ExportData } from "../worker/protocol";
import { Dialog } from "./Dialog";

interface Props {
  title: string;
  /** What the file contains, e.g. "All substeps of twist". */
  subtitle: string;
  /** The data that the model has. */
  choices: readonly ExportChoice[];
  /** The data chosen first, e.g. those of the last export. */
  initial: readonly ExportData[];
  onExport: (data: ExportData[]) => void;
  onClose: () => void;
}

export function ExportResultsDialog({
  title,
  subtitle,
  choices,
  initial,
  onExport,
  onClose,
}: Props) {
  const [chosen, setChosen] = useState(initial);

  const submit = (event: Event) => {
    event.preventDefault();
    onExport(choices.map((c) => c.id).filter((id) => chosen.includes(id)));
  };

  return (
    <Dialog title={title} subtitle={subtitle} onClose={onClose}>
      <form class="save-as" onSubmit={submit}>
        <fieldset class="choices">
          <legend class="form-label">Displacements and</legend>
          {choices.map(({ id, label, hint }) => (
            <label key={id} class="check">
              <input
                type="checkbox"
                checked={chosen.includes(id)}
                onChange={(event) =>
                  setChosen(
                    event.currentTarget.checked
                      ? [...chosen, id]
                      : chosen.filter((other) => other !== id),
                  )
                }
              />
              <span>
                {label}
                {hint && <small class="muted">{hint}</small>}
              </span>
            </label>
          ))}
        </fieldset>
        <div class="actions">
          <button type="button" class="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" class="button primary">
            Export
          </button>
        </div>
      </form>
    </Dialog>
  );
}
