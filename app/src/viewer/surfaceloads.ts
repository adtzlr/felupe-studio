// Surface loads in the viewport (#702): an arrow at the center of every face of the
// face set in the direction of the traction, onto the face if the traction pushes
// into the body, away from it otherwise (a pull or a shear).
import type { Command, SurfaceLoadAdd } from "../core/resolved";
import { type SectionFaces, selectedFaces } from "./facesets";
import { FADED, type ViewColors } from "./palette";
import { arrowSegments, type Lines } from "./scene";

/** The most arrows of a surface load; more faces are thinned out. */
const LIMIT = 300;

/**
 * The arrows of the surface loads, with a length relative to the size of the model;
 * the selected surface load is highlighted, those that are off in a selected step
 * are faded (#393).
 */
export function surfaceLoadLines(
  commands: readonly Command[],
  sections: ReadonlyMap<string, SectionFaces>,
  {
    size,
    hidden = new Set<string>(),
    selected,
    colors,
    faded = new Set<string>(),
  }: {
    size: number;
    hidden?: ReadonlySet<string>;
    selected?: string;
    /** The colors of the view in its theme (#375). */
    colors: ViewColors;
    /** What is off in a selected step, drawn faded (#393). */
    faded?: ReadonlySet<string>;
  },
): Lines[] {
  const lines: Lines[] = [];
  for (const load of commands.filter(
    (c): c is SurfaceLoadAdd => c.command === "surfaceload.add",
  )) {
    if (hidden.has(load.name)) continue;
    const norm = Math.hypot(...load.traction);
    if (!(norm > 0)) continue;
    const set = commands.find((c) => c.name === load.faces);
    if (set?.command !== "faceset.add") continue;
    const of = sections.get(set.section);
    if (!of) continue;
    const faces = selectedFaces(set.select, of);
    const step = Math.max(1, faces.length / LIMIT);
    const chosen = Array.from(
      { length: Math.min(faces.length, LIMIT) },
      (_, i) => faces[Math.floor(i * step)],
    );
    const d = load.traction.map((t) => (t / norm) * 0.08 * size);
    const origins = new Float32Array(3 * chosen.length);
    const directions = new Float32Array(3 * chosen.length);
    chosen.forEach((f, i) => {
      const { center, normal } = of.faces[f];
      // onto the face if the traction points into the body, else from the face
      const onto = normal.reduce((sum, n, k) => sum + n * d[k], 0) < 0;
      for (let k = 0; k < 3; k++) {
        origins[3 * i + k] = center[k] - (onto ? d[k] : 0);
        directions[3 * i + k] = d[k];
      }
    });
    const isSelected = load.name === selected;
    lines.push({
      positions: arrowSegments({ origins, directions }),
      color: isSelected ? colors.highlight : colors.force,
      width: isSelected ? 3 : 2,
      ...(faded.has(load.name) ? { opacity: FADED } : {}),
    });
  }
  return lines;
}
