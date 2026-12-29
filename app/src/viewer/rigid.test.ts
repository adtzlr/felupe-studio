import { describe, expect, it } from "vitest";
import type { Command } from "../core/resolved";
import { FADED, VIEW_COLORS } from "./palette";
import { contactPoints, extent, movedPoints, rigidShapes } from "./rigid";

const colors = VIEW_COLORS.dark;

// the nodes of a unit cube
const cube = [
  Float64Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1]),
  Float64Array.from([1, 1, 1, 0, 1, 1]),
];

const plate: Command = {
  command: "rigid.add",
  name: "plate",
  coordinates: [5, 5, 2],
  shape: { normal: [0, 0, -1] },
};
const roller: Command = {
  command: "rigid.add",
  name: "roller",
  coordinates: [0.5, 0.5, 3],
  shape: { radius: 2, axis: [1, 0, 0] },
};

/** The points of a flat array of positions. */
const points = (positions: Float32Array) =>
  Array.from({ length: positions.length / 3 }, (_, i) =>
    Array.from(positions.slice(3 * i, 3 * i + 3)),
  );

describe("rigid surfaces (#219)", () => {
  it("know the center and the size of the model", () => {
    const { center, size } = extent(cube);
    expect(center).toEqual([0.5, 0.5, 0.5]);
    expect(size).toBeCloseTo(Math.sqrt(3));
    expect(extent([])).toEqual({ size: 1 });
  });

  it("draw a plane around the model, with its normal", () => {
    const { faces, lines } = rigidShapes([plate], cube, { colors });
    expect(faces).toHaveLength(1);
    const corners = points(faces[0].positions);
    // a square in the plane z = 2, around the model (not the reference point)
    expect(corners.every((p) => p[2] === 2)).toBe(true);
    const half = 0.6 * Math.sqrt(3);
    const xs = corners.map((p) => p[0]);
    expect(Math.min(...xs)).toBeCloseTo(0.5 - half, 5);
    expect(Math.max(...xs)).toBeCloseTo(0.5 + half, 5);
    expect([...faces[0].triangles]).toEqual([0, 1, 2, 0, 2, 3]);
    expect(faces[0]).toMatchObject({ color: colors.rigid, opacity: 0.22 });
    // in the color of the light theme (#375)
    const light = rigidShapes([plate], cube, { colors: VIEW_COLORS.light });
    expect(light.faces[0].color).toBe(VIEW_COLORS.light.rigid);
    expect(light.lines[0].color).toBe(VIEW_COLORS.light.rigid);
    // the outline and the arrow of the normal at the reference point, downwards
    const [outline, arrow] = lines;
    expect(outline.positions).toHaveLength(4 * 6);
    expect(Array.from(arrow.positions.slice(0, 3))).toEqual([5, 5, 2]);
    expect(arrow.positions[5]).toBeLessThan(2);
    // faded if its contacts are off in the selected step (#393)
    const faded = rigidShapes([plate], cube, {
      colors,
      faded: new Set(["plate"]),
    });
    expect(faded.faces[0].opacity).toBeCloseTo(0.22 * FADED);
    expect(faded.lines.map((l) => l.opacity)).toEqual([FADED, FADED]);
    expect(lines.map((l) => l.opacity)).toEqual([undefined, undefined]);
  });

  it("draw a cylinder as a tube along the model", () => {
    const { faces, lines } = rigidShapes([roller], cube, {
      colors,
      selected: "roller",
    });
    const ring = points(faces[0].positions);
    // two rings of 48 points at the radius 2 about the axis x through (·, 0.5, 3)
    expect(ring).toHaveLength(96);
    for (const p of ring)
      expect(Math.hypot(p[1] - 0.5, p[2] - 3)).toBeCloseTo(2, 5);
    const xs = ring.map((p) => p[0]);
    expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(1, 5);
    // selected: highlighted, no arrow
    expect(faces[0]).toMatchObject({ color: colors.highlight, opacity: 0.4 });
    expect(lines).toHaveLength(1);
  });

  it("are hidden", () => {
    expect(
      rigidShapes([plate], cube, { colors, hidden: new Set(["plate"]) }),
    ).toEqual({ faces: [], lines: [] });
  });

  it("move with their reference point and turn about it", () => {
    const motion = { point: [1, 0, 0], displacement: [0, 0, 2] };
    expect(points(movedPoints([1, 0, 0, 3, 0, 0], motion))).toEqual([
      [1, 0, 2],
      [3, 0, 2],
    ]);
    const [center, end] = points(
      movedPoints([1, 0, 0, 3, 0, 0], {
        ...motion,
        rotation: [0, 0, Math.PI / 2],
      }),
    );
    expect(center).toEqual([1, 0, 2]);
    [1, 2, 2].forEach((x, k) => expect(end[k]).toBeCloseTo(x, 6));
  });

  it("have a line that shows the rotation of a cylinder", () => {
    const turning = { ...roller, rotation: "turn" } as Command;
    const [fixed, marked] = [roller, turning].map(
      (c) => rigidShapes([c], cube, { colors }).lines[0].positions,
    );
    const line = points(marked.slice(fixed.length));
    // along the axis x at the radius 2
    expect(line).toHaveLength(2);
    expect(line[0].slice(1)).toEqual(line[1].slice(1));
    expect(Math.hypot(line[0][1] - 0.5, line[0][2] - 3)).toBeCloseTo(2, 5);
  });

  it("are flat in the xy-plane of a 2D model (#175)", () => {
    const settings = {
      command: "model.settings",
      name: "settings",
      analysis: "plane-strain",
    } as Command;
    const flat = [Float64Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0])];
    const wall: Command = {
      command: "rigid.add",
      name: "wall",
      coordinates: [1, 0, 0],
      shape: { normal: [-1, 0, 0] },
    };
    const wheel: Command = {
      command: "rigid.add",
      name: "wheel",
      coordinates: [0.5, 2, 0],
      shape: { radius: 0.5, axis: [0, 0, 1] },
    };
    const { faces } = rigidShapes([settings, wall, wheel], flat, { colors });
    const [strip, disc] = faces.map((f) => points(f.positions));
    expect([...strip, ...disc].every((p) => p[2] === 0)).toBe(true);
    // the strip along the line x = 1, on the rigid side (x > 1)
    expect(strip.every((p) => p[0] >= 1 - 1e-6)).toBe(true);
    expect(Math.max(...strip.map((p) => p[1]))).toBeGreaterThan(1);
    // the disc of the roller, within its radius
    expect(
      disc.every((p) => Math.hypot(p[0] - 0.5, p[1] - 2) <= 0.5 + 1e-6),
    ).toBe(true);
  });

  it("know the points of a contact (#220)", () => {
    const top = {
      command: "pointset.add",
      name: "top",
      select: { axis: "z", value: 1 },
    } as Command;
    const contact = {
      command: "contact.add",
      name: "touch",
      points: "top",
      surface: "plate",
    } as Command & { command: "contact.add" };
    expect(contactPoints(contact, [top], cube, new Map())).toEqual([
      0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1,
    ]);
    expect(
      contactPoints({ ...contact, points: "none" }, [top], cube, new Map()),
    ).toEqual([]);
  });
});
