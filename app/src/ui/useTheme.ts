// The theme of the app (#375): the stored choice, the theme of the page from it and
// from the system, and a new choice, which other tabs of the app follow.
import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import { storageKey } from "../brand";
import {
  applyTheme,
  applyThemeColor,
  DARK_QUERY,
  loadTheme,
  saveTheme,
  type Theme,
  type ThemeChoice,
  THEME_KEY,
  themeOf,
} from "../core/theme";
import { useMedia } from "./hooks";

export interface ThemeState {
  choice: ThemeChoice;
  /** The theme of the page: of the choice, and of the system for System. */
  theme: Theme;
  choose: (choice: ThemeChoice) => void;
  /**
   * Show a theme for a while without choosing it, e.g. the light theme for the
   * pictures of a report (#631); none shows the chosen theme again.
   */
  borrow: (theme: Theme | undefined) => void;
}

export function useTheme(): ThemeState {
  const [choice, setChoice] = useState(() => loadTheme());
  const systemDark = useMedia(DARK_QUERY);
  const [borrowed, borrow] = useState<Theme>();
  const theme = borrowed ?? themeOf(choice, systemDark);
  useLayoutEffect(() => {
    applyTheme(theme);
    applyThemeColor(theme);
  }, [theme]);
  // a choice in another tab of the app
  useEffect(() => {
    const key = storageKey(THEME_KEY);
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) setChoice(loadTheme());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const choose = (next: ThemeChoice) => {
    saveTheme(next);
    setChoice(next);
  };
  return { choice, theme, choose, borrow };
}
