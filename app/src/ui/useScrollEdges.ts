// Whether a row that scrolls sideways has more behind its edges (#502): the toolbars
// of the views in the compact layout are one row of buttons, which a phone cuts off at
// the edge of the screen with its scrollbar hidden. The attributes `data-more-start`
// and `data-more-end` of the row are `true` while there is more before or after the
// visible part, and the style fades that edge.
import { useEffect, useRef } from "preact/hooks";

/** The margin in pixels below which the end of the row counts as reached. */
const EDGE = 2;

/** Mark the edges of a row (`ref`) that has more behind them. */
export function setEdges(row: HTMLElement): void {
  const start = row.scrollLeft > EDGE;
  const end = row.scrollLeft + row.clientWidth < row.scrollWidth - EDGE;
  row.dataset.moreStart = String(start);
  row.dataset.moreEnd = String(end);
}

/** A `ref` for a row that scrolls sideways: marks the edges that have more. */
export function useScrollEdges<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  // every render, as the buttons of a toolbar come and go with the model
  useEffect(() => {
    const row = ref.current;
    if (row) setEdges(row);
  });
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const update = () => setEdges(row);
    row.addEventListener("scroll", update, { passive: true });
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(update);
    observer?.observe(row);
    window.addEventListener("resize", update);
    return () => {
      row.removeEventListener("scroll", update);
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);
  return ref;
}
