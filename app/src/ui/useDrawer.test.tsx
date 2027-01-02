// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDrawer } from "./useDrawer";

const onCancel = vi.fn();

function Window({ narrow = true }: { narrow?: boolean }) {
  const drawer = useDrawer(narrow);
  return (
    <div>
      <aside
        data-testid="drawer"
        data-open={drawer.open}
        data-way={drawer.way}
        {...drawer.closeSwipe}
      />
      <div {...drawer.openSwipe}>
        <canvas data-testid="view" onPointerCancel={onCancel} />
      </div>
    </div>
  );
}

const drawer = () => screen.getByTestId("drawer").dataset;
const at = (x: number, y = 300, pointerType = "touch") => ({
  clientX: x,
  clientY: y,
  pointerId: 1,
  pointerType,
});

/** A finger on an element that moves through the points, still down. */
function pull(id: string, ...points: ReturnType<typeof at>[]) {
  const element = screen.getByTestId(id);
  fireEvent.pointerDown(element, points[0]);
  for (const point of points.slice(1)) fireEvent.pointerMove(element, point);
  return (end = points.at(-1)!) => fireEvent.pointerUp(element, end);
}

describe("the swipe of the browser in a narrow window (#769)", () => {
  afterEach(() => {
    cleanup();
    onCancel.mockClear();
  });

  it("opens from the left edge of the view and closes on the browser", () => {
    render(<Window />);
    const release = pull("view", at(30), at(60), at(180));
    // the browser follows the finger, the view lets it go
    expect(drawer().way).toBe("150");
    expect(onCancel).toHaveBeenCalledTimes(1);
    release();
    expect(drawer().open).toBe("true");
    expect(drawer().way).toBeUndefined();

    pull("drawer", at(250), at(200), at(100))();
    expect(drawer().open).toBe("false");
  });

  it("leaves every other gesture to the view", () => {
    render(<Window />);
    for (const points of [
      // from the middle, downwards, to the left, a tap, and a mouse
      [at(150), at(300)],
      [at(30), at(35, 400), at(200, 420)],
      [at(40), at(5)],
      [at(30), at(34)],
      [at(30, 300, "mouse"), at(200, 300, "mouse")],
    ]) {
      pull("view", ...points)();
      expect(drawer().open).toBe("false");
    }
    // a second finger: a pinch
    pull("view", at(30), at(33));
    pull("view", at(90), at(200))();
    expect(drawer().open).toBe("false");
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("goes back after a short or a cancelled swipe, unless it is fast", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    render(<Window />);
    const cancelled = at(130);
    pull("view", at(30), cancelled);
    fireEvent.pointerCancel(screen.getByTestId("view"), cancelled);
    expect(drawer().way).toBeUndefined();
    expect(drawer().open).toBe("false");

    const slow = pull("view", at(30), at(80));
    vi.advanceTimersByTime(500);
    slow();
    expect(drawer().open).toBe("false");

    const fast = pull("view", at(30), at(80));
    vi.advanceTimersByTime(100);
    fast();
    expect(drawer().open).toBe("true");
    vi.useRealTimers();
  });

  it("is off in a wide window", () => {
    render(<Window narrow={false} />);
    pull("view", at(30), at(200))();
    expect(drawer().open).toBe("false");
  });
});
