import { describe, expect, it } from "vitest";
import { deriveTree } from "./tree";
import {
  type Draft,
  draftErrors,
  fieldSpecs,
  initialDraft,
  offered,
  setValue,
} from "./form";
import {
  MESH_TOOLS,
  conversions,
  dimensions,
  hiddenObjects,
  inputProblems,
  modelMesh,
  tagInputs,
  tagNames,
  toolProblems,
} from "./meshtools";
import type { Command } from "./resolved";
import { validate } from "./validate";

type MeshGenerate = Extract<Command, { command: "mesh.generate" }>;

const made = (
  tool: string,
  parameters: Record<string, unknown>,
  name = "mesh",
): MeshGenerate =>
  ({ command: "mesh.generate", name, tool, parameters }) as MeshGenerate;

describe("the mesh tools (ADR 0019)", () => {
  it("are the registry of the schema", () => {
    expect(MESH_TOOLS.map((t) => [t.name, t.group, t.felupe])).toEqual([
      ["Point", "Primitives", "fem.mesh.Point"],
      ["Line", "Primitives", "fem.mesh.Line"],
      ["Rectangle", "Primitives", "fem.Rectangle"],
      ["Cube", "Primitives", "fem.Cube"],
      ["Circle", "Primitives", "fem.Circle"],
      ["Triangle", "Primitives", "fem.mesh.Triangle"],
      ["expand", "Operations", ".expand"],
      ["revolve", "Operations", ".revolve"],
      ["embed", "Operations", "embed"],
      ["translate", "Operations", ".translate"],
      ["rotate", "Operations", ".rotate"],
      ["mirror", "Operations", ".mirror"],
      ["fill_between", "Operations", "fem.mesh.fill_between"],
      ["extrude", "Operations", ".extrude"],
      ["triangulate", "Operations", ".triangulate"],
      ["subdivide", "Operations", ".subdivide"],
      ["convert", "Operations", ".convert"],
      ["convert_cells", "Operations", "convert_cells"],
      ["add_runouts", "Operations", ".add_runouts"],
      ["stack", "Operations", "fem.MeshContainer"],
    ]);
  });

  it("know the dimensions of their meshes from the commands, like Python", () => {
    const meshes = dimensions([
      made("Point", { a: 0 }, "p"),
      made("Line", { a: 0, b: 1, n: 3 }, "l"),
      made("Rectangle", { a: [0, 0], b: [1, 1], n: [2, 2] }, "r"),
      made("Cube", { a: [0, 0, 0], b: [1, 1, 1], n: [2, 2, 2] }, "c"),
      { command: "mesh.import", name: "file" },
    ]);
    expect(Object.fromEntries(meshes)).toEqual({
      p: { points: 1, cells: 0, cell_type: "vertex" },
      l: { points: 1, cells: 1, cell_type: "line" },
      r: { points: 2, cells: 2, cell_type: "quad" },
      c: { points: 3, cells: 3, cell_type: "hexahedron" },
      // a mesh of a file: of the model, its cell type unknown before the read (#438)
      file: { points: 3, cells: 3 },
    });
    expect(modelMesh(meshes.get("c")!, 3)).toBe(true);
    expect(modelMesh(meshes.get("r")!, 3)).toBe(false);
    expect(modelMesh(meshes.get("r")!, 2)).toBe(true);
  });

  it("need b larger than a, like Python", () => {
    expect(toolProblems(made("Cube", { a: [0, 0, 0], b: [1, 1, 1] }))).toEqual(
      [],
    );
    expect(toolProblems(made("Cube", { a: [0, 2, 0], b: [1, 1, 0] }))).toEqual([
      "b must be larger than a in y and z.",
    ]);
    expect(toolProblems(made("Line", { a: 1, b: 0 }))).toEqual([
      "b must be larger than a.",
    ]);
    expect(toolProblems(made("Point", { a: 1 }))).toEqual([]);
  });

  it("need the corners of a triangle counterclockwise, like Python (#394)", () => {
    const triangle = (b: number[], c: number[]) =>
      toolProblems(made("Triangle", { a: [0, 0], b, c, n: 2 }));
    expect(triangle([1, 0], [0, 1])).toEqual([]);
    expect(triangle([0, 1], [1, 0])).toEqual([
      "a, b and c go around clockwise; swap b and c.",
    ]);
    expect(triangle([1, 1], [2, 2])).toEqual(["a, b and c lie on a line."]);
    expect(triangle([0, 0], [0, 0])).toEqual(["a, b and c lie on a line."]);
  });

  it("need quarters of a circle that do not overlap, like Python (#394)", () => {
    const circle = (sections: number[]) =>
      toolProblems(
        made("Circle", { radius: 1, centerpoint: [0, 0], sections }),
      );
    expect(circle([0])).toEqual([]);
    expect(circle([0, 90, 180, 270])).toEqual([]);
    // a turn further is the same quarter
    expect(circle([-90, 0, 90, 180])).toEqual([]);
    expect(circle([90, 450])).toEqual([
      "sections 90 and 450 overlap: the quarters need 90 degrees between them.",
    ]);
    expect(circle([0, 270, 300.5])).toEqual([
      "sections 0 and 300.5 overlap: the quarters need 90 degrees between them.",
    ]);
  });

  it("have a form from the schema, a vector per corner and points per axis", () => {
    const context = { commands: [] };
    const draft = initialDraft("mesh.generate", context);
    expect(draft).toMatchObject({
      tool: "Cube",
      parameters: { a: [0, 0, 0], b: [1, 1, 1], n: [2, 2, 2] },
    });
    const specs = fieldSpecs("mesh.generate", draft);
    expect(specs.map((s) => [s.key, s.label])).toEqual([
      ["name", "Name"],
      ["tool", "Tool"],
      ["parameters.a", "a"],
      ["parameters.b", "b"],
      ["parameters.n", "n"],
      ["color", "Color"],
    ]);
    const n = specs.find((s) => s.key === "parameters.n")!;
    expect(n.input).toMatchObject({
      type: "numbers",
      minItems: 3,
      maxItems: 3,
      integer: true,
      min: 2,
      expressions: true,
    });
    // a rectangle: two components each
    const rectangle = setValue(
      "mesh.generate",
      draft,
      ["tool"],
      "Rectangle",
      context,
    );
    expect(rectangle.parameters).toEqual({ a: [0, 0], b: [1, 1], n: [2, 2] });
    // a tool of one value of n: its defaults, not the lists of the cube
    const line = setValue("mesh.generate", draft, ["tool"], "Line", context);
    expect(line.parameters).toEqual({ a: 0, b: 1, n: 2 });
    const expand = setValue(
      "mesh.generate",
      draft,
      ["tool"],
      "expand",
      context,
    );
    expect(expand.parameters).toEqual({ n: 11, z: 1 });
    // whole numbers of at least 2 points per axis
    const errors = (n: unknown[]) =>
      draftErrors(
        "mesh.generate",
        {
          ...draft,
          name: "block",
          parameters: { ...(draft.parameters as object), n },
        },
        context,
      )["parameters.n"];
    expect(errors([3, 3, 3])).toBeUndefined();
    expect(errors([3, 2.5, 3])).toBe("Enter whole numbers.");
    expect(errors([3, 1, 3])).toBe("Enter numbers of at least 2.");
  });

  it("have a form of a circle and a triangle (#394)", () => {
    const context = { commands: [] };
    const draft = initialDraft("mesh.generate", context);
    const circle = setValue(
      "mesh.generate",
      draft,
      ["tool"],
      "Circle",
      context,
    );
    // the defaults of FElupe: a full circle
    expect(circle.parameters).toEqual({
      radius: 1,
      centerpoint: [0, 0],
      n: 2,
      sections: [0, 90, 180, 270],
    });
    const specs = fieldSpecs("mesh.generate", circle);
    expect(specs.map((s) => s.key)).toEqual([
      "name",
      "tool",
      "parameters.radius",
      "parameters.centerpoint",
      "parameters.n",
      "parameters.sections",
      "color",
    ]);
    // one to four start angles, which may be expressions
    expect(
      specs.find((s) => s.key === "parameters.sections")!.input,
    ).toMatchObject({
      type: "numbers",
      minItems: 1,
      maxItems: 4,
      expressions: true,
    });
    const errors = (sections: unknown[]) =>
      draftErrors(
        "mesh.generate",
        {
          ...circle,
          name: "disc",
          parameters: { ...(circle.parameters as object), sections },
        },
        context,
      )["parameters.sections"];
    expect(errors([0])).toBeUndefined();
    expect(errors([0, 90, 180, 270, 360])).toBeDefined();
    const triangle = setValue(
      "mesh.generate",
      draft,
      ["tool"],
      "Triangle",
      context,
    );
    expect(triangle.parameters).toEqual({
      a: [0, 0],
      b: [1, 0],
      c: [0, 1],
      n: 2,
    });
  });

  it("are described in the browser", () => {
    const tree = deriveTree([
      made("Cube", { a: [0, 0, 0], b: [1, 1, 1], n: [3, 3, 2] }, "block"),
      made("Point", { a: 0 }, "corner"),
      made(
        "Circle",
        { radius: 1, centerpoint: [0, 0], n: 4, sections: [0] },
        "disc",
      ),
    ]);
    const meshes = tree.find((g) => g.id === "group:mesh")!.children;
    expect(meshes.map((m) => [m.label, m.detail])).toEqual([
      ["block", "Cube · n = 3 × 3 × 2"],
      // a point is a construction mesh of a 3D model
      ["corner", "Point · construction"],
      // a circle too, with its 2D points (#394)
      ["disc", "Circle · n = 4 · construction"],
    ]);
  });
});

