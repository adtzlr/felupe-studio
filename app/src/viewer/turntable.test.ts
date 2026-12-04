// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  aligned,
  axisOf,
  eased,
  MAX_STEP,
  PERIOD,
  RAMP,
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

  /** The angle (rad) between the direction of view and a basis. */
  const angleFrom = (basis: Basis) =>
    Math.acos(Math.min(dot(cam.basis[2] as Vec3, basis[2]), 1));
  const now = () => cam.basis.map((row) => [...row]) as Basis;

  it("turns the camera steadily about the up of the view", () => {
    table.start("up");
    expect(table.turning).toBe(true);
    expect(changes).toEqual([true]);
    play(1000, 4000);
    expect(redraws).toBeGreaterThan(150);
    // the up stays; the view turned by the speed over the time, less the half of
    // the time in which it sped up
    close(cam.basis[1], OBLIQUE[1]);
    expect(angleFrom(OBLIQUE)).toBeCloseTo(SPEED * (3000 - RAMP / 2), 2);
    // at full speed
    const before = now();
    // the last frame was at 3992
    play(4008, 4008);
    expect(angleFrom(before)).toBeCloseTo(SPEED * 16, 8);
  });

  it("starts smoothly, without a jerk", () => {
    expect(eased(0)).toBe(0);
    expect(eased(0.5)).toBe(0.5);
    expect(eased(1)).toBe(1);
    table.start("up");
    play(0, 96);
    expect(angleFrom(OBLIQUE)).toBeLessThan(SPEED * 96 * 0.05);
    expect(angleFrom(OBLIQUE)).toBeGreaterThan(0);
  });

  it("caps a long frame, e.g. of a hidden page", () => {
    table.start("up");
    play(0, 2000);
    const before = now();
    play(12_000, 12_000);
    expect(angleFrom(before)).toBeCloseTo(SPEED * MAX_STEP, 8);
  });

  it("slows down to rest after a smooth stop", () => {
    table.start("up");
    play(0, 2000);
    const before = now();
    table.stop(true);
    // the button is up at once, the camera moves on for a while
    expect(table.turning).toBe(false);
    expect(table.moving).toBe(true);
    expect(changes).toEqual([true, false]);
    play(2016, 2000 + RAMP + 100);
    expect(table.moving).toBe(false);
    expect(frames).toEqual([]);
    expect(angleFrom(before)).toBeCloseTo((SPEED * RAMP) / 2, 2);
    // then it rests
    const rest = now();
    play(4000, 4100);
    expect(cam.basis).toEqual(rest);
  });

  it("speeds up again from a turn that slows down", () => {
    table.start("up");
    play(0, 2000);
    table.stop(true);
    play(2016, 2400);
    table.start("up");
    expect(changes).toEqual([true, false, true]);
    const before = now();
    play(2416, 2416);
    // not from rest: faster than a new start
    expect(angleFrom(before)).toBeGreaterThan(SPEED * 16 * 0.3);
    play(2432, 4000);
    expect(table.turning).toBe(true);
  });

  it("stops at once without a smooth stop, also a turn that slows down", () => {
    table.start("up");
    play(0, 2000);
    table.stop();
    expect(table.moving).toBe(false);
    expect(frames).toEqual([]);
    table.start("up");
    play(2100, 3000);
    table.stop(true);
    play(3016, 3100);
    root.dispatchEvent(new Event("pointerdown"));
    expect(table.moving).toBe(false);
    expect(changes).toEqual([true, false, true, false]);
  });

  it("turns about z after making it vertical", () => {
    table.start("z");
    expect(redraws).toBe(1);
    play(0, 1500);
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
