// The toggle **Fit while playing** of the toolbar of the results (#495): the view is
// fitted to the model with every substep (the default), or off, the camera stays while
// the substeps change. A setting of the view kept in the browser, not of the project.
import { createSetting } from "./useSetting";

const setting = createSetting("fit-frames", true);

/** Whether the view is fitted with every substep, and its switch. */
export const useFitFrames = setting.use;

/** Forget the choice of the page, e.g. in tests. */
export const resetFitFrames = setting.reset;

export function FitFramesButton({
  pressed,
  onToggle,
}: {
  pressed: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      title="Fit the model into the view with every substep; off keeps the camera while the substeps play, to see the motion of the model (Fit fits by hand)"
      onClick={onToggle}
    >
      Fit while playing
    </button>
  );
}
