// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { storageKey } from "../brand";
import { InertiaButton, resetInertia, useInertia } from "./InertiaButton";

function Toggle() {
  const [fit, toggle] = useInertia();
  return <InertiaButton pressed={fit} onToggle={toggle} />;
}

beforeEach(() => {
  localStorage.clear();
  resetInertia();
});
afterEach(cleanup);

describe("the inertia of the view (#513)", () => {
  it("is on by default, and kept in the browser", () => {
    const first = render(<Toggle />);
    const button = () => screen.getByRole("button", { name: "Inertia" });
    expect(button().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button());
    expect(button().getAttribute("aria-pressed")).toBe("false");
    expect(localStorage.getItem(storageKey("inertia"))).toBe("off");
    first.unmount();
    resetInertia();
    render(<Toggle />);
    expect(button().getAttribute("aria-pressed")).toBe("false");
  });
});
