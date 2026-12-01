// A setting of the views that the browser keeps (#497, #495): shared by every
// component that uses it, e.g. by the Model and the Results workspace, and not a part
// of the project.
import { useEffect, useState } from "preact/hooks";
import { storageKey } from "../brand";

export interface Setting {
  /** The value of the setting and its switch. */
  use(): [boolean, () => void];
  /** Forget the value of the page, e.g. in tests: the next use reads the browser. */
  reset(): void;
  /** Set the value, and keep it in the browser where it can. */
  set(on: boolean): void;
}

/**
 * A setting that is on or off, kept under the key `name` of the browser (`on` or
 * `off`, with the prefix of the brand). `initial` is the value if nothing is kept.
 */
export function createSetting(name: string, initial: boolean): Setting {
  let current: boolean | undefined;
  const listeners = new Set<(on: boolean) => void>();

  const load = (): boolean => {
    try {
      const value = localStorage.getItem(storageKey(name));
      return value === null ? initial : value === "on";
    } catch {
      return initial;
    }
  };
  const set = (on: boolean) => {
    current = on;
    try {
      localStorage.setItem(storageKey(name), on ? "on" : "off");
    } catch {
      // e.g. storage disabled: the choice lasts for the session
    }
    listeners.forEach((listener) => listener(on));
  };

  return {
    use() {
      const [on, setOn] = useState(() => (current ??= load()));
      useEffect(() => {
        listeners.add(setOn);
        // a change between the first render and this effect
        setOn(current ?? initial);
        return () => void listeners.delete(setOn);
      }, []);
      return [on, () => set(!on)];
    },
    reset() {
      current = undefined;
    },
    set,
  };
}
