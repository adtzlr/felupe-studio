// The inertia of the view (#513): after a drag, the rotation, the pan and the zoom of
// the camera go on and slow down, instead of stopping with the pointer. The
// vendored viewer moves the camera while a pointer moves and keeps no velocity, so
// this module reads the camera it left after every move, takes the velocity from
// the last moments of the drag, and moves the camera on in every animation frame
// after the release. It does not tell the drags apart (rotate, pan, pinch): what
// the viewer did to the camera in the last moments continues.
import type { ViewerHandle } from "../vendor/felupe-viewer/viewer.js";

type Vec3 = [number, number, number];
type Basis = [Vec3, Vec3, Vec3];

/** The half-life of the velocity (ms): it halves every 80 ms, a half second to rest. */
export const HALF_LIFE = 80;
/** The time constant of the exponential decay (ms). */
const TAU = HALF_LIFE / Math.LN2;
/** The moments before the release that give the velocity (ms). */
export const WINDOW = 100;
/** A pointer that rested this long (ms) before the release leaves no velocity. */
export const REST = 60;
/** The longest step of a frame (ms), e.g. after the page was hidden. */
const MAX_STEP = 50;
/** The shortest time (ms) that a velocity is taken over. */
const MIN_SPAN = 8;
/** The fastest rotation (rad/ms), pan (heights of the view/ms) and zoom (ln/ms). */
export const MAX_ROTATION = 0.006;
export const MAX_PAN = 0.003;
export const MAX_ZOOM = 0.003;
/** What is left to go, below which the movement stops: rad, px and ln. */
const REST_ROTATION = 0.006;
const REST_PAN = 0.5;
const REST_ZOOM = 0.004;
/** The limits of the zoom of the vendored viewer. */
const ZOOM = [0.05, 200] as const;

/** The camera as the viewer keeps it. */
export interface Camera {
  basis: number[][];
  target: number[];
  radius: number;
  zoom: number;
}

/** The camera at a time of a drag. */
export interface Sample {
  time: number;
  basis: Basis;
  target: Vec3;
  zoom: number;
}

/**
 * The velocity of the camera: the rotation as a rotation vector of the camera
 * frame (rad/ms), the pan of the target (units of the model/ms), and the zoom as
 * the rate of its logarithm (1/ms).
 */
export interface Velocity {
  rotation: Vec3;
  pan: Vec3;
  zoom: number;
}

export const REST_VELOCITY: Velocity = {
  rotation: [0, 0, 0],
  pan: [0, 0, 0],
  zoom: 0,
};

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3): Vec3 => {
  const n = length(a);
  return n > 0 ? scale(a, 1 / n) : a;
};

/** A snapshot of the camera, for the samples of a drag. */
export function sampleOf(camera: Camera, time: number): Sample {
  return {
    time,
    basis: camera.basis.map((row) => [...row]) as Basis,
    target: [...camera.target] as Vec3,
    zoom: camera.zoom,
  };
}

/**
 * The rotation of the camera frame between two bases (rows: the axes of the
 * camera): a rotation vector, the axis times the angle (rad) in the first frame.
 */
export function rotationBetween(from: Basis, to: Basis): Vec3 {
  // D = to · fromᵀ turns the coordinates of the first frame into those of the second
  const d = to.map((row) => from.map((axis) => dot(row as Vec3, axis)));
  const sin: Vec3 = [
    (d[2][1] - d[1][2]) / 2,
    (d[0][2] - d[2][0]) / 2,
    (d[1][0] - d[0][1]) / 2,
  ];
  const cos = (d[0][0] + d[1][1] + d[2][2] - 1) / 2;
  const angle = Math.atan2(length(sin), cos);
  return length(sin) > 1e-12 ? scale(unit(sin), angle) : [0, 0, 0];
}

