import { describe, expect, it } from "vitest";
import type { Command } from "./resolved";
import type { Quantity } from "../worker/protocol";
import { startProgress } from "./jobs";
import {
  CATEGORIES,
  advance,
  curvePoint,
  type Direction,
  type Finished,
  formatValue,
  nextSubstep,
  EXPORT_DEFAULT,
  exportChoices,
  quantityGroups,
  quantityLabel,
  resultFiles,
  resultModel,
  stepOf,
  substepsAhead,
  substepsOf,
  viewOf,
} from "./results";

const commands = [
  { command: "job.add", name: "job_1", steps: ["load", "unload"] },
] as unknown as Command[];

const run: Finished = {
  state: "finished",
  commands,
  progress: { ...startProgress(), plan: { job_1: [3, 2] } },
  results: {
    job_1: {
      substeps: 5,
      time: 1,
      x: [
        [0, 0, 0],
        [0.1, 0.01, 0],
        [0.2, 0.02, 0],
        [0.1, 0.01, 0],
        [-0.3, 0, 0],
      ],
      y: [
        [0, 0, 0],
        [1, 0, 0],
        [2, 0, 0],
        [1, 0, 0],
        [null, 0, 0],
      ],
    },
    job_2: { substeps: 2, time: 1 },
  },
};

const units = { length: "mm", force: "N" } as const;

/** The results of a file (#414). */
const imported: Finished = {
  state: "finished",
  commands: [],
  progress: { ...startProgress(), jobs: ["bushing-radial"] },
  results: { "bushing-radial": { substeps: 4, time: 0 } },
  imported: {
    file: "bushing-radial.xdmf",
    job: "bushing-radial",
    substeps: 4,
    sections: ["rubber", "sleeve"],
    planar: false,
    units,
    quantities: ["displacement", "plastic_strain"],
  },
};

