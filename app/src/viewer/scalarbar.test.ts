// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { categoricalLook, contourLook, DEFAULT_CONTOUR } from "../core/contour";
import { formatTick, renderScalarBar, tickParameters } from "./scalarbar";

describe("scalar bar of a contour (#139)", () => {
  it("has ticks at the limits of the bands", () => {
    expect(tickParameters(0)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(tickParameters(10)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(tickParameters(6)).toEqual([0, 1 / 3, 2 / 3, 1]);
    expect(formatTick(0.123456)).toBe("0.123");
    expect(formatTick(12345)).toBe("1.23e+4");
  });

  it("shows the title, the map, the ticks and the outside colors", () => {
    const root = document.createElement("div");
    const manual = {
      ...DEFAULT_CONTOUR,
      range: "manual" as const,
      min: 0,
      max: 2,
    };
    const look = contourLook(manual, [0, 2], [-1, 1]);
    renderScalarBar(root, { label: "Displacement [mm]", look });
    const bar = root.querySelector(".fv-bars.app-scalar-bar")!;
    expect(bar.querySelector(".fv-bar-title")!.textContent).toBe(
      "Displacement [mm]",
    );
    expect(
      [...bar.querySelectorAll(".fv-ticks span")].map((t) => t.textContent),
    ).toEqual(["0", "0.5", "1", "1.5", "2"]);
    const below = bar.querySelector<HTMLCanvasElement>(
      "canvas.scalar-outside.below",
    )!;
    expect(below.title).toBe("Below 0");
    expect(bar.querySelector("canvas.scalar-outside.above")).toBeNull();
    expect(bar.querySelector("canvas.scalar-gradient")).toBeTruthy();

    // drawn again, and removed without a contour
    renderScalarBar(root, {
      label: "Strain",
      look: contourLook(DEFAULT_CONTOUR, [0, 1], [0, 1]),
    });
    expect(root.querySelectorAll(".app-scalar-bar")).toHaveLength(1);
    expect(root.querySelector("canvas.scalar-outside")).toBeNull();
    renderScalarBar(root, undefined);
    expect(root.querySelector(".app-scalar-bar")).toBeNull();
  });

  it("names the sections of a range of chosen sections (#377)", () => {
    const root = document.createElement("div");
    const look = contourLook(DEFAULT_CONTOUR, [0, 6], [0, 13]);
    renderScalarBar(root, {
      label: "Von Mises [MPa]",
      look: { ...look, note: "Range: soft_body" },
    });
    // below the title, a text of the bars, so a picture of the view has it
    const bar = root.querySelector(".fv-bars .fv-bar")!;
    const note = bar.querySelector(".fv-bar-note")!;
    expect(note.textContent).toBe("Range: soft_body");
    expect(note.previousElementSibling!.className).toBe("fv-bar-title");
    expect(bar.querySelector("canvas.scalar-outside.above")).toBeTruthy();
    // without chosen sections, no note
    renderScalarBar(root, { label: "Von Mises [MPa]", look });
    expect(root.querySelector(".fv-bar-note")).toBeNull();
  });

  it("has a short title of a narrow view, the full one as its tooltip (#535)", () => {
    const root = document.createElement("div");
    const look = contourLook(DEFAULT_CONTOUR, [0, 1], [0, 1]);
    renderScalarBar(root, {
      label: "Von Mises equivalent Cauchy stress [MPa]",
      short: "Von Mises stress [MPa]",
      look,
    });
    const titles = [...root.querySelectorAll(".fv-bar-title")];
    expect(titles.map((t) => [t.className, t.textContent])).toEqual([
      ["fv-bar-title fv-bar-full", "Von Mises equivalent Cauchy stress [MPa]"],
      ["fv-bar-title fv-bar-short", "Von Mises stress [MPa]"],
    ]);
    expect(titles[1].getAttribute("title")).toBe(
      "Von Mises equivalent Cauchy stress [MPa]",
    );
    // a short title like the full one is no second title
    renderScalarBar(root, {
      label: "Displacement [mm]",
      short: "Displacement [mm]",
      look,
    });
    expect(
      [...root.querySelectorAll(".fv-bar-title")].map((t) => t.className),
    ).toEqual(["fv-bar-title"]);
  });

  it("lists the categories of a discrete quantity (#669)", () => {
    const root = document.createElement("div");
    const look = categoricalLook(DEFAULT_CONTOUR, [
      "Not in contact",
      "In contact",
    ]);
    renderScalarBar(root, { label: "Contact status", look });
    const bar = root.querySelector(".fv-bars.app-scalar-bar")!;
    expect(bar.querySelector(".fv-bar-title")!.textContent).toBe(
      "Contact status",
    );
    const list = bar.querySelector(".scalar-categories")!;
    expect(
      [...list.querySelectorAll("span")].map((s) => s.textContent),
    ).toEqual(["Not in contact", "In contact"]);
    // a canvas per category, which the picture export draws, and no map
    expect(list.querySelectorAll("canvas.scalar-category")).toHaveLength(2);
    expect(bar.querySelector(".scalar-gradient, .fv-ticks")).toBeNull();
  });
});
