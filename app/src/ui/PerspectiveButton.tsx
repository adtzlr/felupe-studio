// The setting *Perspective* of the view toolbars: a perspective camera or a parallel
// projection. Kept in the browser, not a part of the project.
import { createSetting } from "./useSetting";
import type { CameraSetting } from "./ViewTools";

const setting = createSetting("perspective", true);

/** Whether the views have a perspective camera, and its switch. */
export const usePerspective = setting.use;

/** Forget the choice of the page, e.g. in tests. */
export const resetPerspective = setting.reset;

/** Perspective, a setting of the menu Camera of the toolbars. */
export const perspectiveSetting = (
  on: boolean,
  toggle: () => void,
): CameraSetting => ({
  id: "perspective",
  label: "Perspective",
  hint: "Perspective projection. Off: parallel projection (always used for flat models)",
  on,
  toggle,
});
