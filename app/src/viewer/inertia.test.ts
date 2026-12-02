// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  atRest,
  type Camera,
  coast,
  HALF_LIFE,
  Inertia,
  MAX_ROTATION,
  REST,
  REST_VELOCITY,
  rotated,
  rotationBetween,
  sampleOf,
  velocityOf,
} from "./inertia";

type Vec3 = [number, number, number];
type Basis = [Vec3, Vec3, Vec3];

const IDENTITY: Basis = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

const camera = (): Camera => ({
  basis: IDENTITY.map((row) => [...row]),
  target: [0, 0, 0],
  radius: 1,
  zoom: 1,
});

const angleOf = (a: Basis, b: Basis) => Math.hypot(...rotationBetween(a, b));

describe("the rotation of the camera frame", () => {
  it("is taken from two bases and applied again to the first one", () => {
    const vector: Vec3 = [0.1, -0.3, 0.2];
    const turned = rotated(IDENTITY, vector);
    const found = rotationBetween(IDENTITY, turned);
    found.forEach((v, i) => expect(v).toBeCloseTo(vector[i], 10));
    // a turned basis turns on by the same vector, in its own frame
    const twice = rotated(turned, vector);
    expect(angleOf(IDENTITY, twice)).toBeCloseTo(Math.hypot(...vector) * 2, 6);
  });

  it("keeps the basis orthonormal and right-handed", () => {
    let basis: Basis = IDENTITY;
    for (let i = 0; i < 1000; i++) basis = rotated(basis, [0.01, 0.02, 0.003]);
    const [right, up, back] = basis;
    const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    expect(dot(right, right)).toBeCloseTo(1, 12);
    expect(dot(up, up)).toBeCloseTo(1, 12);
    expect(dot(right, up)).toBeCloseTo(0, 12);
    // back = right × up
    expect(back[0]).toBeCloseTo(right[1] * up[2] - right[2] * up[1], 12);
    expect(back[1]).toBeCloseTo(right[2] * up[0] - right[0] * up[2], 12);
    expect(back[2]).toBeCloseTo(right[0] * up[1] - right[1] * up[0], 12);
  });

  it("is none for the same basis", () => {
    expect(rotationBetween(IDENTITY, IDENTITY)).toEqual([0, 0, 0]);
  });
});

describe("the velocity of a drag", () => {
  const drag = (
    times: number[],
    step = 0.02,
  ): ReturnType<typeof sampleOf>[] => {
    const c = camera();
    return times.map((time) => {
      c.basis = rotated(c.basis as Basis, [0, step, 0]);
      c.target = [c.target[0] + 0.1, 0, 0];
      c.zoom *= 1.01;
      return sampleOf(c, time);
    });
  };

  it("is the change of the camera over the last moments", () => {
    const samples = drag([0, 16, 32, 48, 64]);
    const v = velocityOf(samples, 70, 1, 1, 600);
    // 0.02 rad every 16 ms
    expect(v.rotation[1]).toBeCloseTo(0.02 / 16, 6);
    expect(v.pan[0]).toBeCloseTo(0.1 / 16, 6);
    expect(v.zoom).toBeCloseTo(Math.log(1.01) / 16, 6);
  });

  it("is none if the pointer rested before the release", () => {
    const samples = drag([0, 16, 32, 48, 64]);
    expect(velocityOf(samples, 64 + REST + 1, 1, 1, 600)).toEqual(
      REST_VELOCITY,
    );
  });

  it("is none without a move, and for one move uses the sample before it", () => {
    expect(velocityOf([], 10, 1, 1, 600)).toEqual(REST_VELOCITY);
    const samples = drag([0, 150]);
    const v = velocityOf(samples, 160, 1, 1, 600);
    expect(v.rotation[1]).toBeGreaterThan(0);
  });

  it("is limited, so that a flick does not spin on far", () => {
    const samples = drag([0, 16], 1);
    const v = velocityOf(samples, 20, 1, 1, 600);
    expect(Math.hypot(...v.rotation)).toBeCloseTo(MAX_ROTATION, 10);
  });
});

