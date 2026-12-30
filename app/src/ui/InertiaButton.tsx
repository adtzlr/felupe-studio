// The setting *Inertia* of the view toolbars: the camera goes on after a drag and slows
// down, or stops with the pointer. Kept in the browser, not a part of the project.
import { createSetting } from "./useSetting";
import type { CameraSetting } from "./ViewTools";

const setting = createSetting("inertia", true);

/** Whether the views let the movement die out after a drag, and its switch. */
export const useInertia = setting.use;

/** Forget the choice of the page, e.g. in tests. */
export const resetInertia = setting.reset;

/** Inertia, a setting of the menu Camera of the toolbars. */
export const inertiaSetting = (
  on: boolean,
  toggle: () => void,
): CameraSetting => ({
  id: "inertia",
  label: "Inertia",
  hint: "The model keeps rotating after a drag and slows down. Off when the system requests reduced motion",
  on,
  toggle,
});