describe("the operations of the mesh tools (ADR 0019)", () => {
  const face = made("Rectangle", { a: [0, 0], b: [1, 1], n: [3, 2] }, "face");
  const block = {
    ...made("expand", { n: 3, z: 1 }, "block"),
    inputs: ["face"],
  } as MeshGenerate;

  it("know the dimensions of their meshes from their inputs, like Python", () => {
    const meshes = dimensions([face, block]);
    expect(meshes.get("block")).toEqual({
      points: 3,
      cells: 3,
      cell_type: "hexahedron",
    });
    const twice = {
      ...block,
      name: "twice",
      inputs: ["block"],
    } as MeshGenerate;
    expect(dimensions([face, block, twice]).has("twice")).toBe(false);
    expect(inputProblems(twice, meshes)).toEqual([
      "expand needs a mesh of vertex, line or quad cells; 'block' has hexahedron cells.",
    ]);
  });

  it("are shown below the mesh that uses them, hidden by default", () => {
    const tree = deriveTree([face, block]);
    const [mesh] = tree.find((g) => g.id === "group:mesh")!.children;
    expect([mesh.label, mesh.detail]).toEqual(["block", "expand face · n = 3"]);
    expect(mesh.children.map((c) => [c.label, c.detail])).toEqual([
      ["face", "Rectangle · n = 3 × 2 · construction"],
    ]);
    expect([...hiddenObjects([face, block], new Set())]).toEqual(["face"]);
    // shown by the user, and another object hidden
    expect([
      ...hiddenObjects([face, block], new Set(["face", "block"])),
    ]).toEqual(["block"]);
  });
});

