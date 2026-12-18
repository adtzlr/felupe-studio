// Body forces in the viewport (#700): arrows in the direction of the acceleration,
// hanging from the faces of the section that face this direction, like the weight
// of a body under gravity.
import type { BodyForceAdd, Command } from "../core/resolved";
import type { SectionFaces } from "./facesets";
import { FADED, type ViewColors } from "./palette";
import { arrowSegments, type Lines } from "./scene";

/** The most arrows of a body force; more faces are thinned out. */
const LIMIT = 100;

/**
 * The arrows of the body forces, at the centers of the faces of their sections
 * whose outward normal is within 60° of the acceleration, with a length relative to
 * the size of the model; the selected body force is highlighted, those that are off
 * in a selected step are faded (#393).
 */
export function bodyForceLines(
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
  for (const force of commands.filter(
    (c): c is BodyForceAdd => c.command === "bodyforce.add",
  )) {
    if (hidden.has(force.name) || force.density === 0) continue;
    const of = sections.get(force.section);
    const norm = Math.hypot(...force.acceleration);
    if (!of || !(norm > 0)) continue;
    const unit = force.acceleration.map((a) => a / norm);
    const faces = of.faces.filter(
      (f) => f.normal.reduce((sum, n, k) => sum + n * unit[k], 0) > 0.5,
    );
    const step = Math.max(1, faces.length / LIMIT);
    const chosen = Array.from(
      { length: Math.min(faces.length, LIMIT) },
      (_, i) => faces[Math.floor(i * step)],
    );
    const length = 0.08 * size;
    const origins = new Float32Array(3 * chosen.length);
    const directions = new Float32Array(3 * chosen.length);
    chosen.forEach((f, i) => {
      origins.set(f.center, 3 * i);
      directions.set(
        unit.map((u) => u * length),
        3 * i,
      );
    });
    const isSelected = force.name === selected;
    lines.push({
      positions: arrowSegments({ origins, directions }),
      color: isSelected ? colors.highlight : colors.force,
      width: isSelected ? 3 : 2,
      ...(faded.has(force.name) ? { opacity: FADED } : {}),
    });
  }
  return lines;
}
