import { describe, expect, it } from "vitest";
import type { JobResult } from "../worker/protocol";
import type { Command } from "./commands";
import { DEFAULT_CURVE } from "./curve";
import {
  changedSinceRun,
  commandFields,
  curveSvg,
  escapeHtml,
  jobCurves,
  modelGroups,
  REPORT_CSS,
  reportHtml,
  type ReportInput,
} from "./report";
import { resolveCommands } from "./resolve";

// a bar of two materials, pulled at its right end, with a control point
const commands = [
  {
    command: "model.settings",
    name: "settings",
    units: { length: "mm", force: "N" },
  },
  {
    command: "parameter.add",
    name: "length",
    value: 30,
    quantity: "length",
    description: "Length of the bar",
  },
  { command: "mesh.import", name: "bar", file: "bar.msh" },
  { command: "cellset.from_file", name: "cells", mesh: "bar" },
  {
    command: "material.add",
    name: "rubber",
    model: "NeoHooke",
    parameters: { mu: 1 },
  },
  {
    command: "section.add",
    name: "body",
    cellset: "cells",
    material: "rubber",
    formulation: "u-p-J",
    bulk: 5000,
  },
  { command: "pointset.add", name: "left", select: { axis: "x", value: 0 } },
  {
    command: "pointset.add",
    name: "right",
    select: { axis: "x", value: "length" },
  },
  { command: "point.add", name: "tip", coordinates: ["length", 0, 0] },
  {
    command: "boundary.add",
    name: "fixed",
    pointset: "left",
    constrained: ["x", "y", "z"],
  },
  {
    command: "boundary.add",
    name: "pull",
    pointset: "right",
    constrained: ["x"],
  },
  {
    command: "step.add",
    name: "tension",
    ramp: { num: 2, items: [{ target: "pull", end: 15 }] },
  },
  { command: "job.add", name: "job", steps: ["tension"], curve: "pull" },
  { command: "job.add", name: "other", steps: ["tension"] },
] as unknown as Command[];

const result: JobResult = {
  substeps: 2,
  time: 1.25,
  x: [
    [7.5, 0, 0],
    [15, 0, 0],
  ],
  y: [
    [10, 0, 0],
    [20, 0, 0],
  ],
  points: {
    tip: {
      x: [
        [7.5, 0.1, 0],
        [15, 0.2, 0],
      ],
      y: [
        [0, 0, 0],
        [0, 0, 0],
      ],
    },
    turn: {
      x: [
        [0.1, 0, 0],
        [0.2, 0, 0],
      ],
      y: [
        [1, 0, 0],
        [2, 0, 0],
      ],
      rotation: true,
    },
  },
};

const run = {
  commands: resolveCommands(commands).commands,
  results: { job: result },
};

const input: ReportInput = {
  title: "bar <test>",
  date: "2026-12-11",
  version: "0.17.1",
  commands,
  run,
};

const byName = (name: string) => commands.find((c) => c.name === name)!;
const resolvedOf = (name: string) => run.commands.find((c) => c.name === name);

describe("the fields of the objects of the model (#631)", () => {
  it("shows the values of the fields with their units", () => {
    expect(commandFields(byName("body"), commands)).toEqual([
      { label: "Cell set", value: "cells" },
      { label: "Material", value: "rubber" },
      { label: "Formulation", value: "Automatic" },
      { label: "Bulk modulus", value: "5000 MPa" },
    ]);
    expect(commandFields(byName("rubber"), commands)).toContainEqual({
      label: "μ",
      value: "1 MPa",
    });
  });

  it("shows an expression with its value, and a variant by its label", () => {
    const right = commandFields(byName("right"), commands, resolvedOf("right"));
    expect(right).toContainEqual({
      label: "Coordinate",
      value: "length = 30 mm",
    });
    expect(right[0]).toEqual({ label: "Select", value: "By coordinate" });
    expect(
      commandFields(byName("tip"), commands, resolvedOf("tip")),
    ).toContainEqual({
      label: "Coordinates",
      value: "length, 0, 0 = 30, 0, 0 mm",
    });
  });

  it("gives the value of a parameter the unit of its quantity", () => {
    expect(commandFields(byName("length"), commands)).toContainEqual({
      label: "Value",
      value: "30 mm",
    });
  });

  it("shows the rows of a ramp", () => {
    expect(commandFields(byName("tension"), commands)).toContainEqual({
      label: "Ramped",
      value: "Item pull, End 15",
    });
  });

  it("groups the objects as the browser", () => {
    const groups = modelGroups(commands);
    expect(groups.map((g) => g.label)).toEqual([
      "Settings",
      "Parameters",
      "Meshes",
      "Point Sets",
      "Points",
      "Materials",
      "Sections",
      "Boundaries",
      "Steps",
      "Jobs",
    ]);
    const meshes = groups.find((g) => g.label === "Meshes")!;
    // the cell set of a mesh is a child of its mesh in the browser
    expect(meshes.objects.map((o) => o.name)).toEqual(["bar", "cells"]);
  });
});

