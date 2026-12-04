// The turntable of the view (#585): the camera turns slowly and steadily about an
// axis through its target, the center of the view, until it is stopped, e.g. to show
// a model or a contour of the results from all sides. The vendored viewer keeps the
// camera as its basis (the rows: right, up and back in the coordinates of the
// model), its target and its zoom, so a turn is a rotation of the basis about the
// axis in every animation frame, like the inertia (#513) moves it on after a drag.
import type { ViewerHandle } from "../vendor/felupe-viewer/viewer.js";

type Vec3 = [number, number, number];
type Basis = [Vec3, Vec3, Vec3];

/** The axis of a turn: the vertical of the view at the start, or an axis of the model. */
export type TurnAxis = "up" | "x" | "y" | "z";

/** The time of one turn (ms): slow enough to look at the model. */
export const PERIOD = 20_000;
/** The angular speed (rad/ms). */
export const SPEED = (2 * Math.PI) / PERIOD;
/** The longest step of a frame (ms), e.g. after the page was hidden: it pauses. */
export const MAX_STEP = 50;
/** The time (ms) in which a turn speeds up to its speed, or slows down to rest. */
export const RAMP = 1000;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const minus = (a: Vec3, b: Vec3): Vec3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
const unit = (a: Vec3): Vec3 => {
  const n = Math.hypot(a[0], a[1], a[2]);
  return n > 0 ? scale(a, 1 / n) : a;
};

/** The axes of the model by their names. */
const AXES: Record<Exclude<TurnAxis, "up">, Vec3> = {
  x: [1, 0, 0],
  y: [0, 1, 0],
  z: [0, 0, 1],
};

/** Orthonormal and right-handed again, like the viewer (back = right × up). */
function orthonormal(right: Vec3, up: Vec3): Basis {
  const r = unit(right);
  const u = unit(minus(up, scale(r, dot(up, r))));
  return [r, u, cross(r, u)];
}

/**
 * The basis of the camera turned about an axis of the model (a unit vector) by an
 * angle (rad), right-handed: the camera moves around the model, so the model seems
 * to turn the other way.
 */
export function turned(basis: Basis, axis: Vec3, angle: number): Basis {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // Rodrigues: v cos + (k × v) sin + k (k · v)(1 − cos)
  const turn = (v: Vec3): Vec3 => {
    const k = cross(axis, v);
    const p = dot(axis, v) * (1 - c);
    return [
      v[0] * c + k[0] * s + axis[0] * p,
      v[1] * c + k[1] * s + axis[1] * p,
      v[2] * c + k[2] * s + axis[2] * p,
    ];
  };
  return orthonormal(turn(basis[0]), turn(basis[1]));
}

/**
 * The basis with an axis of the model vertical in the view: up is the axis (or its
 * opposite, whichever is nearer to the up of the view), and the camera looks from
 * where it looked as far as it can, in the plane normal to the axis. Looking along
 * the axis, it tilts about its right axis instead.
 */
export function aligned(basis: Basis, axis: Vec3): Basis {
  const up = dot(basis[1], axis) < 0 ? scale(axis, -1) : axis;
  let back = minus(basis[2], scale(up, dot(basis[2], up)));
  // looking along the axis: the camera tilts by its right axis, so its old up
  // turns into the axis and it looks from the old bottom of the view
  if (Math.hypot(...back) < 1e-6)
    back = minus(scale(up, dot(basis[1], up)), basis[1]);
  back = unit(back);
  return [cross(up, back), up, back];
}

/** The axis of the model about which a turn goes, for the basis at its start. */
export function axisOf(basis: Basis, axis: TurnAxis): Vec3 {
  return axis === "up" ? unit(basis[1]) : AXES[axis];
}

/** Whether the basis of the camera is still as the turn left it. */
function unchanged(camera: { basis: number[][] }, basis: Basis): boolean {
  return camera.basis.every((row, i) => row.every((v, j) => v === basis[i][j]));
}

