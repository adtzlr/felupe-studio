// The pointer over the results (#312): the value under the pointer (#101, #140),
// and the minimum or the maximum that a click selects (#140).
import {
  type Dispatch,
  type StateUpdater,
  useEffect,
  useRef,
  useState,
} from "preact/hooks";
import { storageKey } from "../brand";
import type { Vec3 } from "../viewer/picking";
import { cellOutline } from "../viewer/extremes";
import { type Probe, probeInfo } from "../viewer/probe";
import type { Viewer } from "../viewer/viewer";
import type { ResultScene } from "../worker/protocol";
import { type Extreme, extremeInfo, type Hover } from "./ResultsCards";

type ViewerRef = { current: Viewer | null };

/**
 * The selected minimum or maximum: a click on its marker selects it, a click
 * elsewhere into the view or Esc unselects it (#140). After the effect that makes
 * the viewer.
 */
export function usePinnedPick(
  viewer: ViewerRef,
  extremesShown: boolean,
  scene: ResultScene | undefined,
  [pinned, setPinned]: [
    Extreme | undefined,
    Dispatch<StateUpdater<Extreme | undefined>>,
  ],
) {
  const pinnedNow = useRef(pinned);
  pinnedNow.current = pinned;
  useEffect(() => {
    if (!extremesShown || !viewer.current) return;
    const off = viewer.current.onPick((_, click) => {
      const name = click.target?.startsWith("@")
        ? (click.target.slice(1) as Extreme)
        : undefined;
      setPinned((current) => (name && current !== name ? name : undefined));
    });
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (!pinnedNow.current) return;
      event.preventDefault();
      setPinned(undefined);
    };
    window.addEventListener("keydown", escape, true);
    return () => {
      off();
      window.removeEventListener("keydown", escape, true);
    };
  }, [extremesShown, scene]);
}

const PROBE_TIP = storageKey("tip.probe");

/**
 * The tip about reading values on a touch screen (#476): shown until it is
 * dismissed or the first value was read, once per browser.
 */
export function useProbeTip(
  coarse: boolean,
  read: boolean,
): [boolean, () => void] {
  const [seen, setSeen] = useState(() => {
    try {
      return localStorage.getItem(PROBE_TIP) === "seen";
    } catch {
      return false;
    }
  });
  const dismiss = () => {
    setSeen(true);
    try {
      localStorage.setItem(PROBE_TIP, "seen");
    } catch {
      // storage may be unavailable, e.g. in a private window
    }
  };
  // the first value read under a finger
  useEffect(() => {
    if (read && !seen) dismiss();
  }, [read]);
  return [coarse && !seen, dismiss];
}

