// The setting **Perspective** of the view toolbars (#497, in the menu Camera, #530):
// a perspective camera, or off, the parallel projection. A setting of the view,
// shared by the Model and the Results workspace and kept in the browser, not a part
// of the project.
import { createSetting } from "./useSetting";
import type { CameraSetting } from "./ViewTools";

const setting = createSetting("perspective", true);

/** Whether the views have a perspective camera, and its switch. */
export const usePerspective = setting.use;

/** Forget the choice of the page, e.g. in tests. */
export const resetPerspective = setting.reset;

/** Perspective, a setting of the menu Camera of the toolbars (#530). */
export const perspectiveSetting = (
  on: boolean,
  toggle: () => void,
): CameraSetting => ({
  id: "perspective",
  label: "Perspective",
  hint: "A perspective camera; off is the parallel projection (a flat model is always parallel)",
  on,
  toggle,
});