describe("the meshes of files and scripts as inputs (#438)", () => {
  const half = { command: "mesh.import", name: "half", file: "half.vtu" };
  const part = { command: "mesh.script", name: "part", file: "part.py" };
  const other = {
    ...made("mirror", { axis: "x", value: 1.5 }, "other"),
    inputs: ["half"],
  } as MeshGenerate;
  const whole = {
    ...made("stack", { decimals: 10 }, "whole"),
    inputs: ["half", "other"],
  } as MeshGenerate;
  const tagged = {
    command: "cellset.from_tag",
    name: "rubber",
    mesh: "half",
    value: 1,
  };

  it("have the dimensions of the model, their cell type unknown before the read, like Python", () => {
    const known = dimensions([half, part, other, whole]);
    expect(known.get("half")).toEqual({ points: 3, cells: 3 });
    expect(known.get("part")).toEqual({ points: 3, cells: 3 });
    expect(known.get("whole")).toEqual({ points: 3, cells: 3 });
    const settings = { command: "model.settings", name: "settings" };
    const flat = { ...settings, analysis: "plane-strain" as const };
    expect(dimensions([flat, half]).get("half")).toEqual({
      points: 2,
      cells: 2,
    });
    expect(
      dimensions([{ ...half, cell_type: "tetra10" }, other]).get("other"),
    ).toEqual({ points: 3, cells: 3, cell_type: "tetra10" });
    // the read is known, e.g. of the summary of the file
    const read = { points: 3, cells: 3, cell_type: "hexahedron" };
    expect(
      dimensions([half, other], new Map([["half", read]])).get("other"),
    ).toEqual(read);
    // a rule of the dimension of the cells is one of the commands
    const expand = {
      ...made("expand", { n: 2, z: 1 }, "body"),
      inputs: ["half"],
    } as MeshGenerate;
    expect(inputProblems(expand, known)).toEqual([
      "expand needs a mesh of vertex, line or quad cells; 'half' has 3D cells.",
    ]);
    // an unknown cell type of 2D cells is taken as the one that the tool takes
    const revolve = {
      ...made("revolve", { n: 3, phi: 90, axis: "x" }, "body"),
      inputs: ["half"],
    } as MeshGenerate;
    expect(dimensions([flat, half, revolve]).get("body")).toEqual({
      points: 3,
      cells: 3,
      cell_type: "hexahedron",
    });
  });

  it("are shown below the mesh that uses them with their cell sets, hidden by default", () => {
    const commands = [half, tagged, other] as Command[];
    const tree = deriveTree(commands);
    const [mesh] = tree.find((g) => g.id === "group:mesh")!.children;
    expect([mesh.label, mesh.detail]).toEqual(["other", "mirror half"]);
    const [file] = mesh.children;
    expect([file.label, file.detail]).toEqual(["half", "half.vtu"]);
    expect(file.children.map((c) => c.label)).toEqual(["rubber"]);
    expect([...hiddenObjects(commands, new Set())]).toEqual(["half"]);
  });

  it("are construction meshes of 2D cells in a 3D model, by their cell type", () => {
    const profile = { ...half, name: "profile", cell_type: "quad" };
    const tube = {
      ...made("revolve", { n: 5, phi: 90, axis: "x" }, "tube"),
      inputs: ["profile"],
    } as MeshGenerate;
    const known = dimensions([profile, tube]);
    expect(known.get("profile")).toEqual({
      points: 2,
      cells: 2,
      cell_type: "quad",
    });
    expect(known.get("tube")?.cell_type).toBe("hexahedron");
    const tree = deriveTree([profile, tube] as Command[]);
    const [mesh] = tree.find((g) => g.id === "group:mesh")!.children;
    expect(mesh.children.map((c) => [c.label, c.detail])).toEqual([
      ["profile", "half.vtu · construction"],
    ]);
    // a mesh of the model in a 2D model
    const flat = {
      command: "model.settings",
      name: "settings",
      analysis: "plane-strain" as const,
    };
    const meshes = deriveTree([flat, profile] as Command[]).find(
      (g) => g.id === "group:mesh",
    )!.children;
    expect(meshes.map((c) => c.detail)).toEqual(["half.vtu"]);
  });

  it("keep their cell tags through the tools, like Python", () => {
    const withTag = { ...half, tag: "gmsh:physical" };
    const block = made(
      "Cube",
      { a: [0, 0, 0], b: [1, 1, 1], n: [2, 2, 2] },
      "block",
    );
    const both = {
      ...made("stack", { decimals: 10 }, "both"),
      inputs: ["whole", "block"],
    } as MeshGenerate;
    // kept by an operation, concatenated by a stack, none of a primitive
    expect([...tagNames([withTag, other, whole, block, both])]).toEqual([
      ["half", "gmsh:physical"],
      ["other", "gmsh:physical"],
      ["whole", "gmsh:physical"],
    ]);
    expect([...tagNames([half, other])]).toEqual([]);
    expect(tagInputs(whole)).toEqual(["half", "other"]);
    expect(tagInputs({ tool: "fill_between", inputs: ["a", "b"] })).toEqual([
      "a",
    ]);
    expect(tagInputs(block)).toEqual([]);
    // the browser names the tag of a made mesh, like that of a file
    const tree = deriveTree([withTag, other, whole] as Command[]);
    const meshes = tree.find((g) => g.id === "group:mesh")!.children;
    expect(meshes.find((c) => c.label === "whole")?.detail).toBe(
      "stack half, other · tag gmsh:physical",
    );
    // a cell set of the tags of a made mesh, or why it has none
    const cells = { ...tagged, mesh: "whole" };
    expect(validate([withTag, other, whole, cells] as Command[])).toEqual([]);
    expect(
      validate([half, other, whole, cells] as Command[]).map((e) => e.message),
    ).toEqual([
      "commands/3: cell set 'rubber' uses tag values, but mesh 'whole' is made by a tool of meshes without cell tags: 'half', 'other'.",
    ]);
  });

  it("are offered by the form of a tool", () => {
    const context = { commands: [half] as Command[] };
    const draft = initialDraft("mesh.generate", context);
    const form = setValue("mesh.generate", draft, ["tool"], "mirror", context);
    expect(form.inputs).toEqual(["half"]);
    expect(draftErrors("mesh.generate", form, context)).toEqual({});
  });
});

