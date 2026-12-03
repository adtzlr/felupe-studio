// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { storageKey } from "../brand";
import {
  perspectiveSetting,
  resetPerspective,
  usePerspective,
} from "./PerspectiveButton";
import { CameraMenu } from "./ViewTools";

function Toggle({ label }: { label: string }) {
  const [perspective, toggle] = usePerspective();
  return (
    <div aria-label={label}>
      <CameraMenu settings={[perspectiveSetting(perspective, toggle)]} />
    </div>
  );
}

/** The item Perspective of a menu Camera, opened (#530). */
function item(index = 0) {
  fireEvent.click(screen.getAllByRole("button", { name: "Camera" })[index]);
  return screen.getByRole("menuitemcheckbox", { name: /Perspective/ });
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
    const on = item(0);
    expect(on.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(on); // switches it off and closes the menu
    expect(item(1).getAttribute("aria-checked")).toBe("false");
  });

  it("is kept in the browser", () => {
    const first = render(<Toggle label="model" />);
    fireEvent.click(item());
    expect(localStorage.getItem(storageKey("perspective"))).toBe("off");
    first.unmount();
    resetPerspective();
    render(<Toggle label="model" />);
    const off = item();
    expect(off.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(off);
    expect(localStorage.getItem(storageKey("perspective"))).toBe("on");
  });
});
