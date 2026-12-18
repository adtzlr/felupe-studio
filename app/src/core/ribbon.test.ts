import { describe, expect, it } from "vitest";
import fixture from "../../../tests/data/two_sections.json";
import type { Command, CommandList } from "./commands";
import { REGISTRY, type Tab } from "./registry";
import {
  dialogTitle,
  RIBBON_GROUPS,
  ribbonEntries,
  ribbonGroups,
  unavailable,
} from "./ribbon";
import type { CommandType } from "./validate";

const commands = (fixture as CommandList).commands;
const labels = (tab: Tab) =>
  ribbonGroups(tab).map((group) => group.map((item) => item.label));

describe("ribbonGroups", () => {
  it("has the commands of every tab", () => {
    // the groups of purpose (#523): the meshes, the sets, the model
    expect(labels("mesh")).toEqual([
      [
        "Import mesh",
        // the mesh tools of the registry of the schema (ADR 0019), in the menus
        // Primitives and Operations
        "Point",
        "Line",
        "Rectangle",
        "Cube",
        "Circle",
        "Triangle",
        "Expand",
        "Revolve",
        "Embed",
        "Translate",
        "Rotate",
        "Mirror",
        "Fill between",
        "Extrude",
        "Triangulate",
        "Subdivide",
        // Convert cells, not Convert, kept for the projects that have it (#661)
        "Convert cells",
        "Add runouts",
        "Stack",
        "Mesh script",
        "Merge points",
      ],
      ["Cell set from tag", "Cell set of a mesh", "Point set", "Face set"],
      ["Model settings", "Parameter"],
    ]);
    // one button per formulation of the registry (ADR 0024), with its menu
    expect(
      ribbonGroups("sections")[0].map((i) => [i.id, i.preset, i.group]),
    ).toEqual([
      ["section.add:u", { formulation: "u" }, "Displacement"],
      ["section.add:u-p-J", { formulation: "u-p-J" }, "Nearly incompressible"],
      [
        "section.add:u-p-J-condensed",
        { formulation: "u-p-J-condensed" },
        "Nearly incompressible",
      ],
      [
        "section.add:u-p-J-mixed",
        { formulation: "u-p-J-mixed" },
        "Nearly incompressible",
      ],
      [
        "section.add:u-p-J-three-field",
        { formulation: "u-p-J-three-field" },
        "Nearly incompressible",
      ],
      [
        "section.add:u-isochoric",
        { formulation: "u-isochoric" },
        "Third medium",
      ],
      ["section.add:u-theta", { formulation: "u-theta" }, "Third medium"],
    ]);
    // the ways of u-p-J in the menu Nearly incompressible (#420)
    expect(
      ribbonEntries(ribbonGroups("sections")[0]).map((e) =>
        e.kind === "menu" ? `${e.group} ▾` : e.label,
      ),
    ).toEqual([
      // the button of a group of one item shows the group, like a menu (#578)
      "Displacement",
      "Nearly incompressible ▾",
      "Third medium ▾",
    ]);
    expect(labels("sections")).toEqual([
      [
        "Displacement (u)",
        "Automatic",
        "Condensed per cell",
        "Mixed fields",
        "Three-field variation",
        "Isochoric part only (third medium)",
        "Mixed field θ (third medium)",
      ],
    ]);
    // the boundaries, the constraints and contacts, the loads (#523)
    expect(labels("loads")).toEqual([
      ["Boundary", "Uniaxial", "Biaxial", "Planar", "Shear", "Symmetry"],
      [
        "Control point",
        "Rigid surface",
        // three commands in the menu Constraints (#454)
        "Multi-point constraint",
        "Cartesian constraint",
        "Cylindrical constraint",
        // the contacts with rigid surfaces and between bodies (#462)
        "Rigid surface contact",
        "Contact between bodies",
      ],
      ["Point load", "Pressure", "Surface load", "Body force"],
    ]);
    // the menus Load case of the variants of x-group, and Constraints of the
    // commands of a menu of the registry (#454)
    const loads = ribbonGroups("loads");
    const of = (...types: CommandType[]) =>
      loads.flat().filter((i) => types.includes(i.type));
    expect(of("loadcase.add").map((i) => [i.id, i.group])).toEqual([
      ["loadcase.add:uniaxial", "Load case"],
      ["loadcase.add:biaxial", "Load case"],
      ["loadcase.add:planar", "Load case"],
      ["loadcase.add:shear", "Load case"],
    ]);
    expect(
      of("mpc.add", "cartesian.add", "cylindrical.add").map((i) => [
        i.id,
        i.preset,
        i.group,
      ]),
    ).toEqual([
      ["mpc.add", {}, "Constraints"],
      ["cartesian.add", {}, "Constraints"],
      ["cylindrical.add", {}, "Constraints"],
    ]);
    expect(
      of("contact.add", "bodycontact.add").map((i) => [i.id, i.group]),
    ).toEqual([
      ["contact.add", "Contact"],
      ["bodycontact.add", "Contact"],
    ]);
    expect(
      loads.flatMap((group) =>
        ribbonEntries(group).map((e) =>
          e.kind === "menu" ? `${e.group} ▾` : e.item.label,
        ),
      ),
    ).toEqual([
      "Boundary",
      "Load case ▾",
      "Symmetry",
      "Control point",
      "Rigid surface",
      "Constraints ▾",
      "Contact ▾",
      "Point load",
      "Pressure",
      "Surface load",
      "Body force",
    ]);
    expect(labels("steps")).toEqual([["Step", "Job"]]);
    // the ways to a cell set in a menu, beside the point and face sets (#544)
    const sets = ribbonGroups("mesh")[1];
    expect(sets.map((i) => [i.id, i.group])).toEqual([
      ["cellset.from_tag", "Cell set"],
      ["cellset.from_file", "Cell set"],
      ["pointset.add", undefined],
      ["faceset.add", undefined],
    ]);
    expect(
      ribbonEntries(sets).map((e) =>
        e.kind === "menu" ? `${e.group} ▾` : e.item.label,
      ),
    ).toEqual(["Cell set ▾", "Point set", "Face set"]);
  });

  it("has the commands of a tab in groups of purpose (#523)", () => {
    const tabs: Tab[] = ["mesh", "materials", "sections", "loads", "steps"];
    for (const tab of tabs) {
      // the commands of the tab, in the order of the registry
      expect(RIBBON_GROUPS[tab].flat()).toEqual(
        (Object.keys(REGISTRY) as CommandType[]).filter(
          (type) => REGISTRY[type].tab === tab,
        ),
      );
    }
    // a separator between groups only: three on the tabs with the most commands,
    // and between the materials and their measurements (ADR 0029)
    expect(tabs.map((tab) => ribbonGroups(tab).length)).toEqual([
      3, 2, 1, 3, 1,
    ]);
  });

  it("has one button per material model, from the schema", () => {
    const materials = ribbonGroups("materials")[0].filter(
      (item) => item.type === "material.add",
    );
    expect(
      materials.map((item) => [item.label, item.preset, item.group]),
    ).toEqual([
      [
        "Linear elastic (small strain)",
        { model: "LinearElasticSmallStrain" },
        "Linear elasticity",
      ],
      [
        "Linear elastic (large strain)",
        { model: "LinearElasticLargeStrain" },
        "Linear elasticity",
      ],
      ["Neo-Hooke", { model: "NeoHooke" }, "Hyperelasticity"],
      [
        "Neo-Hooke (compressible)",
        { model: "NeoHookeCompressible" },
        "Hyperelasticity",
      ],
      ["Mooney-Rivlin", { model: "MooneyRivlin" }, "Hyperelasticity"],
      ["Yeoh", { model: "Yeoh" }, "Hyperelasticity"],
      [
        "Third-order deformation",
        { model: "ThirdOrderDeformation" },
        "Hyperelasticity",
      ],
      ["Ogden", { model: "Ogden" }, "Hyperelasticity"],
      ["Arruda-Boyce", { model: "ArrudaBoyce" }, "Hyperelasticity"],
      ["Extended tube", { model: "ExtendedTube" }, "Hyperelasticity"],
      [
        "Finite strain viscoelastic",
        { model: "FiniteStrainViscoelastic" },
        "Viscoelasticity",
      ],
      [
        "Linear elastic viscoelastic (Prony series)",
        { model: "LinearElasticViscoelastic" },
        "Viscoelasticity",
      ],
      ["MORPH", { model: "Morph" }, "Inelasticity"],
      ["Linear elastic", { model: "LinearElastic" }, "Strain-based elasticity"],
      [
        "Elastic-plastic, isotropic hardening",
        { model: "LinearElasticPlasticIsotropicHardening" },
        "Strain-based elasticity",
      ],
    ]);
    expect(dialogTitle(materials[0])).toBe("New material");
  });

  it("puts the items of a group into a menu (#136)", () => {
    const materials = ribbonGroups("materials")[0].filter(
      (item) => item.type === "material.add",
    );
    expect(
      ribbonEntries(materials).map((e) =>
        e.kind === "menu"
          ? `${e.group}: ${e.items.map((i) => i.label).join(", ")}`
          : e.item.label,
      ),
    ).toEqual([
      // three menus by the kind of material (#259)
      "Linear elasticity: Linear elastic (small strain), Linear elastic (large strain)",
      "Hyperelasticity: Neo-Hooke, Neo-Hooke (compressible), Mooney-Rivlin, Yeoh, " +
        "Third-order deformation, Ogden, Arruda-Boyce, Extended tube",
      "Viscoelasticity: Finite strain viscoelastic, " +
        "Linear elastic viscoelastic (Prony series)",
      // a group of one model (#688): a button of the model, labeled by the group
      "MORPH",
      "Strain-based elasticity: Linear elastic, Elastic-plastic, isotropic hardening",
    ]);
    // a group of one item is a button with the name of the group (#578)
    const solo = { ...materials[0], group: "Solo" };
    expect(ribbonEntries([solo])).toEqual([
      { kind: "button", item: solo, label: "Solo" },
    ]);
  });

  it("has labels of one line on the buttons of every tab (#578)", () => {
    // a label of a ribbon button fits into one line of the button, also with the
    // chevron of a menu; the details are in its title or in the menu
    const tabs = ["mesh", "materials", "sections", "loads", "steps"] as const;
    const buttons = tabs.flatMap((tab) =>
      ribbonGroups(tab).flatMap((group) =>
        ribbonEntries(group).map((e) =>
          e.kind === "menu" ? e.group : e.label,
        ),
      ),
    );
    expect(buttons).toHaveLength(33);
    const long = buttons.filter((label) => label.length > 23);
    expect(long).toEqual([]);
  });

  it("covers every command exactly once", () => {
    const tabs: Tab[] = ["mesh", "materials", "sections", "loads", "steps"];
    // the commands of a menu of the registry are one group, e.g. the constraints
    const types = tabs.flatMap((tab) =>
      ribbonGroups(tab).flatMap((group) => [
        ...new Set(group.map((item) => item.type)),
      ]),
    );
    expect(types.sort()).toEqual(
      (Object.keys(REGISTRY) as CommandType[]).sort(),
    );
  });
});