describe("results view", () => {
  it("starts at the last substep and keeps the choices", () => {
    expect(viewOf(run, undefined)).toEqual({
      job: "job_1",
      // the last of 5 substeps, counted from 0 (#656)
      substep: 4,
      quantity: "displacement",
      scale: 1,
      undeformed: true,
      curve: true,
    });
    const previous = {
      job: "job_2",
      substep: 1,
      quantity: "stress_mises" as const,
      scale: 5,
      undeformed: false,
      curve: false,
      axis: 1,
    };
    expect(viewOf(run, previous)).toEqual({ ...previous, substep: 1 });
    expect(viewOf(run, { ...previous, job: "gone" }).job).toBe("job_1");
    // the choices of a first view, e.g. without the curve on a phone (#378)
    expect(viewOf(run, { curve: false })).toEqual({
      job: "job_1",
      substep: 4,
      quantity: "displacement",
      scale: 1,
      undeformed: true,
      curve: false,
    });
    // the sections of the range of the contour (#377): a removed or renamed
    // section leaves them, none left is all sections
    const sections = [
      ...commands,
      { command: "section.add", name: "rubber" },
      { command: "section.add", name: "steel" },
    ] as unknown as Command[];
    const solved = { ...run, commands: sections };
    const chosen = { ...previous, rangeSections: ["glass", "rubber"] };
    expect(viewOf(solved, chosen).rangeSections).toEqual(["rubber"]);
    expect(
      viewOf(solved, { ...previous, rangeSections: ["glass"] }),
    ).not.toHaveProperty("rangeSections");
    expect(substepsOf(run, "job_2")).toBe(2);
    expect(substepsOf(run, "gone")).toBe(0);
  });

  it("shows a quantity of the results only (#414)", () => {
    // e.g. the equivalent plastic strain of a model without plasticity
    const previous = { quantity: "plastic_strain" as const, scale: 5 };
    expect(viewOf(run, previous)).toMatchObject({
      quantity: "displacement",
      scale: 5,
    });
    expect(viewOf(imported, previous).quantity).toBe("plastic_strain");
    expect(
      viewOf(imported, { quantity: "stress_max", rangeSections: ["steel"] }),
    ).toMatchObject({
      job: "bushing-radial",
      substep: 3,
      quantity: "displacement",
    });
    expect(
      viewOf(imported, { rangeSections: ["steel", "sleeve"] }).rangeSections,
    ).toEqual(["sleeve"]);
    // a file without displacements (#659): its first quantity
    const strains: Finished = {
      ...imported,
      imported: { ...imported.imported!, quantities: ["strain_max"] },
    };
    expect(viewOf(strains, undefined).quantity).toBe("strain_max");
  });

  it("finds the XDMF file among the chosen files (#659)", () => {
    const [xdmf, h5] = [{ name: "a.XDMF" }, { name: "a.h5" }];
    expect(resultFiles([h5, xdmf])).toEqual({ file: xdmf, data: [h5] });
    expect(resultFiles([xdmf])).toEqual({ file: xdmf, data: [] });
    // the ZIP archive of an export
    const zip = { name: "a.xdmf.zip" };
    expect(resultFiles([zip])).toEqual({ file: zip, data: [] });
    for (const files of [[h5], [xdmf, { name: "b.xdmf" }], [xdmf, zip], []])
      expect(() => resultFiles(files)).toThrow(
        "Choose one XDMF file of results (.xdmf)",
      );
  });

  it("finds the step of a substep", () => {
    // the steps count from 1, the substeps from 0 (#656)
    expect(stepOf(run, "job_1", 0)).toEqual({
      name: "load",
      step: 1,
      substep: 0,
      substeps: 3,
    });
    expect(stepOf(run, "job_1", 2)).toMatchObject({ name: "load", substep: 2 });
    expect(stepOf(run, "job_1", 3)).toEqual({
      name: "unload",
      step: 2,
      substep: 0,
      substeps: 2,
    });
    expect(stepOf(run, "job_2", 1)).toMatchObject({ name: "", substep: 1 });
  });

  it("finds a repeated step by its position (#331)", () => {
    const cycle: Finished = {
      ...run,
      commands: [
        {
          command: "job.add",
          name: "job_1",
          steps: ["load", "unload", "load"],
        },
      ] as unknown as Command[],
      progress: { ...startProgress(), plan: { job_1: [2, 2, 2] } },
    };
    expect(stepOf(cycle, "job_1", 1)).toMatchObject({ name: "load", step: 1 });
    expect(stepOf(cycle, "job_1", 2)).toMatchObject({
      name: "unload",
      step: 2,
    });
    expect(stepOf(cycle, "job_1", 5)).toEqual({
      name: "load",
      step: 3,
      substep: 1,
      substeps: 2,
    });
  });

  it("takes the curve along the axis of the largest last displacement", () => {
    const result = run.results.job_1;
    expect(curvePoint(result, 2)).toEqual({ axis: "x", u: 0.2, f: 2 });
    expect(curvePoint(result, 2, 1)).toEqual({ axis: "y", u: 0.02, f: 0 });
    // non-finite values are null
    expect(curvePoint(result)).toBeUndefined();
    expect(curvePoint(run.results.job_2)).toBeUndefined();
  });

  it("formats values", () => {
    expect(formatValue(0.123456)).toBe("0.1235");
    expect(formatValue(12345.6)).toBe("1.235e+4");
    expect(formatValue(0.0001234)).toBe("1.234e-4");
    expect(formatValue(0)).toBe("0");
  });
});