describe("the movement after the release", () => {
  const run = (frame: number, time: number) => {
    const c = camera();
    let v = { ...REST_VELOCITY, rotation: [0, 0.004, 0] as Vec3 };
    v = { ...v, pan: [0.001, 0, 0], zoom: 0.001 };
    for (let t = 0; t < time; t += frame) v = coast(c, v, frame);
    return { c, v };
  };

  it("covers the same distance on displays of 60 and 120 Hz", () => {
    const slow = run(1000 / 60, 3000);
    const fast = run(1000 / 120, 3000);
    expect(angleOf(IDENTITY, slow.c.basis as Basis)).toBeCloseTo(
      angleOf(IDENTITY, fast.c.basis as Basis),
      3,
    );
    expect(slow.c.target[0]).toBeCloseTo(fast.c.target[0], 3);
    expect(slow.c.zoom).toBeCloseTo(fast.c.zoom, 3);
  });

  it("covers the distance of the integral: the velocity times the decay time", () => {
    const { c } = run(1000 / 120, 10_000);
    const tau = HALF_LIFE / Math.LN2;
    expect(angleOf(IDENTITY, c.basis as Basis)).toBeCloseTo(0.004 * tau, 2);
    expect(c.target[0]).toBeCloseTo(0.001 * tau, 3);
    expect(Math.log(c.zoom)).toBeCloseTo(0.001 * tau, 3);
  });

  it("slows down by half in the half-life", () => {
    const c = camera();
    let v = {
      rotation: [0, 0.004, 0] as Vec3,
      pan: [0, 0, 0] as Vec3,
      zoom: 0,
    };
    // in steps of a fifth of it, shorter than the longest step of a frame
    const step = HALF_LIFE / 5;
    for (let i = 0; i < 5; i++) v = coast(c, v, step);
    expect(v.rotation[1]).toBeCloseTo(0.002, 10);
  });

  it("takes a long pause (a hidden page) as one short step", () => {
    const long = coast(camera(), { ...REST_VELOCITY, zoom: 0.001 }, 5000);
    const short = coast(camera(), { ...REST_VELOCITY, zoom: 0.001 }, 50);
    expect(long.zoom).toBe(short.zoom);
  });

  it("comes to rest", () => {
    const { v, c } = run(16, 6000);
    expect(atRest(v, c.radius, c.zoom, 600)).toBe(true);
    expect(atRest({ ...REST_VELOCITY, zoom: 0.001 }, 1, 1, 600)).toBe(false);
  });

  it("stays in the limits of the zoom", () => {
    const c = camera();
    c.zoom = 199;
    const v = coast(c, { ...REST_VELOCITY, zoom: 0.003 }, 50);
    expect(c.zoom).toBeLessThanOrEqual(200);
    c.zoom = 200;
    expect(coast(c, v, 50).zoom).toBe(0);
  });
});

