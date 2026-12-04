// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  aligned,
  axisOf,
  MAX_STEP,
  PERIOD,
  SPEED,
  turned,
  Turntable,
} from "./turntable";

type Vec3 = [number, number, number];
type Basis = [Vec3, Vec3, Vec3];

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The default view of the viewer: a little from the right and from above. */
const OBLIQUE: Basis = (() => {
  const right: Vec3 = [Math.SQRT1_2, 0, -Math.SQRT1_2];
  const back: Vec3 = [0.5, Math.SQRT1_2, 0.5];
  const up: Vec3 = [
    back[1] * right[2] - back[2] * right[1],
    back[2] * right[0] - back[0] * right[2],
    back[0] * right[1] - back[1] * right[0],
  ];
  return [right, up, back];
})();

/** Orthonormal and right-handed: back = right × up. */
function expectBasis([right, up, back]: Basis) {
  expect(dot(right, right)).toBeCloseTo(1, 12);
  expect(dot(up, up)).toBeCloseTo(1, 12);
  expect(dot(right, up)).toBeCloseTo(0, 12);
  expect(back[0]).toBeCloseTo(right[1] * up[2] - right[2] * up[1], 12);
  expect(back[1]).toBeCloseTo(right[2] * up[0] - right[0] * up[2], 12);
  expect(back[2]).toBeCloseTo(right[0] * up[1] - right[1] * up[0], 12);
}

const close = (a: readonly number[], b: readonly number[], digits = 10) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));

describe("the turn of the camera (#585)", () => {
  it("turns about an axis of the model by the angle, keeping it", () => {
    const axis = axisOf(OBLIQUE, "up");
    const quarter = turned(OBLIQUE, axis, Math.PI / 2);
    expectBasis(quarter);
    // the axis stays the up of the view
    close(quarter[1], OBLIQUE[1]);
    // the direction of view turns by the angle about it
    expect(dot(quarter[2], OBLIQUE[2])).toBeCloseTo(0, 10);
    close(quarter[2], [
      axis[1] * OBLIQUE[2][2] - axis[2] * OBLIQUE[2][1],
      axis[2] * OBLIQUE[2][0] - axis[0] * OBLIQUE[2][2],
      axis[0] * OBLIQUE[2][1] - axis[1] * OBLIQUE[2][0],
    ]);
  });

  it("stays orthonormal over many small turns, and is round after one turn", () => {
    const axis: Vec3 = [0, 0, 1];
    let basis = aligned(OBLIQUE, axis);
    const start = basis;
    const steps = PERIOD / 16;
    for (let i = 0; i < steps; i++) basis = turned(basis, axis, SPEED * 16);
    expectBasis(basis);
    start.forEach((row, i) => close(basis[i], row, 8));
  });

  it("makes an axis of the model vertical in the view first", () => {
    const z = aligned(OBLIQUE, [0, 0, 1]);
    expectBasis(z);
    // up is z, or -z if that is nearer to the up of the view
    close(z[1], dot(OBLIQUE[1], [0, 0, 1]) < 0 ? [0, 0, -1] : [0, 0, 1]);
    // the camera looks from where it looked, in the plane normal to the axis
    expect(z[2][2]).toBeCloseTo(0, 12);
    expect(dot(z[2], OBLIQUE[2])).toBeGreaterThan(0.5);
    // y is the up of the default view already
    const y = aligned(OBLIQUE, [0, 1, 0]);
    close(y[1], [0, 1, 0]);
  });

  it("aligns a view along the axis by its up", () => {
    // onto the xy-plane, turned about z: looking along the axis
    const onto: Basis = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    const z = aligned(onto, [0, 0, 1]);
    expectBasis(z);
    close(z[1], [0, 0, 1]);
    close(z[2], [0, -1, 0]);
  });
});

describe("Turntable", () => {
  let frames: ((time: number) => void)[];
  let root: HTMLElement;
  let cam: {
    basis: number[][];
    target: number[];
    radius: number;
    zoom: number;
  };
  let redraws: number;
  let table: Turntable;
  let changes: boolean[];

  const play = (from: number, to: number, step = 16) => {
    for (let now = from; now <= to; now += step) {
      const next = frames;
      frames = [];
      next.forEach((f) => f(now));
    }
  };

  beforeEach(() => {
    root = document.createElement("div");
    cam = {
      basis: OBLIQUE.map((row) => [...row]),
      target: [0, 0, 0],
      radius: 1,
      zoom: 1,
    };
    redraws = 0;
    frames = [];
    changes = [];
    vi.stubGlobal("requestAnimationFrame", (f: (time: number) => void) => {
      frames.push(f);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {
      frames = [];
    });
    table = new Turntable({
      root,
      camera: cam,
      redraw: () => redraws++,
    } as never);
    table.onChange((turning) => changes.push(turning));
  });
  afterEach(() => {
    table.dispose();
    vi.unstubAllGlobals();
  });

  it("turns the camera steadily about the up of the view", () => {
    table.start("up");
    expect(table.turning).toBe(true);
    expect(changes).toEqual([true]);
    play(1000, 2000);
    expect(redraws).toBeGreaterThan(50);
    // the up stays, the view turned by the speed over the time
    close(cam.basis[1], OBLIQUE[1]);
    const angle = Math.acos(dot(cam.basis[2] as Vec3, OBLIQUE[2]));
    expect(angle).toBeCloseTo(SPEED * 1000, 2);
  });

  it("caps a long frame, e.g. of a hidden page", () => {
    table.start("up");
    play(0, 0);
    play(10_000, 10_000);
    const angle = Math.acos(dot(cam.basis[2] as Vec3, OBLIQUE[2]));
    expect(angle).toBeCloseTo(SPEED * MAX_STEP, 6);
  });

  it("turns about z after making it vertical", () => {
    table.start("z");
    expect(redraws).toBe(1);
    play(0, 500);
    expect(Math.abs(cam.basis[1][2])).toBeCloseTo(1, 12);
    expect(cam.basis[2][2]).toBeCloseTo(0, 12);
  });

  it("stops with a press in the view, or a turn by someone else", () => {
    table.start("up");
    play(0, 100);
    root.dispatchEvent(new Event("pointerdown"));
    expect(table.turning).toBe(false);
    expect(changes).toEqual([true, false]);
    expect(frames).toEqual([]);

    // e.g. a view of Views
    table.start("up");
    play(200, 300);
    cam.basis = OBLIQUE.map((row) => [...row]);
    play(316, 332);
    expect(table.turning).toBe(false);
    expect(changes).toEqual([true, false, true, false]);
  });

  it("keeps turning while the camera zooms or pans", () => {
    table.start("up");
    play(0, 100);
    cam.zoom = 2;
    cam.target = [1, 2, 3];
    play(116, 300);
    expect(table.turning).toBe(true);
    table.stop();
    table.stop();
    expect(changes).toEqual([true, false]);
  });
});