describe("unavailable", () => {
  const empty = { commands: [] as Command[] };

  it("names the objects that are missing", () => {
    expect(unavailable("mesh.import", empty)).toBeUndefined();
    expect(unavailable("material.add", empty)).toBeUndefined();
    expect(unavailable("step.add", empty)).toBeUndefined();
    expect(unavailable("cellset.from_file", empty)).toBe(
      "Create a mesh first.",
    );
    expect(unavailable("section.add", empty)).toBe(
      "Create a cell set and a material first.",
    );
    expect(unavailable("boundary.add", empty)).toBe(
      "Create a point set first.",
    );
    expect(unavailable("job.add", empty)).toBe("Create a step first.");
    expect(unavailable("pressure.add", { commands })).toBe(
      "Create a face set first.",
    );
    // a surface load on a face set (#702)
    expect(unavailable("surfaceload.add", { commands })).toBe(
      "Create a face set first.",
    );
    // a body force on a section (#700)
    expect(unavailable("bodyforce.add", empty)).toBe("Create a section first.");
    expect(unavailable("bodyforce.add", { commands })).toBeUndefined();
    const faces = {
      command: "faceset.add",
      name: "end",
      section: "section_soft",
      select: { axis: "x", value: 3 },
    } as Command;
    // a contact needs a rigid surface (#220)
    expect(unavailable("contact.add", { commands })).toBe(
      "Create a rigid surface first.",
    );
    const plate = {
      command: "rigid.add",
      name: "plate",
      coordinates: [4, 0.5, 0.5],
      shape: { normal: [-1, 0, 0] },
    } as Command;
    for (const type of Object.keys(REGISTRY) as CommandType[]) {
      expect(
        unavailable(type, { commands: [...commands, faces, plate] }),
        type,
      ).toBeUndefined();
    }
  });

  it("offers no cylindrical constraint in an axisymmetric model (#422)", () => {
    const settings = (analysis: string) =>
      ({ command: "model.settings", name: "settings", analysis }) as Command;
    expect(
      unavailable("cylindrical.add", {
        commands: [settings("axisymmetric"), ...commands],
      }),
    ).toBe(
      "Not available in axisymmetric models. Use a boundary to hold or move points radially (y) or axially (x).",
    );
    expect(
      unavailable("cylindrical.add", {
        commands: [settings("plane-strain"), ...commands],
      }),
    ).toBeUndefined();
  });

  it("allows one merge setting only", () => {
    const merge: Command = {
      command: "mesh.merge",
      name: "merge",
      decimals: 6,
    };
    expect(unavailable("mesh.merge", { commands: [...commands, merge] })).toBe(
      "The model already has a merge setting. Edit it in the browser.",
    );
  });
});
