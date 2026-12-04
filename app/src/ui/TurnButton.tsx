// The turntable of the views (#585): the button *Turn* of the toolbars of both
// workspaces turns the camera slowly about an axis, the vertical of the view or an
// axis of the model, which is a setting of the menu *Camera* that the browser keeps.
// Each view turns on its own, and whether it turns is not kept.
import { useEffect, useState } from "preact/hooks";
import { withHint } from "../core/shortcuts";
import type { TurnAxis } from "../viewer/turntable";
import type { Viewer } from "../viewer/viewer";
import { Icon } from "./icons";
import type { MenuSection } from "./Menu";
import { createChoice } from "./useSetting";

/** The axes of a turn, in the menu *Camera*. */
export const TURN_AXES: readonly {
  id: TurnAxis;
  label: string;
  hint: string;
}[] = [
  {
    id: "up",
    label: "View up",
    hint: "The vertical of the view when the turn starts",
  },
  {
    id: "x",
    label: "x axis",
    hint: "The x axis of the model, first made vertical in the view",
  },
  {
    id: "y",
    label: "y axis",
    hint: "The y axis of the model, first made vertical in the view",
  },
  {
    id: "z",
    label: "z axis",
    hint: "The z axis of the model, first made vertical in the view",
  },
];

/** The axis of a turn, kept in the browser. */
export const turnAxis = createChoice<TurnAxis>(
  "turn-axis",
  TURN_AXES.map((a) => a.id),
  "up",
);

/** Start a turn about the chosen axis, or stop it. */
export function toggleTurn(viewer: Viewer | null): void {
  if (!viewer) return;
  if (viewer.turning) viewer.stopTurn();
  else viewer.turn(turnAxis.get());
}

/** The section *Turn about* of the menu *Camera*. */
export function turnAxisSection(
  axis: TurnAxis,
  choose: (axis: TurnAxis) => void,
): MenuSection {
  return {
    label: "Turn about",
    items: TURN_AXES.map((a) => ({
      id: `turn-${a.id}`,
      label: a.label,
      hint: a.hint,
      checked: a.id === axis,
      onSelect: () => choose(a.id),
    })),
  };
}

/** Turn the model slowly, or stop it (T): pressed while the view turns. */
export function TurnButton({
  viewer,
  turning,
}: {
  viewer: { current: Viewer | null };
  turning: boolean;
}) {
  const [axis] = turnAxis.use();
  const about = TURN_AXES.find((a) => a.id === axis)!;
  const title = turning
    ? "Stop turning"
    : `Turn the model slowly about the ${axis === "up" ? "vertical of the view" : about.label}`;
  return (
    <button
      type="button"
      aria-label="Turn"
      aria-pressed={turning}
      title={withHint(title, "turn")}
      onClick={() => toggleTurn(viewer.current)}
    >
      <Icon name={turning ? "pause" : "turn"} />
    </button>
  );
}

/**
 * Whether the view turns, and the watch of a new viewer, e.g. `watch(viewer)` after
 * its creation. A view that is no longer shown, e.g. of the other workspace, stops
 * turning.
 */
export function useTurning(
  viewer: { current: Viewer | null },
  active: boolean,
): { turning: boolean; watch: (viewer: Viewer) => void } {
  const [turning, setTurning] = useState(false);
  useEffect(() => {
    if (!active) viewer.current?.stopTurn(false);
  }, [active, viewer]);
  return { turning, watch: (v) => void v.onTurn(setTurning) };
}