describe("the substeps ahead (#141)", () => {
  it("loop after the last substep", () => {
    // counted from 0 (#656)
    expect(nextSubstep(1, 5)).toBe(2);
    expect(nextSubstep(4, 5)).toBe(0);
    expect(substepsAhead(2, 5, 4)).toEqual([3, 4, 0, 1]);
    // never the substep itself
    expect(substepsAhead(1, 3, 4)).toEqual([2, 0]);
    expect(substepsAhead(0, 1, 4)).toEqual([]);
  });

  it("go back and forth", () => {
    // forward, turn at the last substep, backward, turn at the first one
    const played: number[] = [];
    let state: [number, Direction] = [0, 1];
    for (let i = 0; i < 9; i++) {
      state = advance(state[0], 4, "bounce", state[1]);
      played.push(state[0]);
    }
    expect(played).toEqual([1, 2, 3, 2, 1, 0, 1, 2, 3]);
    // from the last substep backward, also from a substep beyond the ends
    expect(advance(4, 5, "bounce", 1)).toEqual([3, -1]);
    expect(advance(6, 5, "bounce", 1)).toEqual([5, -1]);
    expect(advance(0, 5, "bounce", -1)).toEqual([1, 1]);
    expect(advance(2, 5, "bounce", -1)).toEqual([1, -1]);
    // a single substep stays
    expect(advance(0, 1, "bounce", 1)).toEqual([0, 1]);
    // looping is always forward
    expect(advance(4, 5, "loop", -1)).toEqual([0, 1]);
    // the substeps ahead in the order of playing, each once
    expect(substepsAhead(2, 5, 4, "bounce", 1)).toEqual([3, 4]);
    expect(substepsAhead(3, 5, 4, "bounce", -1)).toEqual([2, 1, 0]);
    expect(substepsAhead(1, 2, 4, "bounce", 1)).toEqual([0]);
  });
});

describe("what the results have of their model", () => {
  it("of a run: of its commands", () => {
    const commands = [
      { command: "model.settings", analysis: "plane-strain", units },
      { command: "section.add", name: "rubber" },
    ] as unknown as Command[];
    const model = resultModel({ ...run, commands });
    expect(model).toMatchObject({ sections: ["rubber"], planar: true, units });
    expect(model.groups).toEqual(quantityGroups(commands));
  });

  it("of a file with further data: a group of them (#659)", () => {
    const file = {
      ...imported.imported!,
      quantities: [
        "displacement",
        "data:Damage",
        "data:Deformation Gradient:xy",
        "data:Velocity:magnitude",
      ] as Quantity[],
    };
    const { groups } = resultModel({ ...imported, imported: file });
    expect(groups.map((g) => g.label)).toEqual([
      "Displacement",
      "Data of the file",
    ]);
    expect(groups[1].options).toEqual([
      { id: "data:Damage", label: "Damage" },
      { id: "data:Deformation Gradient:xy", label: "Deformation Gradient xy" },
      { id: "data:Velocity:magnitude", label: "Velocity (magnitude)" },
    ]);
    expect(quantityLabel("data:a:b:c")).toBe("a:b c");
    expect(quantityLabel("stress_mises")).toBe("Von Mises stress");
    // a view of a quantity of the file keeps it
    expect(
      viewOf({ ...imported, imported: file }, { quantity: "data:Damage" })
        .quantity,
    ).toBe("data:Damage");
  });

  it("of a file: of the file (#414)", () => {
    expect(resultModel(imported)).toEqual({
      sections: ["rubber", "sleeve"],
      planar: false,
      units,
      groups: [
        {
          label: "Displacement",
          options: [{ id: "displacement", label: "Displacement (magnitude)" }],
        },
        {
          label: "Plasticity",
          options: [
            { id: "plastic_strain", label: "Equivalent plastic strain" },
          ],
        },
      ],
    });
    const file = { ...imported.imported!, units: null };
    expect(resultModel({ ...imported, imported: file }).units).toBeUndefined();
  });
});

