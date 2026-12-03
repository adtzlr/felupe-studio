// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { storageKey } from "../brand";
import {
  fitFramesSetting,
  resetFitFrames,
  useFitFrames,
} from "./FitFramesButton";
import { CameraMenu } from "./ViewTools";

function Toggle() {
  const [fit, toggle] = useFitFrames();
  return <CameraMenu settings={[fitFramesSetting(fit, toggle)]} />;
}

/** The item Fit while playing of the menu Camera, opened (#530). */
function item() {
  fireEvent.click(screen.getByRole("button", { name: "Camera" }));
  return screen.getByRole("menuitemcheckbox", { name: /Fit while playing/ });
}

beforeEach(() => {
  localStorage.clear();
  resetFitFrames();
});
afterEach(cleanup);

describe("the fit of the view while playing (#495)", () => {
  it("is on by default, and kept in the browser", () => {
    const first = render(<Toggle />);
    const on = item();
    expect(on.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(on);
    expect(item().getAttribute("aria-checked")).toBe("false");
    expect(localStorage.getItem(storageKey("fit-frames"))).toBe("off");
    first.unmount();
    resetFitFrames();
    render(<Toggle />);
    expect(item().getAttribute("aria-checked")).toBe("false");
  });
});
