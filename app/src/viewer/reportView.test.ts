// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import {
  contentBox,
  fitCamera,
  inReportSize,
  REPORT_MODEL,
  REPORT_RATIO,
} from "./reportView";

describe("the view of a picture for a report (#752)", () => {
  it("has its own size and pixel ratio, and those of the view afterwards", async () => {
    const root = document.createElement("div");
    root.style.width = "50%";
    const ratio = window.devicePixelRatio;
    const work = inReportSize(root, async () => {
      await Promise.resolve();
      expect(parseFloat(root.style.width)).toBeGreaterThan(REPORT_MODEL.width);
      expect(parseFloat(root.style.height)).toBeGreaterThan(
        REPORT_MODEL.height,
      );
      expect(window.devicePixelRatio).toBe(REPORT_RATIO);
      throw new Error("not drawn");
    });
    await expect(work).rejects.toThrow("not drawn");
    expect(root.style.width).toBe("50%");
    expect(root.style.height).toBe("");
    expect(window.devicePixelRatio).toBe(ratio);
  });

  it("moves and zooms the camera to the content", () => {
    const camera = {
      basis: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      target: [0, 0, 0],
      radius: 1,
      zoom: 1,
      parallel: true,
    };
    // a picture of 2.2 units in 1100 pixels: the content is 100 pixels right of the
    // center and 50 pixels above it
    const picture = { width: 2000, height: 1100 };
    const width = (REPORT_MODEL.width * REPORT_RATIO) / 4;
    fitCamera(
      camera,
      { x: 1100 - width / 2, y: 490, width, height: 20 },
      picture,
    );
    expect(camera.zoom).toBeCloseTo(4);
    expect(camera.target[0]).toBeCloseTo(0.2);
    expect(camera.target[1]).toBeCloseTo(0.1);
    expect(camera.target[2]).toBe(0);
  });

  it("finds the content on the background", () => {
    // 10 × 6 pixels of white with the corners of a model
    const [width, height] = [10, 6];
    const data = new Uint8ClampedArray(4 * width * height).fill(255);
    expect(contentBox(data, width, height)).toBeUndefined();
    for (const [x, y] of [
      [4, 2],
      [7, 3],
    ])
      data.set([0, 0, 255, 255], 4 * (y * width + x));
    expect(contentBox(data, width, height)).toEqual({
      x: 4,
      y: 2,
      width: 4,
      height: 2,
    });
  });
});