/** A position of the pointer in a view of a size. */
interface At {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A point displaced like the surfaces. */
const displaced = (
  position: readonly number[],
  displacement: readonly number[],
  scale: number,
) => position.map((x, k) => x + scale * displacement[k]) as Vec3;

/** Remove the outline of the cell under the pointer. */
function clearOutline(viewer: Viewer | null) {
  if (!viewer) return;
  outlined.delete(viewer);
  viewer.setHoverOutline(undefined);
}

/** The cell that is outlined in a viewer, to draw the same outline only once. */
const outlined = new WeakMap<Viewer, string>();

/** Outline the cell of the hit triangle on the drawn surface, or none (#475). */
function outlineCell(
  viewer: Viewer,
  scene: ResultScene,
  scale: number,
  probe?: Probe,
) {
  const surface = probe && scene.surfaces[probe.surface];
  const cell = probe && surface ? surface.owners[probe.triangle] : undefined;
  const key = cell === undefined ? undefined : `${probe?.surface}:${cell}`;
  if (outlined.get(viewer) === key) return;
  if (key === undefined || !surface || cell === undefined) {
    outlined.delete(viewer);
    return viewer.setHoverOutline(undefined);
  }
  outlined.set(viewer, key);
  const { segments } = cellOutline(surface, cell, scale);
  viewer.setHoverOutline(
    segments.length ? Float32Array.from(segments) : undefined,
  );
}

/**
 * The value under the pointer: of the minimum or the maximum (#140), of a control
 * point (#101) or of the surface, with the ring of its point.
 */
function hoverAt(
  viewer: Viewer,
  scene: ResultScene,
  scale: number,
  { x, y, width, height }: At,
  touch = false,
): Hover | undefined {
  const target = viewer.targetAt(x, y, width, height);
  const extreme =
    target === "@min" || target === "@max"
      ? scene.extremes?.[target.slice(1) as Extreme]
      : undefined;
  if (extreme) {
    outlineCell(viewer, scene, scale);
    // a ring at a node, the outlines of a cell are drawn already
    const ring =
      extreme.at === "point"
        ? viewer.project(
            displaced(extreme.position, extreme.displacement, scale),
            width,
            height,
          )
        : undefined;
    return {
      x,
      y,
      width,
      ...(touch ? { touch } : {}),
      info: extremeInfo(scene, extreme),
      ...(ring ? { ring } : {}),
    };
  }
  const point = scene.points?.find((p) => p.name === target);
  if (point) {
    outlineCell(viewer, scene, scale);
    const position = displaced(point.position, point.displacement, scale);
    const ring = viewer.project(position, width, height);
    return { x, y, width, ...(touch ? { touch } : {}), point, ring };
  }
  const probe = viewer.probeAt(x, y, width, height);
  const info = probe && probeInfo(scene, probe);
  // the cell of a value of a cell is outlined, a value at a point has its ring
  outlineCell(viewer, scene, scale, info?.atPoint ? undefined : probe);
  if (!probe || !info) return undefined;
  const ring = info.atPoint
    ? viewer.project(probe.position, width, height)
    : undefined;
  return { x, y, width, ...(touch ? { touch } : {}), info, ring };
}

/** The value under the pointer, once per frame; none while the view is moved. */
export function useHover(
  host: { current: HTMLDivElement | null },
  viewer: ViewerRef,
  scene: ResultScene | undefined,
  scale: number | undefined,
): Hover | undefined {
  const [hover, setHover] = useState<Hover>();
  useEffect(() => {
    setHover(undefined);
    const element = host.current;
    if (!element || !scene) return;
    let frame = 0;
    let last: { x: number; y: number } | undefined;
    let touched = false;
    const update = () => {
      frame = 0;
      const canvas = element.querySelector("canvas");
      if (!last || !canvas || !viewer.current) return;
      const { width, height } = canvas.getBoundingClientRect();
      const at = { ...last, width, height };
      setHover(hoverAt(viewer.current, scene, scale ?? 1, at, touched));
    };
    const clear = () => {
      last = undefined;
      touched = false;
      clearOutline(viewer.current);
      setHover(undefined);
    };
    const move = (event: PointerEvent) => {
      if (event.buttons) return clear();
      const rect = element.getBoundingClientRect();
      last = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      frame ||= requestAnimationFrame(update);
    };
    // the value under a finger after a long press, which stays after the finger
    // is lifted, until the next tap into the view (#476)
    const off = viewer.current?.onProbe((point) => {
      const rect = element.getBoundingClientRect();
      last = { x: point.x - rect.left, y: point.y - rect.top };
      touched = true;
      frame ||= requestAnimationFrame(update);
    });
    element.addEventListener("pointermove", move);
    // a finger leaves the view when it is lifted: the value stays then (#476)
    const leave = (event: PointerEvent) => {
      if (event.pointerType !== "touch") clear();
    };
    element.addEventListener("pointerleave", leave);
    element.addEventListener("pointerdown", clear);
    element.addEventListener("wheel", clear, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      off?.();
      clearOutline(viewer.current);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerleave", leave);
      element.removeEventListener("pointerdown", clear);
      element.removeEventListener("wheel", clear);
    };
  }, [scene, scale]);

  return hover;
}