describe("a stack of meshes (#394)", () => {
  const rectangle = (name: string, x: number) =>
    made("Rectangle", { a: [x, 1], b: [x + 1, 2], n: [3, 3] }, name);
  const pieces = [
    rectangle("left", 0),
    rectangle("middle", 1),
    rectangle("right", 2),
  ];
  const stack = (inputs: string[], name = "profile") =>
    ({ ...made("stack", { decimals: 10 }, name), inputs }) as MeshGenerate;
  const revolved = {
    ...made("revolve", { n: 5, phi: 90, axis: "x" }, "body"),
    inputs: ["profile"],
  } as MeshGenerate;

  it("has the dimensions of its meshes, which have the same cells and points", () => {
    const profile = stack(["left", "middle", "right"]);
    const known = dimensions([...pieces, profile, revolved]);
    expect(known.get("profile")).toEqual({
      points: 2,
      cells: 2,
      cell_type: "quad",
    });
    expect(known.get("body")?.cell_type).toBe("hexahedron");
    expect(inputProblems(profile, known)).toEqual([]);
    const block = made(
      "Cube",
      { a: [0, 0, 0], b: [1, 1, 1], n: [2, 2, 2] },
      "block",
    );
    const mixed = stack(["left", "block"]);
    const all = dimensions([...pieces, block, mixed]);
    expect(all.has("profile")).toBe(false);
    expect(inputProblems(mixed, all)).toEqual([
      "stack needs meshes of the same cells and points: 'left' quad cells with 2D points, 'block' hexahedron cells with 3D points.",
    ]);
  });

  it("has a form of checkboxes, its meshes those that no other tool takes", () => {
    const used = {
      ...made("expand", { n: 2, z: 1 }, "slab"),
      inputs: ["left"],
    };
    const context = { commands: [...pieces, used] as Command[] };
    const draft = initialDraft("mesh.generate", context);
    const form = setValue("mesh.generate", draft, ["tool"], "stack", context);
    expect(form.inputs).toEqual(["middle", "right", "slab"]);
    expect(form.parameters).toEqual({ decimals: 10 });
    const specs = fieldSpecs("mesh.generate", form);
    expect(specs.map((s) => s.key)).toEqual([
      "name",
      "tool",
      "inputs",
      "parameters.decimals",
      "color",
    ]);
    // two or more meshes, each once: a checkbox per mesh
    const inputs = specs.find((s) => s.key === "inputs")!.input;
    expect(inputs).toEqual({
      type: "reference",
      kind: "mesh",
      multiple: true,
      minItems: 2,
    });
    const errors = (meshes: string[]) =>
      draftErrors(
        "mesh.generate",
        { ...form, name: "profile", inputs: meshes },
        context,
      ).inputs;
    expect(errors(["left", "middle"])).toBeUndefined();
    expect(errors(["left"])).toBe("Select at least two.");
    expect(errors(["left", "left"])).toBe("Each object may appear only once.");
  });

  it("is taken by the next operation, as the latest mesh that no tool takes", () => {
    // an operation of one mesh takes one, not all meshes made before
    const commands = [...pieces, stack(["left", "middle", "right"])];
    const context = { commands: commands as Command[] };
    const draft = initialDraft("mesh.generate", context);
    const form = setValue("mesh.generate", draft, ["tool"], "revolve", context);
    expect(form.inputs).toEqual(["profile"]);
    const between = setValue("mesh.generate", draft, ["tool"], "fill_between", {
      commands: pieces as Command[],
    });
    expect(between.inputs).toEqual(["middle", "right"]);
    expect(
      draftErrors(
        "mesh.generate",
        { ...form, name: "body", inputs: ["left", "middle"] },
        context,
      ).inputs,
    ).toBe("Select at most one.");
  });

  it("offers the meshes that do not use it, which would make a cycle", () => {
    const profile = stack(["left", "middle", "right"]) as unknown as Draft;
    const moved = {
      ...made("translate", { move: 1, axis: "x" }, "moved"),
      inputs: ["body"],
    } as MeshGenerate;
    const extra = rectangle("extra", 3);
    const commands = [
      ...pieces,
      stack(["left", "middle", "right"]),
      revolved,
      moved,
      extra,
    ] as Command[];
    const context = { commands, editing: "profile" };
    const inputs = fieldSpecs("mesh.generate", profile).find(
      (s) => s.key === "inputs",
    )!;
    // not the revolved stack, nor the mesh moved from it; a mesh after it is
    // offered, and the stack then moves behind it (#80)
    expect(offered(inputs, profile, context)).toEqual([
      "left",
      "middle",
      "right",
      "extra",
    ]);
    // a new stack offers every mesh
    expect(offered(inputs, profile, { commands })).toEqual([
      "left",
      "middle",
      "right",
      "profile",
      "body",
      "moved",
      "extra",
    ]);
  });

  it("shows its meshes below it in the browser", () => {
    const tree = deriveTree([...pieces, stack(["left", "middle", "right"])]);
    const [mesh] = tree.find((g) => g.id === "group:mesh")!.children;
    expect([mesh.label, mesh.detail]).toEqual([
      "profile",
      "stack left, middle, right · construction",
    ]);
    expect(mesh.children.map((c) => c.label)).toEqual([
      "left",
      "middle",
      "right",
    ]);
  });
});

