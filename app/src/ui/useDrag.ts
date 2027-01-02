import { useRef } from "preact/hooks";

/** A move of the pointer of this many px is a drag, not a tap. */
const SLOP = 8;

/** The way of the pointer since it was pressed, in px, and its time in ms. */
export interface Way {
  x: number;
  y: number;
  time: number;
}

interface Options {
  /** A press of the pointer: whether a drag can start with it. */
  press: (event: PointerEvent) => boolean;
  /** Whether the first way beyond a tap starts the drag (the default). */
  starts?: (way: Way) => boolean;
  /** The drag starts: whatever else follows the pointer can be told to let it go. */
  onStart?: (event: PointerEvent) => void;
  onMove: (way: Way) => void;
  /** The pointer is released after this way, or the drag is cancelled. */
  onEnd: (way?: Way) => void;
}

/** The handlers of an element that follows the drag of one pointer. */
export function useDrag({ press, starts, onStart, onMove, onEnd }: Options) {
  const drag = useRef<{ from: PointerEvent; started: boolean } | undefined>(
    undefined,
  );
  const wayOf = (event: PointerEvent, from: PointerEvent): Way => ({
    x: event.clientX - from.clientX,
    y: event.clientY - from.clientY,
    time: event.timeStamp - from.timeStamp,
  });
  const cancel = () => {
    const started = drag.current?.started;
    drag.current = undefined;
    if (started) onEnd();
  };
  return {
    down: (event: PointerEvent) => {
      // a second finger, e.g. of a pinch, ends the drag of the first one
      if (drag.current) cancel();
      else if (press(event)) drag.current = { from: event, started: false };
    },
    move: (event: PointerEvent) => {
      const current = drag.current;
      if (!current) return;
      const way = wayOf(event, current.from);
      if (!current.started) {
        if (Math.hypot(way.x, way.y) <= SLOP) return;
        // not a drag until onStart is done, whose events are not for this one
        drag.current = undefined;
        if (starts && !starts(way)) return;
        onStart?.(event);
        drag.current = { ...current, started: true };
      }
      onMove(way);
    },
    up: (event: PointerEvent) => {
      const current = drag.current;
      drag.current = undefined;
      if (current?.started) onEnd(wayOf(event, current.from));
    },
    cancel,
  };
}