/** The basis, turned about a rotation vector of its own frame (Rodrigues). */
export function rotated(basis: Basis, vector: Vec3): Basis {
  const angle = length(vector);
  if (angle === 0) return basis;
  const axis = unit(vector);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // the new axes of the camera, as the old axes turned by the inverse rotation
  // (the scene turns, the camera frame follows): the rows of D · basis
  const turn = (v: Vec3): Vec3 => {
    const k = cross(axis, v);
    const p = dot(axis, v) * (1 - c);
    return [
      v[0] * c + k[0] * s + axis[0] * p,
      v[1] * c + k[1] * s + axis[1] * p,
      v[2] * c + k[2] * s + axis[2] * p,
    ];
  };
  // D acts on the coordinates of the camera frame: row i of D · basis is the sum
  // of the rows of the basis, weighted by row i of D
  const columns = [turn([1, 0, 0]), turn([0, 1, 0]), turn([0, 0, 1])];
  const rows = [0, 1, 2].map((i) =>
    [0, 1, 2].reduce(
      (sum: Vec3, j) => [
        sum[0] + columns[j][i] * basis[j][0],
        sum[1] + columns[j][i] * basis[j][1],
        sum[2] + columns[j][i] * basis[j][2],
      ],
      [0, 0, 0],
    ),
  ) as Basis;
  // no drift: orthonormal again, right-handed like the viewer (back = right × up)
  const right = unit(rows[0]);
  const up = unit(
    rows[1].map((v, i) => v - dot(rows[1], right) * right[i]) as Vec3,
  );
  return [right, up, cross(right, up)];
}

/**
 * The velocity of the camera at the release of the pointer at `time`: the change
 * over the last moments (`WINDOW`) of the samples, or none if the camera rested for
 * `REST` before the release, or if a single sample is all there is. The velocities
 * are limited, so that a flick does not spin on far; `height` is the height of the
 * view in px, for the pan.
 */
export function velocityOf(
  samples: readonly Sample[],
  time: number,
  radius: number,
  zoom: number,
  height: number,
): Velocity {
  const last = samples.at(-1);
  if (!last || time - last.time > REST) return REST_VELOCITY;
  const inside = samples.filter((s) => s.time >= time - WINDOW);
  let first = inside[0];
  // a single move in the window: from the sample before it
  if (!first || first === last) {
    const before = samples.at(-2);
    if (!before) return REST_VELOCITY;
    first = before;
  }
  const span = Math.max(last.time - first.time, MIN_SPAN);
  const rotation = rotationBetween(first.basis, last.basis);
  const pan = last.target.map((v, i) => v - first.target[i]) as Vec3;
  const grow = Math.log(last.zoom / first.zoom);
  const limit = (v: Vec3, max: number): Vec3 => {
    const n = length(v);
    return n > max ? scale(v, max / n) : v;
  };
  // the limit of the pan: some heights of the view per second
  const perPx = (2.2 * radius) / zoom / Math.max(height, 1);
  return {
    rotation: limit(scale(rotation, 1 / span), MAX_ROTATION),
    pan: limit(scale(pan, 1 / span), MAX_PAN * height * perPx),
    zoom: Math.min(Math.max(grow / span, -MAX_ZOOM), MAX_ZOOM),
  };
}

/** What is left to go with this velocity: the rotation (rad), pan (px), zoom (ln). */
export function remaining(
  v: Velocity,
  radius: number,
  zoom: number,
  height: number,
): { rotation: number; pan: number; zoom: number } {
  const perPx = (2.2 * radius) / zoom / Math.max(height, 1);
  return {
    rotation: length(v.rotation) * TAU,
    pan: (length(v.pan) / perPx) * TAU,
    zoom: Math.abs(v.zoom) * TAU,
  };
}

/** Whether the movement is over: nothing worth drawing is left to go. */
export function atRest(
  v: Velocity,
  radius: number,
  zoom: number,
  height: number,
): boolean {
  const left = remaining(v, radius, zoom, height);
  return (
    left.rotation < REST_ROTATION &&
    left.pan < REST_PAN &&
    left.zoom < REST_ZOOM
  );
}

/**
 * Move the camera on by the time `dt` (ms), and return the slowed velocity. The
 * distance of a step is the integral of the decaying velocity, not its value at the
 * start, so the whole movement does not depend on the frame rate of the display.
 */
export function coast(camera: Camera, v: Velocity, dt: number): Velocity {
  const step = Math.min(dt, MAX_STEP);
  const decay = Math.exp(-step / TAU);
  const travel = TAU * (1 - decay);
  const basis = rotated(camera.basis as Basis, scale(v.rotation, travel));
  camera.basis = basis;
  camera.target = camera.target.map((t, i) => t + v.pan[i] * travel);
  const zoom = camera.zoom * Math.exp(v.zoom * travel);
  camera.zoom = Math.min(Math.max(zoom, ZOOM[0]), ZOOM[1]);
  const stopped = camera.zoom !== zoom;
  return {
    rotation: scale(v.rotation, decay),
    pan: scale(v.pan, decay),
    zoom: stopped ? 0 : v.zoom * decay,
  };
}

