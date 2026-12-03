// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "../viewer/viewer";
import { CameraMenu, FitButton, ToggleButton, ViewsMenu } from "./ViewTools";

afterEach(cleanup);

const viewerOf = () => {
  const viewer = { fit: vi.fn(), setView: vi.fn() };
  return { viewer, ref: { current: viewer as unknown as Viewer } };
};

describe("the parts of the toolbar of a view (#530)", () => {
  it("has Fit as an icon with its name and its shortcut in the tooltip", () => {
    const { viewer, ref } = viewerOf();
    render(<FitButton viewer={ref} />);
    const fit = screen.getByRole("button", { name: "Fit" });
    expect(fit.textContent).toBe("");
    expect(fit.querySelector("svg")).toBeTruthy();
    expect(fit.title).toBe("Fit the model into the view (F)");
    fireEvent.click(fit);
    expect(viewer.fit).toHaveBeenCalledOnce();
  });

  it("has the views in a menu, with their shortcuts", () => {
    const { viewer, ref } = viewerOf();
    render(<ViewsMenu viewer={ref} />);
    const button = screen.getByRole("button", { name: "Views" });
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    fireEvent.click(button);
    const items = screen.getAllByRole("menuitem");
    expect(items.map((i) => i.getAttribute("aria-keyshortcuts"))).toEqual([
      "1",
      "2",
      "3",
      "4",
    ]);
    fireEvent.click(
      screen.getByRole("menuitem", { name: /View onto the yz-plane/ }),
    );
    expect(viewer.setView).toHaveBeenCalledWith("yz");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("has the settings of the camera as switches of a menu", () => {
    const toggle = vi.fn();
    render(
      <CameraMenu
        settings={[
          { id: "a", label: "Perspective", hint: "A", on: true, toggle },
          { id: "b", label: "Inertia", hint: "B", on: false, toggle },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Camera" }));
    const items = screen.getAllByRole("menuitemcheckbox");
    expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual([
      "true",
      "false",
    ]);
    fireEvent.click(items[1]);
    expect(toggle).toHaveBeenCalledOnce();
  });

  it("has a toggle as an icon with its name and its state", () => {
    const onToggle = vi.fn();
    render(
      <ToggleButton
        label="Edges"
        icon="edges"
        title="Show the edges"
        pressed
        onToggle={onToggle}
      />,
    );
    const edges = screen.getByRole("button", { name: "Edges" });
    expect(edges.getAttribute("aria-pressed")).toBe("true");
    expect(edges.title).toBe("Show the edges");
    expect(edges.textContent).toBe("");
    fireEvent.click(edges);
    expect(onToggle).toHaveBeenCalledOnce();
  });
});