describe("an extrusion along a path (#516)", () => {
  const step = (
    name: string,
    tool: string,
    inputs: string[],
    parameters: Record<string, unknown> = {},
  ) => ({ ...made(tool, parameters, name), inputs }) as MeshGenerate;
  // a square section in the xy-plane, a quarter of a circle as its path, and a
  // smaller end section
  const chain: MeshGenerate[] = [
    made("Rectangle", { a: [1.5, 0.5], b: [2.5, 1.5], n: [3, 3] }, "flat"),
    step("section", "embed", ["flat"], { value: 0 }),
    made("Point", { a: 2 }, "point"),
    step("point_2d", "embed", ["point"], { value: 1 }),
    step("arc", "revolve", ["point_2d"], { n: 7, phi: 90, axis: "x" }),
    made("Rectangle", { a: [1.75, 0.75], b: [2.25, 1.25], n: [3, 3] }, "small"),
    step("end", "embed", ["small"], { value: 0 }),
  ];
  const cells = (command: MeshGenerate) => {
    const meshes = dimensions([...chain, command]);
    return { meshes, mesh: meshes.get(command.name) };
  };

  it("has the dimensions of its mesh from its inputs, like Python", () => {
    const bar = step("bar", "extrude", ["section", "arc"]);
    const { meshes, mesh } = cells(bar);
    expect(mesh).toEqual({ points: 3, cells: 3, cell_type: "hexahedron" });
    expect(inputProblems(bar, meshes)).toEqual([]);
    const taper = step("bar", "extrude", ["section", "arc", "end"]);
    expect(cells(taper).mesh).toEqual(mesh);
    // a line along a path in a plane: quads in the plane, 2D points
    const plane = [
      made("Line", { a: 0, b: 1, n: 3 }, "bottom"),
      step("line_2d", "embed", ["bottom"], { value: 0 }),
      made("Line", { a: 0, b: 3, n: 5 }, "ahead"),
      step("path_2d", "embed", ["ahead"], { value: 0 }),
      step("sheet", "extrude", ["line_2d", "path_2d"]),
    ];
    expect(dimensions(plane).get("sheet")).toEqual({
      points: 2,
      cells: 2,
      cell_type: "quad",
    });
    // none for a mesh that does not fit
    expect(cells(step("bar", "extrude", ["arc", "section"])).mesh).toBe(
      undefined,
    );
  });

  it("needs a section, a path and an end section that fit, like Python", () => {
    const block = { points: 3, cells: 3, cell_type: "hexahedron" };
    const quad = { points: 3, cells: 2, cell_type: "quad" };
    const flat = { points: 2, cells: 2, cell_type: "quad" };
    const way = { points: 2, cells: 1, cell_type: "line" };
    const known = new Map([
      ["block", block],
      ["face", quad],
      ["flat", flat],
      ["way", way],
    ]);
    const problems = (...names: string[]) =>
      inputProblems(step("bar", "extrude", names), known);
    expect(problems("block", "face")).toEqual([
      "extrude needs a section of line or quad cells; 'block' has hexahedron cells.",
      "extrude needs a path of line cells; 'face' has quad cells.",
    ]);
    expect(problems("face", "way", "block")).toEqual([
      "extrude needs an end section of the cells and points of the section: 'face' quad cells with 3D points, 'block' hexahedron cells with 3D points.",
    ]);
    expect(problems("flat", "way")).toEqual([
      "extrude of 'flat' needs 3D points: its points and those of the path 'way' are 2D; embed one of them first.",
    ]);
    // a path of a file of unknown cells is a path of lines unless it has 3D cells
    const path = { command: "mesh.import", name: "path", file: "path.vtu" };
    const bar = step("bar", "extrude", ["section", "path"]);
    const commands = [...chain, path, bar];
    expect(dimensions(commands as never).has("bar")).toBe(false);
    const typed = [...chain, { ...path, cell_type: "line" }, bar];
    expect(dimensions(typed as never).get("bar")?.cell_type).toBe("hexahedron");
  });

  it("takes the cell tags of its section", () => {
    expect(
      tagInputs(step("bar", "extrude", ["section", "arc", "end"])),
    ).toEqual(["section"]);
  });

  it("has a form of three meshes in order, the end section optional", () => {
    const context = { commands: chain as Command[] };
    const draft = initialDraft("mesh.generate", context);
    const form = setValue("mesh.generate", draft, ["tool"], "extrude", context);
    // the latest two meshes that no tool takes, not the optional one
    expect(form.inputs).toEqual(["arc", "end"]);
    expect(form.parameters).toEqual({});
    const specs = fieldSpecs("mesh.generate", form);
    expect(specs.map((s) => s.key)).toEqual([
      "name",
      "tool",
      "inputs",
      "color",
    ]);
    expect(specs.find((s) => s.key === "inputs")!.input).toEqual({
      type: "reference",
      kind: "mesh",
      multiple: true,
      minItems: 2,
      maxItems: 3,
      labels: ["Section", "Path", "End section"],
    });
    const errors = (meshes: string[]) =>
      draftErrors(
        "mesh.generate",
        { ...form, name: "bar", inputs: meshes },
        context,
      ).inputs;
    expect(errors(["section", "arc"])).toBeUndefined();
    expect(errors(["section", "arc", "end"])).toBeUndefined();
    expect(errors(["section"])).toBe("Select at least two.");
    expect(errors(["section", "arc", "end", "flat"])).toBe(
      "Select at most three.",
    );
  });
});

