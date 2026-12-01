// The toggle **Perspective** of the view toolbars (#497): a perspective camera, or off,
// the parallel projection. A setting of the view, shared by the Model and the Results
// workspace and kept in the browser, not a part of the project.
import { useEffect, useState } from "preact/hooks";
import { storageKey } from "../brand";

const KEY = "perspective";

/** The stored choice: a perspective camera unless it was switched off. */
function load(): boolean {
  try {
    return localStorage.getItem(storageKey(KEY)) !== "off";
  } catch {
    return true;
  }
}

let current: boolean | undefined;
const listeners = new Set<(on: boolean) => void>();

/** Switch the perspective (where it can, kept in the browser). */
export function setPerspective(on: boolean): void {
  current = on;
  try {
    localStorage.setItem(storageKey(KEY), on ? "on" : "off");
  } catch {
    // e.g. storage disabled: the choice lasts for the session
  }
  listeners.forEach((listener) => listener(on));
}

/** Whether the views have a perspective camera, and its switch. */
export function usePerspective(): [boolean, () => void] {
  const [on, setOn] = useState(() => (current ??= load()));
  useEffect(() => {
    listeners.add(setOn);
    // a change between the first render and this effect
    setOn(current ?? true);
    return () => void listeners.delete(setOn);
  }, []);
  return [on, () => setPerspective(!on)];
}

/** Forget the choice of the page, e.g. in tests. */
export function resetPerspective(): void {
  current = undefined;
}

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
