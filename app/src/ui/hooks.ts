import { useEffect, useRef, useState } from "preact/hooks";
import {
  dialogOpen,
  isTyping,
  matches,
  type ShortcutId,
} from "../core/shortcuts";
import { VIEWS, type Viewer } from "../viewer/viewer";
import { toggleTurn } from "./TurnButton";
import type { JobRun, JobRunner } from "../core/jobs";
import type { MeshFiles } from "../core/meshfiles";
import type { ModelStore } from "../core/store";
import type { RuntimeClient, Ready } from "../worker/client";

/** Re-render the component after every change of the store. */
export function useStore(store: ModelStore): ModelStore {
  const [, setVersion] = useState(0);
  useEffect(() => store.subscribe(() => setVersion((n) => n + 1)), [store]);
  return store;
}

/** Re-render the component after every change of the mesh files. */
export function useMeshFiles(files: MeshFiles): MeshFiles {
  const [, setVersion] = useState(0);
  useEffect(() => files.subscribe(() => setVersion((n) => n + 1)), [files]);
  return files;
}

export type Runtime = (
  | { state: "loading" }
  | { state: "ready"; ready: Ready; seconds: number }
  | { state: "error"; message: string }
) & {
  /** Python of this computer (`felupe-studio serve`, #240), not Pyodide. */
  local?: boolean;
};

/** State of the Python runtime (Pyodide and FElupe) of the client. */
export function useRuntime(client: RuntimeClient | undefined): Runtime {
  const [runtime, setRuntime] = useState<Runtime>({
    state: "loading",
    local: client?.local,
  });
  useEffect(() => {
    if (!client) return;
    const local = client.local;
    let generation = 0;
    const follow = () => {
      const current = ++generation;
      const active = () => current === generation;
      const started = performance.now();
      setRuntime({ state: "loading", local });
      client.ready.then(
        (ready) =>
          active() &&
          setRuntime({
            state: "ready",
            ready,
            seconds: (performance.now() - started) / 1000,
            local,
          }),
        (error: Error) =>
          active() &&
          setRuntime({ state: "error", message: error.message, local }),
      );
    };
    follow();
    // a restart (e.g. a cancelled job) loads Python again
    const unsubscribe = client.onRestart(follow);
    return () => {
      generation = -1;
      unsubscribe();
    };
  }, [client]);
  return runtime;
}

/**
 * The linear solvers of the runtime as issues of the jobs of the model (#308), e.g.
 * PARDISO in the browser; kept while a restart loads the same runtime again.
 */
export function useCapabilities(store: ModelStore, runtime: Runtime): void {
  const capabilities =
    runtime.state === "ready" ? runtime.ready.capabilities : undefined;
  useEffect(() => {
    if (capabilities) store.setCapabilities(capabilities);
  }, [store, capabilities]);
}

/** Re-render the component after every change of the run of the jobs. */
export function useJobs(jobs: JobRunner | undefined): JobRun {
  const [, setVersion] = useState(0);
  useEffect(() => jobs?.subscribe(() => setVersion((n) => n + 1)), [jobs]);
  return jobs?.run ?? { state: "idle" };
}

/**
 * The version of felupe_studio of the local runtime if it differs from that of the
 * app, e.g. of a clone with an older build (#240).
 */
export function otherVersion(runtime: Runtime): string | undefined {
  if (runtime.state !== "ready") return undefined;
  const version = runtime.ready.versions.felupe_studio;
  return version && version !== __APP_VERSION__ ? version : undefined;
}

export function runtimeText(runtime: Runtime): string {
  switch (runtime.state) {
    case "loading":
      return runtime.local
        ? "Starting the local Python …"
        : "Loading Python and FElupe …";
    case "ready": {
      const { felupe, python } = runtime.ready.versions;
      const seconds = `${runtime.seconds.toFixed(1)} s`;
      if (!runtime.local) return `FElupe ${felupe} ready (${seconds})`;
      const other = otherVersion(runtime);
      return (
        `FElupe ${felupe} ready, local Python ${python} (${seconds})` +
        (other ? ` · package ${other}, app ${__APP_VERSION__}` : "")
      );
    }
    case "error":
      // short in the status bar, the whole message in its details (#526)
      return runtime.local
        ? "The local Python is not reachable"
        : "Python could not be loaded";
  }
}

/** The whole message of a runtime that could not be loaded, and what helps (#526). */
export function runtimeError(
  runtime: Runtime,
): { message: string; hint?: string } | undefined {
  if (runtime.state !== "error") return undefined;
  return runtime.local
    ? { message: runtime.message }
    : {
        message: `Python could not be loaded: ${runtime.message}`,
        hint: "Python and FElupe are loaded into this browser when the app starts. Check the connection and reload the page; without internet access, run FElupe Studio on this computer with felupe-studio serve.",
      };
}

/**
 * The keys of a view (#129): F fits the model, 1 to 4 set the views, N shows or hides
 * the nodes, C the constraints of the results (#335), T turns the view (#585) and
 * Esc stops it; only in the shown view, not while typing, in a menu or in a dialog.
 */
export function useViewKeys(
  active: boolean,
  viewer: { current: Viewer | null },
  toggleNodes: () => void,
  toggleConstraints?: () => void,
): void {
  const toggle = useRef(toggleNodes);
  toggle.current = toggleNodes;
  const constraints = useRef(toggleConstraints);
  constraints.current = toggleConstraints;
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || dialogOpen() || isTyping(event.target))
        return;
      if (
        event.target instanceof Element &&
        event.target.closest('[role="menu"]')
      )
        return;
      const view = VIEWS.find((v) => matches(event, v.shortcut as ShortcutId));
      if (matches(event, "fit")) viewer.current?.fit();
      else if (view) viewer.current?.setView(view.id);
      else if (matches(event, "turn")) toggleTurn(viewer.current);
      else if (matches(event, "nodes")) toggle.current();
      else if (matches(event, "constraints") && constraints.current)
        constraints.current();
      else return;
      event.preventDefault();
    };
    // Esc stops a turn (#585) before it closes a drawer or clears the selection
    const onEscape = (event: KeyboardEvent) => {
      if (
        matches(event, "escape") &&
        viewer.current?.turning &&
        !dialogOpen() &&
        !isTyping(event.target) &&
        !(
          event.target instanceof Element &&
          event.target.closest('[role="menu"]')
        )
      ) {
        viewer.current.stopTurn();
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keydown", onEscape, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keydown", onEscape, true);
    };
  }, [active, viewer]);
}

/** Whether a media query matches, e.g. the narrow windows of the drawers (#131). */
export function useMedia(query: string): boolean {
  const media = () =>
    typeof window.matchMedia === "function"
      ? window.matchMedia(query)
      : undefined;
  const [matches, setMatches] = useState(() => media()?.matches ?? false);
  useEffect(() => {
    const list = media();
    if (!list) return;
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener?.("change", update);
    return () => list.removeEventListener?.("change", update);
  }, [query]);
  return matches;
}