describe("a triangulation (#516)", () => {
  const step = (name: string, tool: string, inputs: string[]) =>
    ({ ...made(tool, {}, name), inputs }) as MeshGenerate;
  const chain: MeshGenerate[] = [
    made("Rectangle", { a: [0, 0], b: [3, 2], n: [4, 3] }, "face"),
    made("Cube", { a: [0, 0, 0], b: [2, 1, 1], n: [3, 2, 2] }, "block"),
    made("Line", { a: 0, b: 1, n: 3 }, "bottom"),
  ];

  it("makes triangles of quads and tetras of hexahedrons, like Python", () => {
    const meshes = dimensions([
      ...chain,
      step("triangles", "triangulate", ["face"]),
      step("tetras", "triangulate", ["block"]),
      step("plane", "embed", ["face"]),
      step("in_space", "triangulate", ["plane"]),
    ]);
    expect(meshes.get("triangles")).toEqual({
      points: 2,
      cells: 2,
      cell_type: "triangle",
    });
    expect(meshes.get("tetras")).toEqual({
      points: 3,
      cells: 3,
      cell_type: "tetra",
    });
    expect(meshes.get("in_space")).toEqual({
      points: 3,
      cells: 2,
      cell_type: "triangle",
    });
  });

  it("needs a mesh of quads or hexahedrons, like Python", () => {
    const commands = [
      ...chain,
      step("triangles", "triangulate", ["face"]),
      step("again", "triangulate", ["triangles"]),
      step("lines", "triangulate", ["bottom"]),
    ];
    const meshes = dimensions(commands);
    const problems = (name: string) =>
      inputProblems(
        commands.find((c) => c.name === name) as MeshGenerate,
        meshes,
      );
    expect(problems("triangles")).toEqual([]);
    expect(problems("again")).toEqual([
      "triangulate needs a mesh of quad or hexahedron cells; 'triangles' has triangle cells.",
    ]);
    expect(problems("lines")).toEqual([
      "triangulate needs a mesh of quad or hexahedron cells; 'bottom' has line cells.",
    ]);
  });

  it("takes the cell tags of its mesh", () => {
    expect(tagInputs(step("triangles", "triangulate", ["face"]))).toEqual([
      "face",
    ]);
  });
});

describe("a subdivision (#516)", () => {
  const step = (name: string, tool: string, inputs: string[]) =>
    ({ ...made(tool, {}, name), inputs }) as MeshGenerate;
  const chain: MeshGenerate[] = [
    made("Rectangle", { a: [0, 0], b: [3, 2], n: [4, 3] }, "face"),
    step("triangles", "triangulate", ["face"]),
    made("Cube", { a: [0, 0, 0], b: [2, 1, 1], n: [3, 2, 2] }, "block"),
    step("tetras", "triangulate", ["block"]),
    made("Line", { a: 0, b: 1, n: 3 }, "bottom"),
  ];

  it("keeps the cell type of its mesh, like Python", () => {
    for (const [input, output] of [
      ["face", { points: 2, cells: 2, cell_type: "quad" }],
      ["triangles", { points: 2, cells: 2, cell_type: "triangle" }],
      ["block", { points: 3, cells: 3, cell_type: "hexahedron" }],
      ["tetras", { points: 3, cells: 3, cell_type: "tetra" }],
    ] as const) {
      const meshes = dimensions([...chain, step("fine", "subdivide", [input])]);
      expect(meshes.get("fine")).toEqual(output);
    }
  });

  it("needs quads, triangles, hexahedrons or tetrahedrons, like Python", () => {
    const fine = step("fine", "subdivide", ["bottom"]);
    expect(inputProblems(fine, dimensions([...chain, fine]))).toEqual([
      "subdivide needs a mesh of quad, triangle, hexahedron or tetra cells; 'bottom' has line cells.",
    ]);
  });

  it("has the dimensions of a mesh of a file before its read, like Python", () => {
    // the cell type is unknown, and quads and triangles make the same dimensions
    const part = { command: "mesh.import", name: "part", file: "part.vtu" };
    const fine = step("fine", "subdivide", ["part"]);
    const meshes = dimensions([part, fine] as never);
    expect(meshes.get("fine")).toEqual({ points: 3, cells: 3 });
    expect(inputProblems(fine, meshes)).toEqual([]);
    // a tool that does not take the cells of the file: no dimensions
    const bad = dimensions([
      part,
      { ...made("expand", { n: 3, z: 1 }, "up"), inputs: ["part"] },
    ] as never);
    expect(bad.has("up")).toBe(false);
  });

  it("takes the cell tags of its mesh", () => {
    expect(tagInputs(step("fine", "subdivide", ["face"]))).toEqual(["face"]);
  });
});

