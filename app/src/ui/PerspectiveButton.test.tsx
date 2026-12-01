// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { storageKey } from "../brand";
import {
  PerspectiveButton,
  resetPerspective,
  usePerspective,
} from "./PerspectiveButton";

function Toggle({ label }: { label: string }) {
  const [perspective, toggle] = usePerspective();
  return (
    <div aria-label={label}>
      <PerspectiveButton pressed={perspective} onToggle={toggle} />
    </div>
  );
}

beforeEach(() => {
  localStorage.clear();
  resetPerspective();
});
afterEach(cleanup);

describe("the perspective of the views (#497)", () => {
  it("is on by default, and the views share the choice", () => {
    render(
      <>
        <Toggle label="model" />
        <Toggle label="results" />
      </>,
    );
    const buttons = screen.getAllByRole("button", { name: "Perspective" });
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual([
      "true",
      "true",
    ]);
    fireEvent.click(buttons[0]);
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual([
      "false",
      "false",
    ]);
  });

  it("is kept in the browser", () => {
    const first = render(<Toggle label="model" />);
    fireEvent.click(screen.getByRole("button", { name: "Perspective" }));
    expect(localStorage.getItem(storageKey("perspective"))).toBe("off");
    first.unmount();
    resetPerspective();
    render(<Toggle label="model" />);
    expect(
      screen
        .getByRole("button", { name: "Perspective" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Perspective" }));
    expect(localStorage.getItem(storageKey("perspective"))).toBe("on");
  });
});
