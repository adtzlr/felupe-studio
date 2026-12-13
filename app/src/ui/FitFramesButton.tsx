// The setting **Fit while playing** of the toolbar of the results (#495, in the menu
// Camera, #530): the view is fitted to the model with every substep (the default),
// or off, the camera stays while the substeps change. A setting of the view kept in
// the browser, not of the project.
import { createSetting } from "./useSetting";
import type { CameraSetting } from "./ViewTools";

const setting = createSetting("fit-frames", true);

/** Whether the view is fitted with every substep, and its switch. */
export const useFitFrames = setting.use;

/** Forget the choice of the page, e.g. in tests. */
export const resetFitFrames = setting.reset;

/** Fit while playing, a setting of the menu Camera of the results (#530). */
export const fitFramesSetting = (
  on: boolean,
  toggle: () => void,
): CameraSetting => ({
  id: "fit-frames",
  label: "Fit while playing",
  hint: "Fit the view at every substep. Turn off to keep the camera fixed and see the motion",
  on,
  toggle,
});