describe("a conversion into quadratic cells (#605)", () => {
  const step = (
    name: string,
    tool: string,
    inputs: string[],
    parameters: Record<string, unknown> = {},
  ) => ({ ...made(tool, parameters, name), inputs }) as MeshGenerate;
  const chain: MeshGenerate[] = [
    made("Rectangle", { a: [0, 0], b: [3, 2], n: [4, 3] }, "face"),
    step("triangles", "triangulate", ["face"]),
    made("Cube", { a: [0, 0, 0], b: [2, 1, 1], n: [3, 2, 2] }, "block"),
    step("tetras", "triangulate", ["block"]),
    made("Line", { a: 0, b: 1, n: 3 }, "bottom"),
  ];

  it("makes the quadratic cell type of its mesh, like Python", () => {
    for (const [input, midfaces, output] of [
      ["block", false, { points: 3, cells: 3, cell_type: "hexahedron20" }],
      ["block", true, { points: 3, cells: 3, cell_type: "hexahedron27" }],
      ["tetras", false, { points: 3, cells: 3, cell_type: "tetra10" }],
      ["face", false, { points: 2, cells: 2, cell_type: "quad8" }],
      ["face", true, { points: 2, cells: 2, cell_type: "quad9" }],
      ["triangles", false, { points: 2, cells: 2, cell_type: "triangle6" }],
    ] as const) {
      const parameters = midfaces ? { midfaces } : {};
      const meshes = dimensions([
        ...chain,
        step("quadratic", "convert", [input], parameters),
      ]);
      expect(meshes.get("quadratic")).toEqual(output);
    }
  });

  it("needs linear cells, and quads or hexahedrons with midfaces, like Python", () => {
    const line = step("quadratic", "convert", ["bottom"]);
    expect(inputProblems(line, dimensions([...chain, line]))).toEqual([
      "convert needs a mesh of tetra, hexahedron, triangle or quad cells; 'bottom' has line cells.",
    ]);
    const tetra = step("quadratic", "convert", ["tetras"], { midfaces: true });
    const meshes = dimensions([...chain, tetra]);
    expect(meshes.has("quadratic")).toBe(false);
    expect(inputProblems(tetra, meshes)).toEqual([
      "convert with midfaces needs a mesh of quad or hexahedron cells; 'tetras' has tetra cells.",
    ]);
    // quadratic cells are no input of a tool of linear cells
    const fine = step("fine", "subdivide", ["quadratic"]);
    const twice = [...chain, step("quadratic", "convert", ["block"]), fine];
    expect(inputProblems(fine, dimensions(twice))).toEqual([
      "subdivide needs a mesh of quad, triangle, hexahedron or tetra cells; 'quadratic' has hexahedron20 cells.",
    ]);
  });

  it("has the dimensions of a mesh of a file before its read, like Python", () => {
    const part = { command: "mesh.import", name: "part", file: "part.vtu" };
    const quadratic = step("q", "convert", ["part"]);
    expect(dimensions([part, quadratic] as never).get("q")).toEqual({
      points: 3,
      cells: 3,
    });
    const lagrange = step("q", "convert", ["part"], { midfaces: true });
    const meshes = dimensions([part, lagrange] as never);
    expect(meshes.get("q")).toEqual({
      points: 3,
      cells: 3,
      cell_type: "hexahedron27",
    });
    expect(inputProblems(lagrange, meshes)).toEqual([]);
  });

  it("takes the cell tags of its mesh", () => {
    expect(tagInputs(step("q", "convert", ["block"]))).toEqual(["block"]);
  });
});

