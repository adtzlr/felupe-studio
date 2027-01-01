import type { SolveJob } from "./useSelection";
import { useRef, useState } from "preact/hooks";
import type { CurvesCache } from "../core/materialcurves";
import type { FitMaterial } from "../core/materialfit";
import type { MeshFiles } from "../core/meshfiles";
import type { ModelStore } from "../core/store";
import type { ScriptCommand } from "../core/templates";
import { Properties } from "./Properties";

interface Props {
  store: ModelStore;
  files: MeshFiles;
  /** Messages about the mesh files, by object name. */
  notes: Map<string, string[]>;
  selected?: string;
  onSelect: (id: string | undefined) => void;
  onClose: () => void;
  /** Show a script of the project in the script editor. */
  onEditScript: (name: string) => void;
  /** Create the missing script of an object and show it in the editor. */
  onCreateScript: (command: ScriptCommand) => void;
  /** Solve the selected job with the jobs that it starts from. */
  solveJob?: SolveJob;
  /** The force-stretch curves of the hyperelastic materials. */
  curves?: CurvesCache;
  /** Fits the parameters of a material on the measurements. */
  fitMaterial?: FitMaterial;
}

/** A sheet at a height above this share of its window snaps to the full height. */
const FULL = 0.75;
/** The least height of a sheet while it is dragged, in px. */
const LEAST = 120;
/** A move of the handle of this many px is a drag, not a tap. */
const SLOP = 4;

/**
 * The height of a sheet from the bottom: half or full, toggled by a tap on
 * its handle, or dragged and snapped to the nearer one.
 */
function useSheet() {
  const [full, setFull] = useState(false);
  // the height while the handle is dragged, in px
  const [drag, setDrag] = useState<number>();
  const sheet = useRef<HTMLElement>(null);
  const start = useRef<{ y: number; height: number; window: number }>(
    undefined,
  );
  const moved = useRef(false);
  const height = (y: number) => {
    const s = start.current!;
    return Math.min(s.window, Math.max(LEAST, s.height + s.y - y));
  };
  const handle = {
    "aria-expanded": full,
    onClick: () => {
      // the end of a drag is not a tap
      if (moved.current) moved.current = false;
      else setFull(!full);
    },
    onPointerDown: (event: PointerEvent) => {
      const element = sheet.current;
      if (!element) return;
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
      start.current = {
        y: event.clientY,
        height: element.getBoundingClientRect().height,
        window: element.parentElement?.clientHeight ?? window.innerHeight,
      };
      moved.current = false;
    },
    onPointerMove: (event: PointerEvent) => {
      if (!start.current) return;
      if (Math.abs(event.clientY - start.current.y) > SLOP) {
        moved.current = true;
      }
      if (moved.current) setDrag(height(event.clientY));
    },
    onPointerUp: (event: PointerEvent) => {
      if (!start.current) return;
      if (moved.current) {
        setFull(height(event.clientY) > FULL * start.current.window);
      }
      start.current = undefined;
      setDrag(undefined);
    },
    onPointerCancel: () => {
      start.current = undefined;
      moved.current = false;
      setDrag(undefined);
    },
  };
  return { full, drag, sheet, handle };
}

/**
 * The properties of the selected object in a panel on the right of the viewport
 *. It opens when an object is selected and can be closed. On a phone in
 * portrait it is a sheet from the bottom at half the height, with a handle to the
 * full height.
 */
export function Inspector({
  store,
  files,
  notes,
  selected,
  onSelect,
  onClose,
  onEditScript,
  onCreateScript,
  solveJob,
  curves,
  fitMaterial,
}: Props) {
  const { full, drag, sheet, handle } = useSheet();
  return (
    <section
      ref={sheet}
      class={[
        "panel properties inspector",
        full && "full",
        drag !== undefined && "dragging",
      ]
        .filter(Boolean)
        .join(" ")}
      style={drag === undefined ? undefined : { height: `${drag}px` }}
      aria-label="Properties"
    >
      {/* the handle of the sheet of a phone in portrait, hidden elsewhere */}
      <button
        type="button"
        class="sheet-handle"
        aria-label="Full height"
        title={
          full
            ? "Half height, to show the view above (or drag)"
            : "Full height (or drag)"
        }
        {...handle}
      />
      <div class="inspector-head">
        <h2 class="panel-title">Properties</h2>
        <button
          type="button"
          class="icon-button"
          aria-label="Close the properties"
          title="Close the properties. Click an object to open them again"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <Properties
        store={store}
        files={files}
        notes={notes}
        selected={selected}
        onSelect={onSelect}
        onEditScript={onEditScript}
        onCreateScript={onCreateScript}
        solveJob={solveJob}
        curves={curves}
        fitMaterial={fitMaterial}
      />
    </section>
  );
}
