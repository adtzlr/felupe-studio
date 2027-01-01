// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { Scene, ViewerHandle } from "../vendor/felupe-viewer/viewer.js";
import { contourLook, DEFAULT_CONTOUR } from "../core/contour";
import type { MeshSurface, ResultScene } from "../worker/protocol";
import { VIEW_COLORS } from "./palette";
import { contentOf } from "./reportView";
import { type Picture, snapshotParts } from "./snapshot";
import { type CreateViewer, LONG_PRESS, Viewer } from "./viewer";

vi.mock("./snapshot", { spy: true });
vi.mock("./reportView", { spy: true });

const surface: MeshSurface = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  triangles: new Uint32Array([0, 1, 2]),
  edges: new Uint32Array([0, 1]),
  owners: new Uint32Array([0]),
  cells: 1,
};

function fake(webgl = true) {
  const root = document.createElement("div");
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () =>
    ({ left: 10, top: 20, width: 100, height: 100 }) as DOMRect;
  root.appendChild(canvas);
  const handle = {
    root,
    // looking from +z onto the xy-plane, centered at (0.25, 0.25, 0)
    camera: {
      basis: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      target: [0.25, 0.25, 0],
      radius: 1,
      zoom: 1,
      parallel: true,
    },
    update: vi.fn<(scene: Scene, options?: { keepView?: boolean }) => void>(),
    setView: vi.fn<(view: string | null) => void>(),
    redraw: vi.fn(),
    dispose: vi.fn(),
  };
  if (!webgl) delete (handle as Partial<typeof handle>).setView;
  const create = vi.fn(() => handle as ViewerHandle) as unknown as CreateViewer;
  return { handle, create };
}

const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve));