/** The smooth step of a ramp from 0 to 1: no jerk at its start and its end. */
export const eased = (level: number) => level * level * (3 - 2 * level);

/**
 * The turntable of a viewer: turns its camera in animation frames until it is
 * stopped. The turn starts smoothly, up to its speed within :data:`RAMP`, and a
 * smooth stop (e.g. with *Inertia* on) slows it down the same way. A press in the
 * view stops it at once (its drag and its inertia go on as before), and so does any
 * other change of the rotation of the camera, e.g. a view of *Views* or *Fit*; a
 * zoom with the wheel, a pan or a new scene keep it.
 */
export class Turntable {
  private frame: number | undefined;
  private last: number | undefined;
  private axis: Vec3 = [0, 1, 0];
  /** The turn is wanted: it speeds up to its speed, else it slows down to rest. */
  private wanted = false;
  /** The share of the speed, 0 to 1, before its smooth step. */
  private level = 0;
  /** The basis as the turn left it: if it differs, someone else turned the camera. */
  private left: Basis | undefined;
  private readonly listeners = new Set<(turning: boolean) => void>();
  private readonly onDown = () => this.stop();

  constructor(private readonly handle: ViewerHandle) {
    handle.root.addEventListener("pointerdown", this.onDown, true);
  }

  /** Whether the camera turns, not counting a turn that slows down to rest. */
  get turning(): boolean {
    return this.wanted;
  }

  /** Whether the camera moves, also while a stopped turn slows down. */
  get moving(): boolean {
    return this.left !== undefined;
  }

  /** Listen to the starts and the stops of the turn; returns the unsubscribe. */
  onChange(listener: (turning: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /**
   * Start to turn about an axis: about the vertical of the view, or about an axis
   * of the model, which is first made vertical in the view. A turn that slows down
   * speeds up again from where it is.
   */
  start(axis: TurnAxis): void {
    const camera = this.handle.camera;
    if (!camera || this.wanted) return;
    let basis = camera.basis as Basis;
    if (axis !== "up") {
      basis = aligned(basis, AXES[axis]);
      camera.basis = basis;
      this.handle.redraw?.();
    }
    this.axis = axisOf(basis, axis);
    this.left = camera.basis.map((row) => [...row]) as Basis;
    this.wanted = true;
    if (this.frame === undefined) {
      this.last = undefined;
      this.frame = requestAnimationFrame((now) => this.step(now));
    }
    this.listeners.forEach((listener) => listener(true));
  }

  /**
   * Stop the turn: at once, or `smooth`, slowing it down to rest within
   * :data:`RAMP`. A stop at once also ends a turn that slows down.
   */
  stop(smooth = false): void {
    const was = this.wanted;
    this.wanted = false;
    if (!smooth || this.level === 0) this.cancel();
    if (was) this.listeners.forEach((listener) => listener(false));
  }

  dispose(): void {
    this.cancel();
    this.wanted = false;
    this.listeners.clear();
    this.handle.root.removeEventListener("pointerdown", this.onDown, true);
  }

  private cancel() {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    this.left = undefined;
    this.level = 0;
  }

  private step(now: number) {
    this.frame = undefined;
    const camera = this.handle.camera;
    if (!camera || !this.left || !unchanged(camera, this.left)) {
      this.stop();
      return;
    }
    const dt =
      this.last === undefined ? 0 : Math.min(now - this.last, MAX_STEP);
    this.last = now;
    if (dt > 0) {
      const change = (this.wanted ? dt : -dt) / RAMP;
      this.level = Math.min(Math.max(this.level + change, 0), 1);
      const angle = SPEED * eased(this.level) * dt;
      camera.basis = turned(camera.basis as Basis, this.axis, angle);
      this.left = camera.basis.map((row) => [...row]) as Basis;
      this.handle.redraw?.();
      if (!this.wanted && this.level === 0) {
        this.cancel();
        return;
      }
    }
    this.frame = requestAnimationFrame((time) => this.step(time));
  }
}
