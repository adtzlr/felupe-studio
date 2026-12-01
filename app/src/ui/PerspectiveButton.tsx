// The toggle **Perspective** of the view toolbars (#497): a perspective camera, or off,
// the parallel projection. A setting of the view, shared by the Model and the Results
// workspace and kept in the browser, not a part of the project.
import { createSetting } from "./useSetting";

const setting = createSetting("perspective", true);

/** Whether the views have a perspective camera, and its switch. */
export const usePerspective = setting.use;

/** Forget the choice of the page, e.g. in tests. */
export const resetPerspective = setting.reset;

export function PerspectiveButton({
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
      title="Perspective camera; off is the parallel projection (a flat model is always parallel)"
      onClick={onToggle}
    >
      Perspective
    </button>
  );
}
