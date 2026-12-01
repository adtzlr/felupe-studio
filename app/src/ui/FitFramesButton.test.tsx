// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { storageKey } from "../brand";
import {
  FitFramesButton,
  resetFitFrames,
  useFitFrames,
} from "./FitFramesButton";

function Toggle() {
  const [fit, toggle] = useFitFrames();
  return <FitFramesButton pressed={fit} onToggle={toggle} />;
}

beforeEach(() => {
  localStorage.clear();
  resetFitFrames();
});
afterEach(cleanup);

describe("the fit of the view while playing (#495)", () => {
  it("is on by default, and kept in the browser", () => {
    const first = render(<Toggle />);
    const button = () =>
      screen.getByRole("button", { name: "Fit while playing" });
    expect(button().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button());
    expect(button().getAttribute("aria-pressed")).toBe("false");
    expect(localStorage.getItem(storageKey("fit-frames"))).toBe("off");
    first.unmount();
    resetFitFrames();
    render(<Toggle />);
    expect(button().getAttribute("aria-pressed")).toBe("false");
  });
});
