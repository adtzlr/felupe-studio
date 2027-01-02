import { useState } from "preact/hooks";
import { useDrag, type Way } from "./useDrag";

/** The strip at the left edge of the views in which a swipe opens the drawer, in px:
 * wider than that of the gesture *Back* of a phone. */
const EDGE = 48;
/** A swipe of this many px, or at this speed in px per ms, opens or closes it. */
const FAR = 80;
const FAST = 0.4;
/** A finger that rests longer than this, in ms, is a long press. */
const REST = 300;

/**
 * The drawer of the browser in a narrow window: open or closed, and the handlers of a
 * horizontal swipe of a finger that opens it from the left edge of the views or
 * closes it. `way` is how far the finger has moved it, in px.
 */
export function useDrawer(narrow: boolean) {
  const [open, setOpen] = useState(false);
  const [way, setWay] = useState<number>();
  /** The options of a swipe to the right (1) or to the left (-1). */
  const swipe = (direction: 1 | -1) => ({
    starts: ({ x, y, time }: Way) => direction * x > Math.abs(y) && time < REST,
    onMove: ({ x }: Way) => setWay(x),
    onEnd: (end?: Way) => {
      setWay(undefined);
      const x = direction * (end?.x ?? 0);
      if (end && (x > FAR || x / end.time > FAST)) setOpen(direction === 1);
    },
  });
  const opening = useDrag({
    ...swipe(1),
    press: (event) => {
      const views = event.currentTarget as HTMLElement;
      const x = event.clientX - views.getBoundingClientRect().left;
      return narrow && !open && event.pointerType === "touch" && x < EDGE;
    },
    // the view does not turn the model any more
    onStart: (event) =>
      event.target?.dispatchEvent(new PointerEvent("pointercancel", event)),
  });
  const closing = useDrag({
    ...swipe(-1),
    press: (event) => narrow && event.pointerType === "touch",
  });
  return {
    open: narrow && open,
    setOpen,
    way,
    /** Of the views, before their own handlers. */
    openSwipe: {
      onPointerDownCapture: opening.down,
      onPointerMoveCapture: opening.move,
      onPointerUpCapture: opening.up,
      onPointerCancelCapture: opening.cancel,
    },
    /** Of the drawer. */
    closeSwipe: {
      onPointerDown: closing.down,
      onPointerMove: closing.move,
      onPointerUp: closing.up,
      onPointerCancel: closing.cancel,
    },
  };
}