/** Whether the camera is still as the movement left it, to the precision of a float. */
function unchanged(camera: Camera, basis: Basis, zoom: number): boolean {
  return (
    camera.zoom === zoom &&
    camera.basis.every((row, i) => row.every((v, j) => v === basis[i][j]))
  );
}

/** The preference of the person for no motion, read when the pointer is released. */
export function reducedMotion(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * The inertia of a viewer: listens to its pointers, and moves its camera on after the
 * release of the last pointer. Everything that moves the camera otherwise (a press,
 * the wheel, a double click, the views, a new view of the camera) stops it.
 */
export class Inertia {
  private enabled = true;
  private samples: Sample[] = [];
  private pointers = new Set<number>();
  private velocity = REST_VELOCITY;
  private frame: number | undefined;
  private last = 0;
  /** The camera as the movement left it: if it differs, someone else moved it. */
  private left: { basis: Basis; zoom: number } | undefined;
  private readonly listeners: [string, (event: never) => void, boolean][];

  constructor(
    private readonly handle: ViewerHandle,
    private readonly root: HTMLElement,
  ) {
    const stop = () => this.stop();
    this.listeners = [
      ["pointerdown", (event: PointerEvent) => this.down(event), true],
      // after the viewer, which moves the camera in its own listener
      ["pointermove", (event: PointerEvent) => this.move(event), false],
      ["pointerup", (event: PointerEvent) => this.up(event), true],
      ["pointercancel", (event: PointerEvent) => this.up(event, true), true],
      ["wheel", stop, true],
      ["dblclick", stop, true],
    ];
    for (const [type, listener, capture] of this.listeners)
      root.addEventListener(type, listener as EventListener, capture);
  }

  /** The inertia is on (the default), or off: the movement stops with the pointer. */
  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.stop();
  }

  /** Stop the movement, e.g. before a view is set or a picture is taken. */
  stop(): void {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    this.velocity = REST_VELOCITY;
    this.left = undefined;
  }

  /** Whether the inertia is on. */
  get on(): boolean {
    return this.enabled;
  }

  /** Whether the camera moves on after a release. */
  get moving(): boolean {
    return this.frame !== undefined;
  }

  dispose(): void {
    this.stop();
    for (const [type, listener, capture] of this.listeners)
      this.root.removeEventListener(type, listener as EventListener, capture);
  }

  private down(event: PointerEvent) {
    this.stop();
    this.pointers.add(event.pointerId);
    this.samples = [];
  }

  private move(event: PointerEvent) {
    const camera = this.handle.camera;
    if (!camera || !this.pointers.has(event.pointerId)) return;
    this.samples.push(sampleOf(camera, event.timeStamp));
    // the moments that count, and one sample before them
    const keep = event.timeStamp - 2 * WINDOW;
    while (this.samples.length > 2 && this.samples[1].time < keep)
      this.samples.shift();
  }

  private up(event: PointerEvent, cancelled = false) {
    this.pointers.delete(event.pointerId);
    // a finger of a pinch that lifts first leaves the other one, which goes on
    if (this.pointers.size > 0) return;
    const camera = this.handle.camera;
    const samples = this.samples;
    this.samples = [];
    if (!camera || cancelled || !this.enabled || reducedMotion()) return;
    const canvas = this.root.querySelector("canvas");
    const height = canvas?.clientHeight ?? 0;
    const velocity = velocityOf(
      samples,
      event.timeStamp,
      camera.radius,
      camera.zoom,
      height,
    );
    if (atRest(velocity, camera.radius, camera.zoom, height)) return;
    this.velocity = velocity;
    this.last = event.timeStamp;
    this.left = {
      basis: camera.basis.map((row) => [...row]) as Basis,
      zoom: camera.zoom,
    };
    this.frame = requestAnimationFrame((now) => this.step(now));
  }

  private step(now: number) {
    this.frame = undefined;
    const camera = this.handle.camera;
    const left = this.left;
    if (!camera || !left || !unchanged(camera, left.basis, left.zoom)) {
      this.stop();
      return;
    }
    const dt = now - this.last;
    if (dt > 0) {
      this.last = now;
      this.velocity = coast(camera, this.velocity, dt);
      this.left = {
        basis: camera.basis.map((row) => [...row]) as Basis,
        zoom: camera.zoom,
      };
      this.handle.redraw?.();
    }
    const canvas = this.root.querySelector("canvas");
    if (
      atRest(
        this.velocity,
        camera.radius,
        camera.zoom,
        canvas?.clientHeight ?? 0,
      )
    ) {
      this.stop();
      return;
    }
    this.frame = requestAnimationFrame((time) => this.step(time));
  }
}