describe("the curves of a job (#631)", () => {
  it("has every component of the curve boundary and of the control points", () => {
    const curves = jobCurves(run.commands, "job", result);
    expect(curves.map((c) => c.title)).toEqual([
      "pull: Fx over ux",
      // a control point without a force: its displacements over the substeps
      "tip (displacement only): ux over Substep",
      "tip (displacement only): uy over Substep",
      // a rotation point: its moments over its rotations
      "turn: Mx over φx",
    ]);
  });

  it("leaves out a component without a displacement and a force", () => {
    const fixed = {
      ...result,
      // y: fixed with a reaction force; z: free with a force of round-off
      x: [
        [7.5, 0, 0],
        [15, 0, 0],
      ],
      y: [
        [10, 1, 1e-9],
        [20, 2, -1e-9],
      ],
      points: undefined,
    };
    expect(
      jobCurves(run.commands, "job", fixed).map((c) => [c.x, c.y]),
    ).toEqual([
      ["ux", "Fx"],
      ["uy", "Fy"],
    ]);
  });

  it("has two components in a planar model", () => {
    const planar = {
      ...result,
      x: [[7.5, 1]],
      y: [[10, 2]],
      points: undefined,
    };
    expect(
      jobCurves(run.commands, "job", planar).map((c) => [c.x, c.y]),
    ).toEqual([
      ["ux", "Fx"],
      ["uy", "Fy"],
    ]);
  });

  it("draws a curve as SVG with the options of the axes", () => {
    const [curve] = jobCurves(run.commands, "job", result);
    const svg = curveSvg(run.commands, "job", result, curve, {
      x: DEFAULT_CURVE.x,
      y: { scale: "linear", negate: true, factor: 2 },
    });
    expect(svg).toMatch(/^<svg viewBox="0 0 640 400"/);
    expect(svg).toContain("Displacement ux [mm]");
    expect(svg).toContain("2 × Force −Fx [N]");
    // a dot per substep
    expect(svg.match(/<circle /g)).toHaveLength(2);
    expect(svg).toMatch(/<path d="M[\d.]+,[\d.]+L[\d.]+,[\d.]+"/);
  });
});

describe("the report (#631)", () => {
  const html = reportHtml(input);

  it("is an HTML document with the model and every job", () => {
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain("<title>Report of bar &lt;test&gt;</title>");
    expect(html).toContain('<section id="model"><h2>Model</h2>');
    expect(html).toContain("Units: mm · N · MPa");
    expect(html).toContain("<h2>Job job</h2>");
    expect(html).toContain("2 substeps, solved in 1.25 s.");
    expect(html).toContain("<h2>Job other</h2>");
    expect(html).toContain("Not solved.");
    expect(html.match(/<figure class="chart">/g)).toHaveLength(4);
    expect(html).toContain("<figcaption>job · pull: Fx over ux</figcaption>");
    expect(html).not.toContain("earlier state of the model");
  });

  it("takes the options of the axes of the curve card", () => {
    const curves = {
      defaults: DEFAULT_CURVE,
      curves: {
        pull: { x: DEFAULT_CURVE.x, y: { ...DEFAULT_CURVE.y, factor: 2 } },
      },
    };
    expect(reportHtml({ ...input, curves })).toContain("2 × Force Fx [N]");
  });

  it("says if the results are of an earlier state of the model", () => {
    const changed = { ...input, commands: commands.slice(0, -1) };
    expect(changedSinceRun(changed)).toBe(true);
    expect(reportHtml(changed)).toContain(
      "The results are of a run of an earlier state of the model.",
    );
    expect(changedSinceRun({ ...input, run: undefined })).toBe(false);
  });

  it("has the pictures with their captions", () => {
    const picture = (caption: string) => ({
      src: "data:image/png;base64,AAAA",
      caption,
    });
    const pictures = reportHtml({
      ...input,
      model: [picture("Model · XY")],
      pictures: { job: [picture("job · tension · XY"), picture("job · <3D>")] },
    });
    expect(pictures.match(/<figure class="picture">/g)).toHaveLength(3);
    expect(pictures).toContain("<figcaption>job · &lt;3D&gt;</figcaption>");
    expect(pictures).toContain('alt="Model · XY"');
    expect(pictures).not.toContain("were stopped");

    const stopped = reportHtml({
      ...input,
      note: "The pictures were stopped after 3 of 20.",
    });
    expect(stopped).toContain(
      '<p class="note">The pictures were stopped after 3 of 20.</p></header>',
    );
  });

  it("is printed on A4, two pictures per page", () => {
    expect(REPORT_CSS).toContain("@page { size: A4;");
    expect(REPORT_CSS).toContain("height: calc((297mm - 20mm) / 2 - 1mm)");
    expect(REPORT_CSS).toContain(
      ".picture:nth-child(odd):not(:first-child) { break-before: page; }",
    );
  });

  it("escapes text", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
    );
  });
});