describe("a conversion of cells (#661)", () => {
  const step = (name: string, input: string, cellType: string) =>
    ({
      ...made("convert_cells", { cell_type: cellType }, name),
      inputs: [input],
    }) as MeshGenerate;
  const chain: MeshGenerate[] = [
    made("Rectangle", { a: [0, 0], b: [3, 2], n: [4, 3] }, "face"),
    made("Cube", { a: [0, 0, 0], b: [2, 1, 1], n: [3, 2, 2] }, "block"),
    made("Line", { a: 0, b: 1, n: 3 }, "bottom"),
  ];

  it("converts the cell types into each other, both ways, like Python", () => {
    expect(conversions("quad")).toEqual(["quad8", "quad9"]);
    expect(conversions("hexahedron20")).toEqual(["hexahedron", "hexahedron27"]);
    expect(conversions("tetra10")).toEqual(["tetra"]);
    expect(conversions("line")).toEqual([]);
    expect(conversions(undefined)).toEqual([]);
    for (const source of ["quad", "quad8", "quad9", "triangle", "tetra"])
      for (const target of conversions(source))
        expect(conversions(target)).toContain(source);
  });

  it("makes the cell type of its parameter, and back, like Python", () => {
    const meshes = dimensions([
      ...chain,
      step("lagrange", "block", "hexahedron27"),
      step("back", "lagrange", "hexahedron"),
      step("serendipity", "face", "quad8"),
      // a trimmed mesh is an input of the other tools again
      {
        ...made("triangulate", {}, "tetras"),
        inputs: ["back"],
      } as MeshGenerate,
    ]);
    expect(meshes.get("lagrange")).toEqual({
      points: 3,
      cells: 3,
      cell_type: "hexahedron27",
    });
    expect(meshes.get("back")?.cell_type).toBe("hexahedron");
    expect(meshes.get("serendipity")).toEqual({
      points: 2,
      cells: 2,
      cell_type: "quad8",
    });
    expect(meshes.get("tetras")?.cell_type).toBe("tetra");
  });

  it("needs a cell type that converts to its own, like Python", () => {
    const tetra = step("x", "block", "tetra10");
    const meshes = dimensions([...chain, tetra]);
    expect(meshes.has("x")).toBe(false);
    expect(inputProblems(tetra, meshes)).toEqual([
      "'block' has hexahedron cells, which convert to hexahedron20 or hexahedron27, not tetra10.",
    ]);
    const line = step("x", "bottom", "quad8");
    expect(inputProblems(line, dimensions([...chain, line]))).toEqual([
      "convert_cells to quad8 needs a mesh of quad or quad9 cells; 'bottom' has line cells.",
    ]);
  });

  it("has the cell type it converts to of a file before its read, like Python", () => {
    const part = { command: "mesh.import", name: "part", file: "part.msh" };
    const linear = step("linear", "part", "tetra");
    expect(dimensions([part, linear] as never).get("linear")).toEqual({
      points: 3,
      cells: 3,
      cell_type: "tetra",
    });
    const lagrange = step("lagrange", "part", "hexahedron27");
    const meshes = dimensions([part, lagrange] as never);
    expect(meshes.get("lagrange")).toEqual({
      points: 3,
      cells: 3,
      cell_type: "hexahedron27",
    });
    expect(inputProblems(lagrange, meshes)).toEqual([]);
    const quad = step("x", "part", "quad9");
    expect(inputProblems(quad, dimensions([part] as never))).toEqual([
      "convert_cells to quad9 needs a mesh of quad or quad8 cells; 'part' has 3D cells.",
    ]);
  });

  it("takes the cell tags of its mesh", () => {
    expect(tagInputs(step("q", "block", "hexahedron27"))).toEqual(["block"]);
  });

  it("offers the cell types that its mesh converts to in the form", () => {
    const commands = chain as never;
    const draft = initialDraft(
      "mesh.generate",
      { commands },
      { tool: "convert_cells", inputs: ["block"] },
    );
    // the first cell type that hexahedrons convert to
    expect(draft.parameters).toEqual({ cell_type: "hexahedron20" });
    const spec = (d: Draft, context: object = {}) =>
      fieldSpecs("mesh.generate", d, { commands, ...context }).find(
        (s) => s.key === "parameters.cell_type",
      )!;
    const field = spec(draft);
    expect(field.label).toBe("To cell type");
    expect(field.hint).toBe("From hexahedron, the cells of 'block'");
    expect(
      field.input.type === "choice" && field.input.options.map((o) => o.value),
    ).toEqual(["hexahedron20", "hexahedron27"]);
    // a value that does not fit is kept, with its issue
    const wrong = { ...draft, parameters: { cell_type: "tetra10" } };
    const options = (d: Draft, context?: object) => {
      const { input } = spec(d, context);
      return input.type === "choice" ? input.options.map((o) => o.value) : [];
    };
    expect(options(wrong)).toEqual(["hexahedron20", "hexahedron27", "tetra10"]);
    // the cell type of a read mesh of a file
    const file = { ...draft, inputs: ["part"], parameters: {} };
    const read = new Map([
      ["part", { points: 3, cells: 3, cell_type: "tetra10" }],
    ]);
    expect(options(file, { meshes: read })).toEqual(["tetra"]);
    expect(spec(file, { meshes: read }).hint).toBe(
      "From tetra10, the cells of 'part'",
    );
    // all of them before the read
    expect(options(file)).toHaveLength(10);
  });

  it("shows the cell types it converts from and to in the browser", () => {
    const tree = deriveTree([
      ...chain,
      step("lagrange", "block", "hexahedron27"),
    ] as never);
    const meshes = tree.find((g) => g.id === "group:mesh")!.children;
    expect(meshes.find((m) => m.label === "lagrange")?.detail).toBe(
      "convert_cells block · hexahedron → hexahedron27",
    );
  });

  it("is offered instead of Convert, kept for the projects that have it", () => {
    const tool = fieldSpecs("mesh.generate", {
      command: "mesh.generate",
      tool: "convert",
    }).find((s) => s.key === "tool")!;
    const legacy =
      tool.input.type === "variant" &&
      tool.input.options.filter((o) => o.legacy).map((o) => o.value);
    expect(legacy).toEqual(["convert"]);
  });
});
