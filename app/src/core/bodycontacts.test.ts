// The contact between bodies in the app (felupe-contact, #462): the tree, a new
// contact, the steps that leave out its sections and the warnings of a run; the
// fields of its friction (#463).
import { describe, expect, it } from "vitest";
import fixture from "../../../tests/data/two_sections.json";
import type { Command, CommandList } from "./commands";
import { fieldSpecs, initialDraft } from "./form";
import { advance, startProgress } from "./jobs";
import { offIn } from "./steps";
import { deriveTree } from "./tree";
import { validate } from "./validate";

const commands = (fixture as CommandList).commands;

const contact = {
  command: "bodycontact.add",
  name: "touch",
  section: "section_soft",
  primary: "section_hard",
  self_contact: true,
} as Command;

describe("a contact between bodies", () => {
  it("is a contact of the tree, with its sections", () => {
    const model = [...commands, contact];
    expect(validate(model)).toEqual([]);
    const group = deriveTree(model).find((n) => n.id === "group:contact");
    expect(group?.children.map((c) => [c.label, c.detail, c.icon])).toEqual([
      ["touch", "section_soft with section_hard · self-contact", "contact"],
    ]);
  });

  it("has its friction in the tree (#463)", () => {
    const model = [...commands, { ...contact, friction: 0.3 } as Command];
    const group = deriveTree(model).find((n) => n.id === "group:contact");
    expect(group?.children[0].detail).toBe(
      "section_soft with section_hard · self-contact · μ = 0.3",
    );
  });

  it("has the fields of the slip off without friction (#463)", () => {
    // the parameters of the friction (#242)
    const parameters = [
      { command: "parameter.add", name: "mu", value: 0.3 },
      { command: "parameter.add", name: "smooth", value: 0 },
    ] as Command[];
    const off = (friction: unknown) =>
      fieldSpecs(
        "bodycontact.add",
        { ...contact, friction },
        { commands: [...parameters, ...commands] },
      )
        .filter((spec) => spec.off)
        .map((spec) => [spec.key, spec.off]);
    // the maximum gap of the stress-based method (#670) is off at the penalty one
    const gap = ["max_gap", "Only with the stress-based method"];
    const slip = [
      gap,
      ...["elastic_slip", "penalty_tangential", "symmetric"].map((key) => [
        key,
        "Only with friction",
      ]),
    ];
    expect(off(undefined)).toEqual(slip);
    expect(off(0)).toEqual(slip);
    expect(off("0")).toEqual(slip);
    expect(off(0.3)).toEqual([gap]);
    // the value of a parameter, and an expression that is not valid yet
    expect(off("mu")).toEqual([gap]);
    expect(off("smooth")).toEqual(slip);
    expect(off("2 *")).toEqual([gap]);
  });

  it("has the options of its method only (#670)", () => {
    const off = (method: string | undefined, friction = 0.3) =>
      fieldSpecs(
        "bodycontact.add",
        { ...contact, method, friction },
        { commands },
      )
        .filter((spec) => spec.off)
        .map((spec) => [spec.key, spec.off]);
    const penalty = "Only with the penalty method";
    const stresses = "Only with the stress-based method";
    expect(off(undefined)).toEqual([["max_gap", stresses]]);
    expect(off("penalty")).toEqual([["max_gap", stresses]]);
    expect(off("nitsche")).toEqual([
      ["elastic_slip", penalty],
      ["symmetric", penalty],
    ]);
    // the tangential penalty is the tangential Nitsche parameter, with friction
    expect(off("nitsche", 0)).toEqual([
      ["elastic_slip", penalty],
      ["penalty_tangential", "Only with friction"],
      ["symmetric", penalty],
    ]);
  });

  it("is stress-based in the tree (#670)", () => {
    const model = [...commands, { ...contact, method: "nitsche" } as Command];
    const group = deriveTree(model).find((n) => n.id === "group:contact");
    expect(group?.children[0].detail).toBe(
      "section_soft with section_hard · stress-based · self-contact",
    );
  });

  it("takes the last section and the one before as its primary one", () => {
    const draft = initialDraft("bodycontact.add", { commands });
    expect([draft.name, draft.section, draft.primary]).toEqual([
      "contact_1",
      "section_soft",
      "section_hard",
    ]);
  });

  it("is off in a step that leaves out one of its sections", () => {
    const model = [...commands, contact];
    expect(offIn({ sections: ["section_soft"] }, model)).toEqual(["touch"]);
    expect(
      offIn({ sections: ["section_hard", "section_soft"] }, model),
    ).toEqual([]);
    expect(offIn({}, model)).toEqual([]);
    // one section with itself
    const own = { ...contact, primary: undefined } as Command;
    expect(offIn({ sections: ["section_soft"] }, [own])).toEqual([]);
  });

  it("keeps the warnings of a run, also those before its start", () => {
    let progress = advance(startProgress(), {
      event: "warning",
      message: "no contact will be detected",
    });
    progress = advance(progress, {
      event: "start",
      jobs: ["job_1"],
      substeps: { job_1: [5] },
    });
    expect(progress.warnings).toEqual(["no contact will be detected"]);
    expect(progress.jobs).toEqual(["job_1"]);
  });
});
