// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import { storageKey } from "../brand";
import type { TurnAxis } from "../viewer/turntable";
import type { Viewer } from "../viewer/viewer";
import { useViewKeys } from "./hooks";
import {
  TurnButton,
  turnAxis,
  turnAxisSection,
  useTurning,
} from "./TurnButton";
import { CameraMenu } from "./ViewTools";

afterEach(() => {
  cleanup();
  localStorage.clear();
  turnAxis.reset();
});

/** A viewer that records its turns and tells its listeners. */
function fakeViewer() {
  const listeners = new Set<(turning: boolean) => void>();
  const viewer = {
    turning: false,
    turn: vi.fn((axis: TurnAxis) => {
      void axis;
      viewer.turning = true;
      listeners.forEach((l) => l(true));
    }),
    stopTurn: vi.fn(() => {
      if (!viewer.turning) return;
      viewer.turning = false;
      listeners.forEach((l) => l(false));
    }),
    onTurn: (listener: (turning: boolean) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return viewer;
}

/** A view with the button, the keys and the menu Camera, like the toolbars. */
function View({
  viewer,
  active = true,
}: {
  viewer: ReturnType<typeof fakeViewer>;
  active?: boolean;
}) {
  const ref = { current: viewer as unknown as Viewer };
  useViewKeys(active, ref, () => {});
  const turn = useTurning(ref, active);
  const [axis, choose] = turnAxis.use();
  return (
    <>
      <button type="button" onClick={() => turn.watch(ref.current)}>
        Watch
      </button>
      <TurnButton viewer={ref} turning={turn.turning} />
      <CameraMenu settings={[]} more={[turnAxisSection(axis, choose)]} />
    </>
  );
}

const turnButton = () => screen.getByRole("button", { name: "Turn" });

describe("the turntable of a view (#585)", () => {
  it("starts and stops with the button, which shows the turn", () => {
    const viewer = fakeViewer();
    render(<View viewer={viewer} />);
    fireEvent.click(screen.getByRole("button", { name: "Watch" }));
    expect(turnButton().getAttribute("aria-pressed")).toBe("false");
    expect(turnButton().getAttribute("title")).toBe(
      "Rotate the model slowly about the vertical axis of the view (T)",
    );
    fireEvent.click(turnButton());
    expect(viewer.turn).toHaveBeenCalledWith("up");
    expect(turnButton().getAttribute("aria-pressed")).toBe("true");
    expect(turnButton().getAttribute("title")).toBe("Stop rotation (T)");
    fireEvent.click(turnButton());
    expect(viewer.stopTurn).toHaveBeenCalledOnce();
    expect(turnButton().getAttribute("aria-pressed")).toBe("false");
  });

  it("turns with T and stops with T or Esc", () => {
    const viewer = fakeViewer();
    render(<View viewer={viewer} />);
    fireEvent.keyDown(window, { key: "t" });
    expect(viewer.turning).toBe(true);
    fireEvent.keyDown(window, { key: "t" });
    expect(viewer.turning).toBe(false);
    fireEvent.keyDown(window, { key: "t" });
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      cancelable: true,
    });
    act(() => void window.dispatchEvent(escape));
    expect(viewer.turning).toBe(false);
    // Esc stops the turn only, it does not clear the selection too
    expect(escape.defaultPrevented).toBe(true);
    // without a turn, Esc is left to the app
    const other = new KeyboardEvent("keydown", {
      key: "Escape",
      cancelable: true,
    });
    window.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
  });

  it("stops the turn of a view that is no longer shown", () => {
    const viewer = fakeViewer();
    const { rerender } = render(<View viewer={viewer} />);
    fireEvent.click(turnButton());
    rerender(<View viewer={viewer} active={false} />);
    expect(viewer.turning).toBe(false);
    // and its keys are those of the shown view
    fireEvent.keyDown(window, { key: "t" });
    expect(viewer.turning).toBe(false);
  });

  it("turns about the axis of the menu Camera, kept in the browser", () => {
    const viewer = fakeViewer();
    render(<View viewer={viewer} />);
    fireEvent.click(screen.getByRole("button", { name: "Camera" }));
    const items = screen.getAllByRole("menuitemradio");
    expect(
      items.map((i) => i.querySelector(".menu-label")?.textContent),
    ).toEqual(["View up", "x axis", "y axis", "z axis"]);
    expect(items[0].getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("menuitemradio", { name: /^z axis/ }));
    expect(localStorage.getItem(storageKey("turn-axis"))).toBe("z");
    expect(turnButton().getAttribute("title")).toBe(
      "Rotate the model slowly about the z axis (T)",
    );
    fireEvent.click(turnButton());
    expect(viewer.turn).toHaveBeenCalledWith("z");

    // after a reload, and nothing else than an axis
    cleanup();
    turnAxis.reset();
    expect(turnAxis.get()).toBe("z");
    localStorage.setItem(storageKey("turn-axis"), "w");
    turnAxis.reset();
    expect(turnAxis.get()).toBe("up");
  });
});
