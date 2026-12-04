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

export interface Choice<T extends string> {
  /** The chosen value and its setter. */
  use(): [T, (value: T) => void];
  /** The chosen value now, e.g. for a key outside of a component. */
  get(): T;
  /** Forget the value of the page, e.g. in tests: the next use reads the browser. */
  reset(): void;
}

/**
 * A choice of one of `values`, kept under the key `name` of the browser (with the
 * prefix of the brand), e.g. the axis of the turntable (#585). `initial` is the
 * value if nothing valid is kept.
 */
export function createChoice<T extends string>(
  name: string,
  values: readonly T[],
  initial: T,
): Choice<T> {
  let current: T | undefined;
  const listeners = new Set<(value: T) => void>();

  const load = (): T => {
    try {
      const value = localStorage.getItem(storageKey(name));
      return values.includes(value as T) ? (value as T) : initial;
    } catch {
      return initial;
    }
  };
  const set = (value: T) => {
    current = value;
    try {
      localStorage.setItem(storageKey(name), value);
    } catch {
      // e.g. storage disabled: the choice lasts for the session
    }
    listeners.forEach((listener) => listener(value));
  };

  return {
    use() {
      const [value, setValue] = useState(() => (current ??= load()));
      useEffect(() => {
        listeners.add(setValue);
        setValue(current ?? initial);
        return () => void listeners.delete(setValue);
      }, []);
      return [value, set];
    },
    get: () => (current ??= load()),
    reset() {
      current = undefined;
    },
  };
}