describe("quantities of the contour", () => {
  const ids = (commands: Command[]) =>
    quantityGroups(commands).flatMap((g) => g.options.map((o) => o.id));

  it("has only what is not zero in a 2D model (#175, #720)", () => {
    expect(ids([])).toContain("displacement_z");
    const settings = (analysis: string) =>
      [{ command: "model.settings", analysis }] as Command[];
    expect(ids(settings("3d"))).toContain("displacement_z");
    expect(ids(settings("axisymmetric"))).not.toContain("displacement_z");
    expect(ids(settings("plane-strain"))).toEqual(
      ids([]).filter(
        (id) =>
          ![
            "displacement_z",
            "strain_23",
            "strain_13",
            "stress_23",
            "stress_13",
          ].includes(id),
      ),
    );
  });

  it("gives the data of an export to choose from (#720)", () => {
    const choices = (commands: Command[]) =>
      exportChoices(quantityGroups(commands)).map((c) => c.id);
    const stresses = ["strain", "stress", "mises"];
    expect(choices([])).toEqual([
      ...stresses,
      "strain_tensor",
      "stress_tensor",
    ]);
    const material = {
      command: "material.add",
      name: "m",
      model: "LinearElasticPlasticIsotropicHardening",
      parameters: {},
    } as unknown as Command;
    expect(choices([material])).toContain("plastic");
    // the tensors only if they are chosen
    expect(EXPORT_DEFAULT).toEqual([
      ...stresses,
      "plastic",
      "mullins",
      "contact",
      "pressure",
    ]);
  });

  it("names the axes and the shear of the strain (#720)", () => {
    expect(quantityLabel("strain_11")).toBe("Strain 11 (material)");
    expect(quantityLabel("strain_12")).toBe("Strain γ12 (material)");
    expect(quantityLabel("stress_12")).toBe("Stress 12");
    // the principal values do not depend on the axes
    expect(quantityLabel("strain_max")).toBe("Max. principal strain");
  });

  it("has the equivalent plastic strain with plasticity (#191)", () => {
    const material = (model: string) =>
      [
        { command: "material.add", name: "m", model, parameters: {} },
      ] as unknown as Command[];
    expect(ids([])).not.toContain("plastic_strain");
    expect(ids(material("LinearElastic"))).not.toContain("plastic_strain");
    // the state variables of a Prony series are no plastic strain (#683)
    expect(ids(material("LinearElasticViscoelastic"))).not.toContain(
      "plastic_strain",
    );
    expect(ids(material("LinearElasticPlasticIsotropicHardening")).at(-1)).toBe(
      "plastic_strain",
    );
  });

  it("has the maximum strain energy density with the Mullins effect (#346)", () => {
    const material = (extra: object) =>
      [
        {
          command: "material.add",
          name: "m",
          model: "NeoHooke",
          parameters: { mu: 1 },
          ...extra,
        },
      ] as unknown as Command[];
    expect(ids(material({}))).not.toContain("mullins_energy");
    const mullins = { mullins: { r: 3, m: 0.2, beta: 0.1 } };
    expect(ids(material(mullins)).at(-1)).toBe("mullins_energy");
    expect(ids(material(mullins))).not.toContain("plastic_strain");
    const groups = quantityGroups(material(mullins)).map((g) => g.label);
    expect(groups.at(-1)).toBe("Mullins effect");
  });

  it("has the contact status (#669) and pressure (#719) with contacts", () => {
    expect(ids([])).not.toContain("contact_status");
    expect(ids([])).not.toContain("contact_pressure");
    for (const command of ["bodycontact.add", "contact.add"]) {
      const commands = [{ command, name: "c" }] as unknown as Command[];
      expect(ids(commands).slice(-2)).toEqual([
        "contact_status",
        "contact_pressure",
      ]);
      expect(quantityGroups(commands).at(-1)!.label).toBe("Contact");
    }
    expect(CATEGORIES.contact_status).toEqual(["Not in contact", "In contact"]);
    expect(CATEGORIES.contact_pressure).toBeUndefined();
    expect(quantityLabel("contact_status")).toBe("Contact status");
    expect(quantityLabel("contact_pressure")).toBe("Contact pressure");
  });
});
