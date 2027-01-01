// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import fixture from "../../../tests/data/two_sections.json";
import type { CommandList } from "../core/commands";
import { MeshFiles } from "../core/meshfiles";
import type { Save } from "../core/save";
import { ModelStore } from "../core/store";
import { Inspector } from "./Inspector";

/** The properties of a material, in a window of 700 px below the header. */
function sheet() {
  render(
    <div>
      <Inspector
        store={new ModelStore(fixture as CommandList)}
        files={new MeshFiles()}
        notes={new Map()}
        selected="umat_hard"
        onSelect={() => {}}
        onClose={() => {}}
        save={{} as Save}
        onEditScript={() => {}}
      />
    </div>,
  );
  const panel = screen.getByRole("region", { name: "Properties" });
  Object.defineProperty(panel.parentElement, "clientHeight", { value: 700 });
  vi.spyOn(panel, "getBoundingClientRect").mockReturnValue({
    height: 350,
  } as DOMRect);
  const handle = screen.getByRole("button", { name: "Full height" });
  return { panel, handle };
}

/** A drag of the handle from y = 400 to `to`, as a finger does it. */
function drag(handle: HTMLElement, to: number) {
  fireEvent.pointerDown(handle, { clientY: 400, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientY: (400 + to) / 2, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientY: to, pointerId: 1 });
  fireEvent.pointerUp(handle, { clientY: to, pointerId: 1 });
  // the click that follows the end of a drag
  fireEvent.click(handle);
}

describe("the sheet of the properties of a phone (#534)", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("is half or full by a tap on its handle", () => {
    const { panel, handle } = sheet();
    expect(handle.getAttribute("aria-expanded")).toBe("false");
    expect(panel.classList.contains("full")).toBe(false);
    fireEvent.click(handle);
    expect(handle.getAttribute("aria-expanded")).toBe("true");
    expect(panel.classList.contains("full")).toBe(true);
    fireEvent.click(handle);
    expect(panel.classList.contains("full")).toBe(false);
  });

  it("follows a drag of its handle and snaps to the nearer height", () => {
    const { panel, handle } = sheet();
    fireEvent.pointerDown(handle, { clientY: 400, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 300, pointerId: 1 });
    // 350 px and 100 px more while it is dragged
    expect(panel.style.height).toBe("450px");
    expect(panel.classList.contains("dragging")).toBe(true);
    fireEvent.pointerUp(handle, { clientY: 300, pointerId: 1 });
    fireEvent.click(handle);
    // 450 of 700 px is nearer to the half
    expect(panel.classList.contains("full")).toBe(false);
    expect(panel.style.height).toBe("");
    expect(panel.classList.contains("dragging")).toBe(false);

    // up to 600 of 700 px snaps to the full height, down again to the half
    drag(handle, 150);
    expect(panel.classList.contains("full")).toBe(true);
    drag(handle, 500);
    expect(panel.classList.contains("full")).toBe(false);
  });

  it("takes a small move of the finger as a tap", () => {
    const { panel, handle } = sheet();
    fireEvent.pointerDown(handle, { clientY: 400, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 398, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientY: 398, pointerId: 1 });
    expect(panel.style.height).toBe("");
    fireEvent.click(handle);
    expect(panel.classList.contains("full")).toBe(true);
  });
});
