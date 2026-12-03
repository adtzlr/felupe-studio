// The setting **Inertia** of the view toolbars (#513, in the menu Camera, #530):
// after a drag, the rotation, the pan and the zoom of the camera go on and slow down
// (the default), or off, they stop with the pointer. A setting of the view, shared
// by the Model and the Results workspace and kept in the browser, not a part of the
// project.
import { createSetting } from "./useSetting";
import type { CameraSetting } from "./ViewTools";

const setting = createSetting("inertia", true);

/** Whether the views let the movement die out after a drag, and its switch. */
export const useInertia = setting.use;

/** Forget the choice of the page, e.g. in tests. */
export const resetInertia = setting.reset;

/** Inertia, a setting of the menu Camera of the toolbars (#530). */
export const inertiaSetting = (
  on: boolean,
  toggle: () => void,
): CameraSetting => ({
  id: "inertia",
  label: "Inertia",
  hint: "After a drag the model goes on moving and slows down; off stops it with the pointer (the system setting for reduced motion turns it off as well)",
  on,
  toggle,
});
