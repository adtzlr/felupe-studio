import { describe, expect, it } from "vitest";
import fixture from "../../../tests/data/two_sections.json";
import type { CheckReport } from "./checks";
import type { Command, CommandList } from "./commands";
import { deriveTree, type TreeNode } from "./tree";
import { validate } from "./validate";

const commands = (fixture as CommandList).commands;

const summary = (nodes: TreeNode[]) =>
  nodes.map((n) => [n.label, n.count, n.children.map((c) => c.label)]);

const find = (nodes: TreeNode[], id: string): TreeNode | undefined => {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = find(node.children, id);
    if (child) return child;
  }
  return undefined;
};

describe("deriveTree", () => {
  it("groups the objects", () => {
    expect(summary(deriveTree(commands))).toEqual([
      ["Meshes", 1, ["specimen"]],
      ["Point Sets", 2, ["left", "right"]],
      ["Materials", 2, ["umat_hard", "umat_soft"]],
      ["Sections", 2, ["section_hard", "section_soft"]],
      ["Boundaries", 2, ["fixed", "move"]],
      ["Steps", 1, ["step_1"]],
      ["Jobs", 1, ["job_1"]],
    ]);
  });

  it("has a group of the measurements, if there are some (ADR 0029)", () => {
    const measurement = {
      command: "measurement.import",
      name: "tension",
      file: "tension.csv",
      load_case: "ux",
      x_column: 1,
      x_quantity: "stretch",
      y_column: 2,
      y_quantity: "stress",
    } as Command;
    const tree = deriveTree([...commands, measurement]);
    const group = tree.find((g) => g.id === "group:measurement")!;
    expect(group.label).toBe("Measurements");
    expect(find(tree, "tension")!.detail).toBe("tension.csv · Uniaxial");
  });

  it("puts cell sets below their mesh and describes the objects", () => {
    const tree = deriveTree(commands);
    const mesh = find(tree, "specimen")!;
    expect(mesh.detail).toBe("specimen.vtu · tag material");
    expect(mesh.children.map((c) => [c.label, c.detail])).toEqual([
      ["hard", "tag = 1"],
      ["soft", "tag = 2"],
    ]);
    expect(find(tree, "section_soft")!.detail).toBe("umat_soft · u-p-J");
    const log = commands.map((c) =>
      c.name === "section_soft" ? { ...c, volumetric: "log" } : c,
    ) as Command[];
    expect(find(deriveTree(log), "section_soft")!.detail).toBe(
      "umat_soft · u-p-J · log",
    );
    // the label of the material model of the registry
    expect(find(tree, "umat_soft")!.detail).toBe("Neo-Hooke");
    // and the Mullins effect (#346)
    const mullins = commands.map((c) =>
      c.name === "umat_soft"
        ? { ...c, mullins: { r: 2, m: 0.05, beta: 0.1 } }
        : c,
    ) as Command[];
    expect(find(deriveTree(mullins), "umat_soft")!.detail).toBe(
      "Neo-Hooke · Mullins",
    );
    // a material of a file (ADR 0025), and whether it has a volumetric part
    const script = (volumetric?: boolean) =>
      commands.map((c) =>
        c.name === "umat_soft"
          ? {
              command: "material.script",
              name: "umat_soft",
              kind: "constitutive",
              file: "soft.py",
              ...(volumetric === undefined ? {} : { volumetric }),
            }
          : c,
      ) as Command[];
    expect(find(deriveTree(script()), "umat_soft")!.detail).toBe("soft.py");
    expect(find(deriveTree(script(false)), "umat_soft")!.detail).toBe(
      "soft.py · no volumetric part",
    );
    expect(find(tree, "left")!.detail).toBe("x == 0");
    expect(find(tree, "fixed")!.detail).toBe("left · x, y, z");
    expect(find(tree, "move")!.detail).toBe("right · x");
    expect(find(tree, "step_1")!.detail).toBe("move: 0 to 0.5 (5)");
    expect(find(tree, "job_1")!.detail).toBe("step_1 · curve move");
    // the boundaries that are off in a step (#393)
    const released = commands.map((c) =>
      c.command === "step.add" ? { ...c, boundaries: ["fixed"] } : c,
    ) as Command[];
    expect(find(deriveTree(released), "step_1")!.detail).toBe(
      "move: 0 to 0.5 (5) · off: move",
    );
    const free = commands.map((c) =>
      c.command === "step.add"
        ? { command: c.command, name: c.name, boundaries: ["move"] }
        : c,
    ) as Command[];
    expect(find(deriveTree(free), "step_1")!.detail).toBe(
      "no ramp · off: fixed",
    );
    // and the constraints, contacts and loads that are off in it
    const chosen = [
      ...commands,
      { command: "load.add", name: "pull", points: "right", force: [1, 0, 0] },
      { command: "load.add", name: "push", points: "left", force: [0, 1, 0] },
      {
        command: "step.add",
        name: "step_2",
        boundaries: ["fixed"],
        loads: ["push"],
      },
    ] as Command[];
    expect(find(deriveTree(chosen), "step_2")!.detail).toBe(
      "no ramp · off: move, pull",
    );
    // one value per constrained component (#225)
    const values = commands.map((c) =>
      c.name === "move"
        ? { ...c, constrained: ["x", "z"], value: [0.1, -0.2] }
        : c.command === "step.add"
          ? {
              ...c,
              ramp: { num: 5, items: [{ target: "move", end: [0.1, -0.2] }] },
            }
          : c,
    ) as Command[];
    expect(find(deriveTree(values), "move")!.detail).toBe(
      "right · x, z = (0.1, -0.2)",
    );
    expect(find(deriveTree(values), "step_1")!.detail).toBe(
      "move: 0 to (0.1, -0.2) (5)",
    );
    // the columns of a table (#684), with the time column and the file
    const table = commands.map((c) =>
      c.command === "step.add"
        ? {
            ...c,
            ramp: {
              table: { file: "history.csv", time_column: 1 },
              items: [{ target: "move", column: 2, factor: 0.001 }],
            },
          }
        : c,
    ) as Command[];
    expect(find(deriveTree(table), "step_1")!.detail).toBe(
      "move: column 2 × 0.001, time: column 1 (history.csv)",
    );
    const jobs = commands.map((c) =>
      c.command === "job.add"
        ? {
            ...c,
            curve: undefined,
            cutback: {},
            tol: 0.05,
            maxiter: 30,
            solver: { type: "iterative", method: "minres" },
          }
        : c,
    ) as Command[];
    // a job from the end of another one (#572), or from the undeformed model
    const second = [
      ...commands,
      { command: "job.add", name: "job_2", start: "job_1", steps: ["step_1"] },
      { command: "job.add", name: "job_3", steps: ["step_1"] },
    ] as Command[];
    expect(find(deriveTree(second), "job_1")!.detail).toBe(
      "step_1 · curve move",
    );
    expect(find(deriveTree(second), "job_2")!.detail).toBe(
      "step_1 · from end of job_1",
    );
    expect(find(deriveTree(second), "job_3")!.detail).toBe("step_1");
    // with the linear solver (#203)
    expect(find(deriveTree(jobs), "job_1")!.detail).toBe(
      "step_1 · minres, rtol 5e-4 · tol 0.05 · maxiter 30",
    );
    // the cutback is on by default (#653), a job without it says so
    const off = jobs.map((c) =>
      c.command === "job.add" ? { ...c, cutback: false } : c,
    ) as Command[];
    expect(find(deriveTree(off), "job_1")!.detail).toBe(
      "step_1 · no cutback · minres, rtol 5e-4 · tol 0.05 · maxiter 30",
    );
    // control points
    const control: Command = {
      command: "point.add",
      name: "control",
      coordinates: [4, 0.5, 0.5],
    };
    expect(find(deriveTree([...commands, control]), "control")!.detail).toBe(
      "control (4, 0.5, 0.5)",
    );
    // point sets by nodes
    const nodes = (points: number[][]) =>
      find(
        deriveTree(
          commands.map((c) =>
            c.name === "left" ? ({ ...c, select: { points } } as Command) : c,
          ),
        ),
        "left",
      )!.detail;
    expect(nodes([[0, 1, 2.5]])).toBe("node (0, 1, 2.5)");
    expect(
      nodes([
        [0, 0, 0],
        [1, 0, 0],
      ]),
    ).toBe("2 nodes");
  });

  it("shows the settings and the values with the units of the model (#132)", () => {
    const settings = {
      command: "model.settings",
      name: "settings",
      units: { length: "mm", force: "N" },
    } as Command;
    const tree = deriveTree([settings, ...commands]);
    expect(tree[0]).toMatchObject({ label: "Settings", count: 1 });
    expect(find(tree, "settings")!.detail).toBe("mm · N · MPa");
    // the analysis of a 2D model (#175)
    const planar = deriveTree([
      { ...settings, analysis: "plane-strain" } as Command,
      ...commands,
    ]);
    expect(find(planar, "settings")!.detail).toBe(
      "plane strain · mm · N · MPa",
    );
    const axisymmetric = { command: "model.settings", name: "settings" };
    expect(
      find(
        deriveTree([{ ...axisymmetric, analysis: "axisymmetric" } as Command]),
        "settings",
      )!.detail,
    ).toBe("axisymmetric · no units");
    // the scale of a mesh (#135)
    const scaled = commands.map((c) =>
      c.command === "mesh.import" ? { ...c, scale: 1000 } : c,
    ) as Command[];
    expect(find(deriveTree(scaled), "specimen")!.detail).toBe(
      "specimen.vtu · tag material · × 1000",
    );
    expect(find(tree, "left")!.detail).toBe("x == 0 mm");
    // point sets at a bound and on a cylinder (#181), on the surface (#222)
    const sets = [
      { bound: "max", axis: "z" },
      { radius: 25, axis: "x" },
      { radius: 25, axis: "x", center: [0, 5, -3] },
      { surface: true },
      { section: "body" },
    ].map((select, i) => ({
      command: "pointset.add",
      name: `set_${i}`,
      select,
    })) as Command[];
    const withSets = deriveTree([settings, ...commands, ...sets]);
    expect(sets.map((s) => find(withSets, s.name)!.detail)).toEqual([
      "z == max",
      "r = 25 mm about x",
      "r = 25 mm about x through (0, 5, -3) mm",
      "outer surface",
      "of body",
    ]);
    expect(find(tree, "step_1")!.detail).toBe("move: 0 to 0.5 mm (5)");
    // the duration of a step (#683), also of one without ramped items
    const timed = (ramp: object) =>
      deriveTree([
        settings,
        ...commands.map((c) =>
          c.command === "step.add" ? { ...c, ramp: { ...c.ramp, ...ramp } } : c,
        ),
      ] as Command[]);
    expect(find(timed({ duration: 2 }), "step_1")!.detail).toBe(
      "move: 0 to 0.5 mm, 2 s (5)",
    );
    expect(
      find(timed({ duration: 100, num: 10, items: [] }), "step_1")!.detail,
    ).toBe("100 s (10)");
    expect(find(tree, "fixed")!.detail).toBe("left · x, y, z");
    const load = {
      command: "load.add",
      name: "pull",
      points: "right",
      force: [1, 0, 0],
    } as Command;
    expect(find(deriveTree([settings, load]), "pull")!.detail).toBe(
      "right · (1, 0, 0) N",
    );
    // a body force (#700): its section, its acceleration and its density
    const gravity = {
      command: "bodyforce.add",
      name: "gravity",
      section: "rubber",
      acceleration: [0, 0, -9810],
      density: 1.2e-9,
    } as Command;
    const withGravity = deriveTree([settings, gravity]);
    expect(find(withGravity, "gravity")!.detail).toBe(
      "rubber · (0, 0, -9810) mm/s² · ρ = 1.2e-9 t/mm³",
    );
    expect(withGravity.map((n) => n.label)).toContain("Body Forces");
    // a surface load (#702): its face set and its traction
    const surface = {
      command: "surfaceload.add",
      name: "pull",
      faces: "end",
      load: [0.5, 0, 0],
    } as Command;
    const withSurface = deriveTree([settings, surface]);
    expect(find(withSurface, "pull")!.detail).toBe("end · (0.5, 0, 0) MPa");
    // a total force (#702)
    const total = { ...surface, load: [1000, 0, 0], total: true } as Command;
    expect(find(deriveTree([settings, total]), "pull")!.detail).toBe(
      "end · (1000, 0, 0) N · total",
    );
    expect(withSurface.map((n) => n.label)).toContain("Surface Loads");
    // without units
    const plain = deriveTree([{ command: "model.settings", name: "s" }]);
    expect(find(plain, "s")!.detail).toBe("no units");
  });

  it("lists the parameters below the settings (#180)", () => {
    const settings = {
      command: "model.settings",
      name: "settings",
      units: { length: "mm", force: "N" },
    } as Command;
    const parameters = [
      {
        command: "parameter.add",
        name: "radius",
        value: 50,
        quantity: "length",
        min: 10,
        max: 100,
      },
      { command: "parameter.add", name: "layers", value: 3, integer: true },
      { command: "parameter.add", name: "gamma", value: 0.4, min: 0 },
    ] as Command[];
    // the commands of the parameters may be anywhere in the list
    const tree = deriveTree([...commands, ...parameters, settings]);
    expect(summary(tree).slice(0, 3)).toEqual([
      ["Settings", 1, ["settings"]],
      ["Parameters", 3, ["radius", "layers", "gamma"]],
      ["Meshes", 1, ["specimen"]],
    ]);
    expect(find(tree, "radius")).toMatchObject({
      kind: "parameter",
      detail: "50 mm · 10–100",
    });
    expect(find(tree, "layers")!.detail).toBe("3");
    expect(find(tree, "gamma")!.detail).toBe("0.4 · 0–∞");
    // a derived parameter (ADR 0021): its value and its expression
    const derived = {
      command: "parameter.add",
      name: "total",
      value: "layers * radius",
      quantity: "length",
    } as Command;
    const withDerived = deriveTree([settings, ...parameters, derived]);
    expect(find(withDerived, "total")!.detail).toBe("150 mm = layers * radius");
    const broken = { ...derived, value: "layers * radiu" } as Command;
    expect(
      find(deriveTree([settings, ...parameters, broken]), "total")!.detail,
    ).toBe("– mm = layers * radiu");
    // the group only with parameters
    expect(find(deriveTree(commands), "group:parameter")).toBeUndefined();
    // a value outside of its range is an issue at the parameter
    const outside = [{ ...parameters[0], value: 120 } as Command, ...commands];
    expect(
      find(deriveTree(outside, validate(outside)), "radius")!.issues,
    ).toEqual([
      "commands/0: parameter 'radius': the value is larger than the maximum.",
    ]);
  });

  it("lists the symmetry planes with the boundaries (#186)", () => {
    const symmetries = [
      { command: "symmetry.add", name: "half", axes: ["z", "x"] },
      {
        command: "symmetry.add",
        name: "quarter",
        axes: ["y", "z"],
        y: 12.5,
        z: 0,
      },
    ] as Command[];
    const settings = {
      command: "model.settings",
      name: "settings",
      units: { length: "mm" },
    } as Command;
    const tree = deriveTree([...commands, ...symmetries, settings]);
    expect(find(tree, "group:boundary")!.children.map((c) => c.label)).toEqual([
      "fixed",
      "move",
      "half",
      "quarter",
    ]);
    expect(find(tree, "half")).toMatchObject({
      kind: "symmetry",
      detail: "x = 0, z = 0",
    });
    expect(find(tree, "quarter")!.detail).toBe("y = 12.5 mm, z = 0");
  });

  it("shows the merge group only with a merge command", () => {
    const merge: Command = {
      command: "mesh.merge",
      name: "merge",
      decimals: 6,
    };
    const tree = deriveTree([commands[0], merge, ...commands.slice(1)]);
    expect(find(tree, "group:merge")!.children[0].detail).toBe("decimals = 6");
  });

  it("lists the control points in a group of their own", () => {
    expect(find(deriveTree(commands), "group:point")).toBeUndefined();
    const control: Command = {
      command: "point.add",
      name: "control",
      coordinates: [4, 0.5, 0.5],
    };
    const tree = deriveTree([...commands, control]);
    const group = find(tree, "group:point")!;
    expect(group.label).toBe("Points");
    expect(group.children.map((c) => [c.label, c.kind, c.icon])).toEqual([
      ["control", "pointset", "point"],
    ]);
    // after the point sets
    const ids = tree.map((g) => g.id);
    expect(ids.indexOf("group:point")).toBe(ids.indexOf("group:pointset") + 1);
  });

  it("lists the rigid surfaces in a group of their own (#219)", () => {
    expect(find(deriveTree(commands), "group:rigid")).toBeUndefined();
    const rigid: Command[] = [
      {
        command: "rigid.add",
        name: "plate",
        coordinates: [4, 0.5, 0.5],
        shape: { normal: [-1, 0, 0] },
      },
      {
        command: "rigid.add",
        name: "tube",
        coordinates: [0, 0, 0],
        shape: { radius: 2, axis: [1, 0, 0], inside: true },
        rotation: "turn",
      },
    ];
    const tree = deriveTree([...commands, ...rigid]);
    const group = find(tree, "group:rigid")!;
    expect(group.label).toBe("Rigid Surfaces");
    expect(
      group.children.map((c) => [c.label, c.kind, c.icon, c.detail]),
    ).toEqual([
      ["plate", "rigid", undefined, "plane n = (-1, 0, 0) · at (4, 0.5, 0.5)"],
      [
        "tube",
        "rigid",
        undefined,
        "cylinder r = 2 · axis (1, 0, 0) · inside · at (0, 0, 0) · rotation turn",
      ],
    ]);
    // after the control points
    const ids = tree.map((g) => g.id);
    expect(ids.indexOf("group:rigid")).toBe(ids.indexOf("group:pointset") + 1);
  });

  it("lists the contacts in a group of their own (#220)", () => {
    const contact: Command[] = [
      {
        command: "rigid.add",
        name: "plate",
        coordinates: [4, 0.5, 0.5],
        shape: { normal: [-1, 0, 0] },
      },
      {
        command: "contact.add",
        name: "touch",
        points: "right",
        surface: "plate",
        friction: 0.3,
      },
    ];
    const tree = deriveTree([...commands, ...contact]);
    const group = find(tree, "group:contact")!;
    expect(group.label).toBe("Contacts");
    expect(
      group.children.map((c) => [c.label, c.kind, c.icon, c.detail]),
    ).toEqual([
      ["touch", "constraint", "contact", "right with plate · μ = 0.3"],
    ]);
  });

  it("lists the constraints in a group of their own", () => {
    const control: Command = {
      command: "point.add",
      name: "plate",
      coordinates: [4, 0.5, 0.5],
    };
    const mpc: Command = {
      command: "mpc.add",
      name: "glue",
      points: "right",
      center: "plate",
      constrained: ["y", "x"],
      rotation: "turn",
    };
    const tree = deriveTree([...commands, control, mpc]);
    expect(find(tree, "group:constraint")!.label).toBe("Constraints");
    expect(find(tree, "glue")!.detail).toBe(
      "right to plate · x, y · rotation turn",
    );
    expect(
      find(
        deriveTree([
          ...commands,
          control,
          {
            ...mpc,
            constrained: ["x", "y", "z"],
            rotation: undefined,
          } as Command,
        ]),
        "glue",
      )!.detail,
    ).toBe("right to plate");
    expect(find(deriveTree(commands), "group:constraint")).toBeUndefined();
    // a cylindrical constraint (#422): its directions about its axis
    const twist = {
      command: "cylindrical.add",
      name: "twist",
      points: "right",
      axis: [1, 0, 0],
      constrained: ["z", "theta", "r"],
      value: [0, 0.5, 0],
    } as Command;
    expect(find(deriveTree([...commands, twist]), "twist")!.detail).toBe(
      "right · r, θ, z about (1, 0, 0) · u = (0, 0.5, 0)",
    );
    const sleeve = {
      command: "cylindrical.add",
      name: "sleeve",
      points: "right",
      center: [0, 0.5, 0.5],
      constrained: ["r"],
    } as Command;
    expect(find(deriveTree([...commands, sleeve]), "sleeve")!.detail).toBe(
      "right · r about z through (0, 0.5, 0.5)",
    );
  });

  it("lists the point loads in a group of their own", () => {
    const load: Command = {
      command: "load.add",
      name: "pull",
      points: "right",
      force: [0, 0, -10],
    };
    const tree = deriveTree([...commands, load]);
    expect(find(tree, "group:load")!.label).toBe("Loads");
    expect(find(tree, "pull")!.detail).toBe("right · (0, 0, -10)");
  });

  it("attaches validation issues", () => {
    const broken = commands.map((c) =>
      c.name === "section_hard" ? { ...c, material: "missing" } : c,
    ) as Command[];
    const tree = deriveTree(broken, validate(broken));
    expect(find(tree, "section_hard")!.issues).toEqual([
      "commands/5: section.add 'section_hard' references unknown material 'missing' in 'material'.",
    ]);
    expect(find(tree, "section_soft")!.issues).toEqual([]);
  });

  it("attaches the check report", () => {
    const report: CheckReport = {
      ok: false,
      messages: [],
      cells: {
        total: 192,
        unassigned: [{ mesh: "specimen", cells: 4 }],
        multiple: [{ mesh: "specimen", cells: 2, sections: ["section_hard"] }],
      },
      interfaces: [
        { sections: ["section_hard", "section_soft"], shared: 25, hanging: 3 },
      ],
    };
    const tree = deriveTree(commands, [], report);
    expect(find(tree, "specimen")!.issues).toEqual([
      "4 cells are not assigned to a section.",
    ]);
    expect(find(tree, "section_hard")!.issues).toEqual([
      "2 cells of mesh 'specimen' are in more than one section.",
      "3 hanging points at the interface to 'section_soft'.",
    ]);
    expect(find(tree, "section_soft")!.issues).toEqual([
      "3 hanging points at the interface to 'section_hard'.",
    ]);
  });
});
