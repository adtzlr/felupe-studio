// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { storageKey } from "../brand";
import { inertiaSetting, resetInertia, useInertia } from "./InertiaButton";
import { CameraMenu } from "./ViewTools";

function Toggle() {
  const [on, toggle] = useInertia();
  return <CameraMenu settings={[inertiaSetting(on, toggle)]} />;
}

/** The item Inertia of the menu Camera, opened (#530). */
function item() {
  fireEvent.click(screen.getByRole("button", { name: "Camera" }));
  return screen.getByRole("menuitemcheckbox", { name: /Inertia/ });
}

beforeEach(() => {
  localStorage.clear();
  resetInertia();
});
afterEach(cleanup);

describe("the inertia of the view (#513)", () => {
  it("is on by default, and kept in the browser", () => {
    const first = render(<Toggle />);
    const on = item();
    expect(on.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(on);
    expect(item().getAttribute("aria-checked")).toBe("false");
    expect(localStorage.getItem(storageKey("inertia"))).toBe("off");
    first.unmount();
    resetInertia();
    render(<Toggle />);
    expect(item().getAttribute("aria-checked")).toBe("false");
  });
});