describe("Viewer", () => {
  it("draws the changes of a task together", async () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    viewer.setMarkers([{ positions: [0, 0, 0] }]);
    expect(handle.update).not.toHaveBeenCalled();
    await tick();
    expect(handle.update).toHaveBeenCalledTimes(1);
    const [scene, options] = handle.update.mock.calls[0];
    expect(scene.objects.map((o) => o.type)).toEqual(["surface", "points"]);
    // the model is fitted into the view when it is shown first
    expect(options).toEqual({ keepView: false });
  });

  it("keeps the view while the model changes, until it is empty", async () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    const mesh = { name: "bar", surface, color: "#3987e5" };
    viewer.setMeshes([mesh]);
    await tick();
    viewer.setMeshes([mesh, { ...mesh, name: "other" }]);
    await tick();
    viewer.setMeshes([]);
    await tick();
    viewer.setMeshes([mesh]);
    await tick();
    expect(handle.update.mock.calls.map(([, o]) => o?.keepView)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it("sets camera presets and fits the model", async () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    expect(viewer.available).toBe(true);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    // pending changes are drawn before the camera moves
    viewer.setView("xz");
    expect(handle.update).toHaveBeenCalledTimes(1);
    viewer.fit();
    expect(handle.setView.mock.calls).toEqual([["xz"], [null]]);
    await tick();
    expect(handle.update).toHaveBeenCalledTimes(1);
    viewer.dispose();
    expect(handle.dispose).toHaveBeenCalled();
  });

  it("draws a parallel projection if the perspective is off (#497)", async () => {
    const { handle, create } = fake();
    // like the vendored viewer: every scene and every view resets the projection,
    // parallel for a flat model
    let flat = false;
    const reset = () => void (handle.camera.parallel = flat);
    handle.update.mockImplementation(reset);
    handle.setView.mockImplementation(reset);
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    await tick();
    expect(handle.camera.parallel).toBe(false);

    // the direction, the target and the zoom stay
    handle.camera.zoom = 2.5;
    handle.camera.target = [1, 2, 3];
    viewer.setPerspective(false);
    expect(handle.camera.parallel).toBe(true);
    expect(handle.camera.zoom).toBe(2.5);
    expect(handle.camera.target).toEqual([1, 2, 3]);

    // a new scene and a new view keep the choice
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    await tick();
    expect(handle.camera.parallel).toBe(true);
    viewer.fit();
    viewer.setView("xz");
    expect(handle.camera.parallel).toBe(true);

    viewer.setPerspective(true);
    expect(handle.camera.parallel).toBe(false);

    // a flat model is parallel either way
    flat = true;
    viewer.fit();
    expect(handle.camera.parallel).toBe(true);
    viewer.setPerspective(false);
    viewer.setPerspective(true);
    expect(handle.camera.parallel).toBe(true);
  });

  it("takes the pictures onto the planes without perspective (#640)", async () => {
    const { handle, create } = fake();
    // like the vendored viewer: every scene and every view resets the projection
    const reset = () => void (handle.camera.parallel = false);
    handle.update.mockImplementation(reset);
    handle.setView.mockImplementation(reset);
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    await tick();
    // like the vendored viewer: a view fits the camera to the scene
    handle.setView.mockImplementation(() =>
      Object.assign(handle.camera, { zoom: 1, parallel: false }),
    );
    handle.camera.zoom = 3;
    const before = structuredClone(handle.camera);
    // the projection and the zoom of the camera when the picture is taken
    const drawn: [boolean, number][] = [];
    vi.mocked(snapshotParts).mockImplementation(async () => {
      drawn.push([handle.camera.parallel, handle.camera.zoom]);
      return { model: { width: 1760, height: 1035 } } as Picture;
    });
    // the model takes the half of the width of a picture
    vi.mocked(contentOf).mockReturnValue({
      x: 480,
      y: 400,
      width: 800,
      height: 100,
    });
    for (const view of ["xy", "xz", "yz", "iso"] as const) {
      await viewer.pictureFrom(view);
      // drawn twice: to find the model, and with the model as large as possible
      const parallel = view !== "iso";
      expect(drawn.splice(0)).toEqual([
        [parallel, 1],
        [parallel, 2],
      ]);
      // the view stays as it was
      expect(handle.camera).toEqual(before);
      expect(viewer.hasPerspective()).toBe(true);
    }

    // with the perspective off, all are parallel and it stays off
    viewer.setPerspective(false);
    for (const view of ["xy", "iso"] as const) await viewer.pictureFrom(view);
    expect(drawn.every(([parallel]) => parallel)).toBe(true);
    expect(viewer.hasPerspective()).toBe(false);
  });

  it("keeps the camera while the scenes change if it is not fitted (#495)", async () => {
    const { handle, create } = fake();
    // like the vendored viewer: every scene sets the size of the camera from its
    // bounds (the model grows), and the kept view restores its rotation and zoom
    let size = 1;
    handle.update.mockImplementation((_, options) => {
      const { basis, zoom } = handle.camera;
      handle.camera.radius = size;
      handle.camera.target = [size / 2, 0, 0];
      handle.camera.basis = [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ];
      handle.camera.zoom = 1;
      if (options?.keepView) Object.assign(handle.camera, { basis, zoom });
    });
    const viewer = new Viewer(document.createElement("div"), create);
    const draw = async (grow: number) => {
      size = grow;
      viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
      await tick();
    };
    await draw(1);
    handle.camera.zoom = 2;

    // fitted with every scene
    await draw(3);
    expect(handle.camera.radius).toBe(3);
    expect(handle.camera.zoom).toBe(2);

    // not fitted: the camera of the scene before stays, with its rotation and zoom
    viewer.setFitFrames(false);
    await draw(5);
    expect(handle.camera.radius).toBe(3);
    expect(handle.camera.target).toEqual([1.5, 0, 0]);
    expect(handle.camera.zoom).toBe(2);

    // a fit by hand uses the scene
    viewer.fit();
    expect(handle.setView).toHaveBeenLastCalledWith(null);
    viewer.setFitFrames(true);
    await draw(7);
    expect(handle.camera.radius).toBe(7);
  });

  it("lets the camera go on after a drag, until the inertia is off or a view is set (#513)", () => {
    const { handle, create } = fake();
    const frames: number[] = [];
    vi.stubGlobal("requestAnimationFrame", () => frames.push(1));
    const cancel = vi.fn();
    vi.stubGlobal("cancelAnimationFrame", cancel);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const viewer = new Viewer(document.createElement("div"), create);
    const canvas = handle.root.querySelector("canvas") as HTMLCanvasElement;
    const event = (type: string, time: number) => {
      const e = new Event(type, { bubbles: true });
      Object.defineProperty(e, "pointerId", { value: 1 });
      Object.defineProperty(e, "timeStamp", { value: time });
      return e;
    };
    // the viewer turns the camera while the pointer moves
    const drag = () => {
      canvas.dispatchEvent(event("pointerdown", 0));
      for (let i = 1; i <= 5; i++) {
        const a = 0.03 * i;
        handle.camera.basis = [
          [Math.cos(a), 0, -Math.sin(a)],
          [0, 1, 0],
          [Math.sin(a), 0, Math.cos(a)],
        ];
        canvas.dispatchEvent(event("pointermove", i * 16));
      }
      canvas.dispatchEvent(event("pointerup", 82));
    };
    drag();
    expect(frames).toHaveLength(1);
    // a view stops it
    viewer.setView("xy");
    expect(cancel).toHaveBeenCalled();
    // off: it stops with the pointer
    viewer.setInertia(false);
    drag();
    expect(frames).toHaveLength(1);
    viewer.setInertia(true);
    viewer.dispose();
    vi.unstubAllGlobals();
  });

  it("turns the camera, and slows it down to rest with Inertia on (#585)", () => {
    let frames: ((time: number) => void)[] = [];
    vi.stubGlobal("requestAnimationFrame", (f: (time: number) => void) => {
      frames.push(f);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {
      frames = [];
    });
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const play = (from: number, to: number) => {
      for (let now = from; now <= to; now += 16) {
        const next = frames;
        frames = [];
        next.forEach((f) => f(now));
      }
    };
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    const changes: boolean[] = [];
    viewer.onTurn((turning) => changes.push(turning));
    viewer.turn("up");
    play(0, 1500);
    expect(viewer.turning).toBe(true);
    // with Inertia on, it slows down
    viewer.stopTurn();
    expect(viewer.turning).toBe(false);
    expect(frames).toHaveLength(1);
    play(1516, 3000);
    expect(frames).toHaveLength(0);
    // with Inertia off, it stops at once
    viewer.turn("up");
    play(3016, 4500);
    viewer.setInertia(false);
    viewer.stopTurn();
    expect(frames).toHaveLength(0);
    // a view stops it at once
    viewer.setInertia(true);
    viewer.turn("up");
    play(4516, 6000);
    viewer.setView("xy");
    expect(frames).toHaveLength(0);
    expect(changes).toEqual([true, false, true, false, true, false]);
    expect(handle.camera.basis[1]).toEqual([0, 1, 0]);
    viewer.dispose();
    vi.unstubAllGlobals();
  });

  it("fits the model also into the width of a view higher than wide (#378)", async () => {
    const { handle, create } = fake();
    // like the viewer: a fit or a new scene fits the model into the height (zoom 1)
    handle.setView.mockImplementation(() => {
      handle.camera.zoom = 1;
    });
    handle.update.mockImplementation((_, options) => {
      if (!options?.keepView) handle.camera.zoom = 1;
    });
    const canvas = handle.root.querySelector("canvas")!;
    const size = (width: number, height: number) => {
      Object.defineProperty(canvas, "clientWidth", {
        value: width,
        configurable: true,
      });
      Object.defineProperty(canvas, "clientHeight", {
        value: height,
        configurable: true,
      });
    };
    // a phone in portrait
    size(390, 650);
    const viewer = new Viewer(document.createElement("div"), create);
    const mesh = { name: "bar", surface, color: "#3987e5" };
    viewer.setMeshes([mesh]);
    await tick();
    // the first fit zooms out by the ratio of the width and the height
    expect(handle.camera.zoom).toBeCloseTo(0.6);
    expect(handle.redraw).toHaveBeenCalled();

    // a kept view keeps its zoom
    handle.camera.zoom = 2.5;
    viewer.setMeshes([mesh, { ...mesh, name: "other" }]);
    await tick();
    expect(handle.camera.zoom).toBe(2.5);

    // Fit, a view of the toolbar and a double click (after the viewer reset it)
    viewer.fit();
    expect(handle.camera.zoom).toBeCloseTo(0.6);
    viewer.setView("xz");
    expect(handle.camera.zoom).toBeCloseTo(0.6);
    handle.camera.zoom = 1;
    canvas.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(handle.camera.zoom).toBeCloseTo(0.6);

    // a view wider than high, e.g. of a desktop, keeps the fit of the viewer
    size(800, 400);
    viewer.fit();
    expect(handle.camera.zoom).toBe(1);
  });

  it("shows the nodes of the meshes", async () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    viewer.setNodes(true);
    await tick();
    const scene = handle.update.mock.calls.at(-1)![0];
    expect(scene.objects.map((o) => o.type)).toEqual(["surface", "points"]);
    expect(scene.objects[1].positions.size).toBe(9);
    viewer.setNodes(false);
    await tick();
    expect(handle.update.mock.calls.at(-1)![0].objects).toHaveLength(1);
  });

  it("sets the legend", async () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    viewer.setLegend([{ label: "body", color: "#3987e5" }]);
    await tick();
    expect(handle.update).toHaveBeenCalledTimes(1);
    expect(handle.update.mock.lastCall![0].legend).toEqual([
      { label: "body", color: "#3987e5" },
    ]);
  });

  it("picks the first drawn face under the pointer", () => {
    const { create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    const pick = viewer.pickAt(50, 50, 100, 100)!;
    expect(pick.mesh).toBe("bar");
    expect(pick.normal).toEqual([0, 0, 1]);
    expect(pick.point[0]).toBeCloseTo(0.25);
    expect(pick.point[2]).toBeCloseTo(0);
    // beside the triangle
    expect(viewer.pickAt(99, 1, 100, 100)).toBeUndefined();
    // hidden cells are not picked
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5", hidden: [1] }]);
    expect(viewer.pickAt(50, 50, 100, 100)).toBeUndefined();
  });

  it("probes the drawn sections of a result, not hidden ones (#396)", () => {
    const { create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    // the section in front, nearer to the camera at +z
    const section = (name: string, z: number) => ({
      name,
      positions: new Float32Array([0, 0, z, 1, 0, z, 0, 1, z]),
      displacement: new Float32Array(9),
      triangles: new Uint32Array([0, 1, 2]),
      edges: new Uint32Array([0, 1]),
      values: new Float32Array([1, 2, 3]),
      owners: new Uint32Array([0]),
      nodes: new Int32Array([0, 1, 2]),
    });
    const scene: ResultScene = {
      label: "Displacement",
      at: "point",
      range: [1, 3],
      surfaces: [section("rubber", 0), section("steel", 0.5)],
    };
    const look = contourLook(DEFAULT_CONTOUR, [1, 3], [1, 3]);
    const result = (mode: "color" | "hidden") => ({
      scene,
      scale: 1,
      undeformed: false,
      look: { ...look, others: { names: ["steel"], mode, opacity: 1 } },
    });
    viewer.setResult(result("color"));
    expect(viewer.probeAt(50, 50, 100, 100)?.surface).toBe(1);
    viewer.setResult(result("hidden"));
    expect(viewer.probeAt(50, 50, 100, 100)?.surface).toBe(0);
  });

  it("draws the outline of the cell under the pointer once, in the color of the highlight (#475)", async () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    await tick();
    const lines = () =>
      handle.update.mock.calls
        .at(-1)![0]
        .objects.filter((o) => o.type === "lines");
    expect(lines()).toHaveLength(0);
    viewer.setHoverOutline(Float32Array.from([0, 0, 0, 1, 0, 0]));
    await tick();
    expect(lines()).toHaveLength(1);
    // no outline, no new scene
    viewer.setHoverOutline(undefined);
    await tick();
    expect(lines()).toHaveLength(0);
    const drawn = handle.update.mock.calls.length;
    viewer.setHoverOutline(undefined);
    await tick();
    expect(handle.update).toHaveBeenCalledTimes(drawn);
  });

  it("picks on a click, not after a drag", () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    const picks = vi.fn();
    viewer.onPick(picks);
    const canvas = handle.root.querySelector("canvas")!;
    const click = (from: number[], to: number[]) => {
      canvas.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          clientX: from[0],
          clientY: from[1],
        }),
      );
      canvas.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          clientX: to[0],
          clientY: to[1],
        }),
      );
    };
    // the center of the canvas, which starts at (10, 20)
    click([60, 70], [61, 70]);
    expect(picks).toHaveBeenCalledTimes(1);
    expect(picks.mock.lastCall![0]).toMatchObject({ mesh: "bar" });
    click([60, 70], [90, 70]);
    expect(picks).toHaveBeenCalledTimes(1);
    click([109, 21], [109, 21]);
    expect(picks.mock.lastCall![0]).toBeUndefined();
  });

  it("picks on a right click, not after a drag, which pans (#195)", () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    const picks = vi.fn();
    viewer.onPick(picks);
    const canvas = handle.root.querySelector("canvas")!;
    const right = (from: number[], to: number[], button = 2) => {
      for (const [type, [x, y]] of [
        ["pointerdown", from],
        ["pointerup", to],
      ] as const) {
        canvas.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            button,
            clientX: x,
            clientY: y,
            shiftKey: true,
          }),
        );
      }
    };
    right([60, 70], [61, 70]);
    expect(picks).toHaveBeenCalledTimes(1);
    expect(picks.mock.lastCall![0]).toMatchObject({ mesh: "bar" });
    expect(picks.mock.lastCall![1]).toEqual({ shift: true, right: true });
    // a drag pans; the left button picks on its click event only
    right([60, 70], [90, 70]);
    right([60, 70], [60, 70], 0);
    expect(picks).toHaveBeenCalledTimes(1);
  });

  it("picks like Shift+click on a long press, not after a drag (#273)", () => {
    vi.useFakeTimers();
    try {
      const { handle, create } = fake();
      const viewer = new Viewer(document.createElement("div"), create);
      viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
      const picks = vi.fn();
      viewer.onPick(picks);
      const canvas = handle.root.querySelector("canvas")!;
      const pointer = (type: string, x: number, y: number, primary = true) =>
        canvas.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            clientX: x,
            clientY: y,
            isPrimary: primary,
          }),
        );
      const click = (x: number, y: number) =>
        canvas.dispatchEvent(
          new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }),
        );
      // held still: one pick with Shift, a ring at the pointer, and the click
      // that follows is dropped
      pointer("pointerdown", 60, 70);
      vi.advanceTimersByTime(LONG_PRESS - 1);
      expect(picks).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(picks).toHaveBeenCalledTimes(1);
      expect(picks.mock.lastCall![0]).toMatchObject({ mesh: "bar" });
      expect(picks.mock.lastCall![1]).toEqual({ shift: true });
      expect(handle.root.querySelector(".fv-press")).not.toBeNull();
      pointer("pointerup", 60, 70);
      click(60, 70);
      expect(picks).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(400);
      expect(handle.root.querySelector(".fv-press")).toBeNull();
      // a short press is a click without Shift
      pointer("pointerdown", 60, 70);
      vi.advanceTimersByTime(100);
      pointer("pointerup", 60, 70);
      click(60, 70);
      vi.advanceTimersByTime(LONG_PRESS);
      expect(picks).toHaveBeenCalledTimes(2);
      expect(picks.mock.lastCall![1]).toEqual({ shift: false });
      // a drag (a rotation) and a second finger (a pinch) cancel it
      pointer("pointerdown", 60, 70);
      pointer("pointermove", 70, 70);
      vi.advanceTimersByTime(LONG_PRESS);
      pointer("pointerdown", 60, 70);
      pointer("pointerdown", 80, 70, false);
      vi.advanceTimersByTime(LONG_PRESS);
      expect(picks).toHaveBeenCalledTimes(2);
      viewer.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads values under a finger after a long press, without turning the view (#476)", () => {
    vi.useFakeTimers();
    try {
      const { handle, create } = fake();
      const viewer = new Viewer(document.createElement("div"), create);
      viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
      const picks = vi.fn();
      const probes = vi.fn();
      viewer.onPick(picks);
      const canvas = handle.root.querySelector("canvas")!;
      const reachedViewer = vi.fn();
      canvas.addEventListener("pointermove", reachedViewer);
      const pointer = (type: string, x: number, y: number, kind = "touch") =>
        canvas.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            clientX: x,
            clientY: y,
            pointerType: kind,
            isPrimary: true,
          }),
        );
      // without a listener, a long press of a finger picks
      pointer("pointerdown", 60, 70);
      vi.advanceTimersByTime(LONG_PRESS);
      expect(picks).toHaveBeenCalledTimes(1);
      pointer("pointerup", 60, 70);

      const off = viewer.onProbe(probes);
      pointer("pointerdown", 60, 70);
      vi.advanceTimersByTime(LONG_PRESS);
      expect(probes).toHaveBeenLastCalledWith({ x: 60, y: 70 });
      expect(picks).toHaveBeenCalledTimes(1);
      // the finger moves: the listener follows, the view does not turn
      pointer("pointermove", 80, 75);
      expect(probes).toHaveBeenLastCalledWith({ x: 80, y: 75 });
      expect(reachedViewer).not.toHaveBeenCalled();
      // lifted: the view turns again
      pointer("pointerup", 80, 75);
      pointer("pointermove", 90, 75);
      expect(reachedViewer).toHaveBeenCalledTimes(1);
      expect(probes).toHaveBeenCalledTimes(2);

      // a mouse picks, also with a listener
      pointer("pointerdown", 60, 70, "mouse");
      vi.advanceTimersByTime(LONG_PRESS);
      expect(picks).toHaveBeenCalledTimes(2);
      pointer("pointerup", 60, 70, "mouse");
      off();
      viewer.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("picks a node near a click if the nodes are shown (#93)", () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    const picks = vi.fn();
    viewer.onPick(picks);
    const canvas = handle.root.querySelector("canvas")!;
    const click = (x: number, y: number, shiftKey = false) =>
      canvas.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          clientX: 10 + x,
          clientY: 20 + y,
          shiftKey,
        }),
      );
    // the node (0, 0, 0) is drawn at (38.6, 61.4) of the view
    click(40, 60);
    expect(picks.mock.lastCall![1]).toEqual({ shift: false });
    viewer.setNodes(true);
    click(40, 60, true);
    const [pick, { node, shift }] = picks.mock.lastCall!;
    expect(pick).toMatchObject({ mesh: "bar" });
    expect(shift).toBe(true);
    expect(node.map((x: number) => +x.toFixed(6))).toEqual([0, 0, 0]);
    // beside the model, a node within 8 pixels; further away none
    click(33, 64);
    expect(picks.mock.lastCall![0]).toBeUndefined();
    expect(picks.mock.lastCall![1].node).toBeDefined();
    click(20, 80);
    expect(picks.mock.lastCall![1].node).toBeUndefined();
    expect(viewer.nodeAt(84, 61, 100, 100)).toEqual([1, 0, 0]);
  });

  it("picks a target by its name, e.g. a control point (#95)", () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    viewer.setTargets([{ name: "control", position: [-0.5, 0, 0] }]);
    const picks = vi.fn();
    viewer.onPick(picks);
    const canvas = handle.root.querySelector("canvas")!;
    // (-0.5, 0, 0) is drawn at (15.9, 61.4) of the view, beside the triangle
    canvas.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: 26, clientY: 81 }),
    );
    expect(picks.mock.lastCall![1]).toEqual({
      shift: false,
      target: "control",
    });
    expect(viewer.targetAt(60, 20, 100, 100)).toBeUndefined();
  });

  it("highlights the drawn faces of a plane", async () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setMeshes([{ name: "bar", surface, color: "#3987e5" }]);
    viewer.setPlane({ point: [5, 5, 0], normal: [0, 0, 1] });
    await tick();
    const objects = handle.update.mock.lastCall![0].objects;
    expect(objects.map((o) => [o.type, o.color])).toEqual([
      ["surface", "#3987e5"],
      ["surface", VIEW_COLORS.dark.highlight],
    ]);
    // in the colors of the light theme
    viewer.setColors(VIEW_COLORS.light);
    await tick();
    expect(handle.update.mock.lastCall![0].objects[1].color).toBe(
      VIEW_COLORS.light.highlight,
    );
    viewer.setPlane({ point: [5, 5, 1], normal: [0, 0, 1] });
    await tick();
    expect(handle.update.mock.lastCall![0].objects).toHaveLength(1);
  });

  it("resets the camera to the default view with Iso", () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    viewer.setView("iso");
    expect(handle.setView).toHaveBeenLastCalledWith("default");
    viewer.setView("xz");
    expect(handle.setView).toHaveBeenLastCalledWith("xz");
    viewer.fit();
    expect(handle.setView).toHaveBeenLastCalledWith(null);
  });

  it("resets the camera onto the xy-plane with Iso for a 2D model (#175)", () => {
    const { handle, create } = fake();
    const viewer = new Viewer(document.createElement("div"), create);
    // the triangle of the surface is in the xy-plane
    viewer.setMeshes([{ name: "plate", surface, color: "#3987e5" }]);
    viewer.setView("iso");
    expect(handle.update.mock.lastCall![0].view).toBe("xy");
    expect(handle.setView).toHaveBeenLastCalledWith("xy");
    const solid = {
      ...surface,
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 1]),
    };
    viewer.setMeshes([{ name: "bar", surface: solid, color: "#3987e5" }]);
    viewer.setView("iso");
    expect(handle.setView).toHaveBeenLastCalledWith("default");
  });

  it("works without WebGL2", () => {
    const { create } = fake(false);
    const viewer = new Viewer(document.createElement("div"), create);
    expect(viewer.available).toBe(false);
    expect(() => viewer.setView("iso")).not.toThrow();
  });
});