describe("the inertia of a viewer", () => {
  let root: HTMLElement;
  let cam: Camera;
  let redraws: number;
  let inertia: Inertia;
  let frames: ((time: number) => void)[];
  let reduced: boolean;
  let id = 0;

  const event = (type: string, time: number, pointerId = 1) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(e, { pointerId });
    Object.defineProperty(e, "timeStamp", { value: time });
    return e;
  };
  const canvas = () => root.querySelector("canvas") as HTMLCanvasElement;
  /** A drag of the pointer: the viewer turns the camera in its own listener. */
  const drag = (moves: number, step = 16, pointerId = 1) => {
    canvas().dispatchEvent(event("pointerdown", 0, pointerId));
    for (let i = 1; i <= moves; i++) {
      cam.basis = rotated(cam.basis as Basis, [0, 0.03, 0]);
      canvas().dispatchEvent(event("pointermove", i * step, pointerId));
    }
    return moves * step;
  };
  const release = (time: number, pointerId = 1) =>
    canvas().dispatchEvent(event("pointerup", time, pointerId));
  const play = (until: number, step = 16) => {
    let now = 0;
    while (frames.length && now < until) {
      now += step;
      const next = frames.splice(0);
      next.forEach((f) => f(now));
    }
  };

  beforeEach(() => {
    id = 0;
    root = document.createElement("div");
    root.appendChild(document.createElement("canvas"));
    cam = camera();
    redraws = 0;
    frames = [];
    reduced = false;
    Object.defineProperty(canvas(), "clientHeight", { value: 600 });
    vi.stubGlobal("requestAnimationFrame", (f: (time: number) => void) => {
      frames.push(f);
      return ++id;
    });
    vi.stubGlobal("cancelAnimationFrame", (n: number) => {
      void n;
      frames = [];
    });
    vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
    inertia = new Inertia(
      { root, camera: cam, redraw: () => redraws++ } as never,
      root,
    );
  });
  afterEach(() => {
    inertia.dispose();
    vi.unstubAllGlobals();
  });

  it("turns the camera on after a quick drag, and comes to rest", () => {
    const end = drag(6);
    release(end + 2);
    expect(inertia.moving).toBe(true);
    const before = cam.basis.map((row) => [...row]);
    play(8000, 16);
    expect(cam.basis).not.toEqual(before);
    expect(redraws).toBeGreaterThan(5);
    expect(inertia.moving).toBe(false);
    // no frame is drawn for a model at rest
    const drawn = redraws;
    play(100);
    expect(redraws).toBe(drawn);
  });

  it("does not move on after a drag that rested before the release", () => {
    const end = drag(6);
    release(end + REST + 10);
    expect(inertia.moving).toBe(false);
  });

  it("does not move on after a click", () => {
    canvas().dispatchEvent(event("pointerdown", 0));
    release(30);
    expect(inertia.moving).toBe(false);
  });

  it("is stopped by a press, the wheel and a double click", () => {
    for (const type of ["pointerdown", "wheel", "dblclick"]) {
      const end = drag(6);
      release(end + 2);
      expect(inertia.moving).toBe(true);
      canvas().dispatchEvent(event(type, end + 20, 2));
      expect(inertia.moving).toBe(false);
      canvas().dispatchEvent(event("pointerup", end + 30, 2));
    }
  });

  it("is stopped by a camera that was moved by someone else, e.g. a view", () => {
    const end = drag(6);
    release(end + 2);
    cam.zoom = 3;
    play(64);
    expect(inertia.moving).toBe(false);
  });

  it("is stopped by stop(), as before a picture", () => {
    const end = drag(6);
    release(end + 2);
    inertia.stop();
    expect(inertia.moving).toBe(false);
    expect(frames).toEqual([]);
  });

  it("is off when set off, and with reduced motion", () => {
    inertia.setEnabled(false);
    release(drag(6) + 2);
    expect(inertia.moving).toBe(false);
    inertia.setEnabled(true);
    reduced = true;
    release(drag(6) + 2);
    expect(inertia.moving).toBe(false);
    reduced = false;
    release(drag(6) + 2);
    expect(inertia.moving).toBe(true);
  });

  it("waits for the last finger of a pinch", () => {
    canvas().dispatchEvent(event("pointerdown", 0, 1));
    canvas().dispatchEvent(event("pointerdown", 0, 2));
    for (let i = 1; i <= 6; i++) {
      cam.basis = rotated(cam.basis as Basis, [0, 0.03, 0]);
      canvas().dispatchEvent(event("pointermove", i * 16, 1));
    }
    release(100, 2);
    expect(inertia.moving).toBe(false);
    release(102, 1);
    expect(inertia.moving).toBe(true);
  });

  it("does not move on after a cancelled pointer, or when disposed", () => {
    drag(6);
    canvas().dispatchEvent(event("pointercancel", 100));
    expect(inertia.moving).toBe(false);
    release(drag(6) + 2);
    expect(inertia.moving).toBe(true);
    inertia.dispose();
    expect(inertia.moving).toBe(false);
    release(drag(6) + 2);
    expect(inertia.moving).toBe(false);
  });
});
