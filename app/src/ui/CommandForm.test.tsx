// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import fixture from "../../../tests/data/two_sections.json";
import type { Command, CommandList } from "../core/commands";
import { initialDraft } from "../core/form";
import { ModelStore } from "../core/store";
import { App } from "./App";
import { CommandForm } from "./CommandForm";

afterEach(cleanup);

/** The app with the fixture (or another model), one object selected. */
function edit(name: string, document = fixture as CommandList) {
  const store = new ModelStore(document);
  render(<App store={store} />);
  const tree = screen.getByRole("tree", { name: "Model" });
  fireEvent.click(within(tree).getByRole("treeitem", { name }));
  const properties = screen.getByRole("region", { name: "Properties" });
  const field = <T extends HTMLElement = HTMLInputElement>(label: string) =>
    within(properties).getByLabelText(label) as T;
  const button = (label: string) =>
    within(properties).getByRole("button", {
      name: label,
    }) as HTMLButtonElement;
  const type = (label: string, text: string) =>
    fireEvent.input(field(label), { target: { value: text } });
  const choose = (label: string, value: string) =>
    fireEvent.change(field(label), { target: { value } });
  return { store, tree, properties, field, button, type, choose };
}

describe("editing in the properties panel", () => {
  it("applies a changed value as one undo step", () => {
    const { store, properties, field, button, type } = edit("umat_hard");
    // an unchanged form has neither Apply nor Reset (#137)
    const actions = () =>
      [...properties.querySelectorAll(".actions button")].map(
        (b) => b.textContent,
      );
    expect(actions()).toEqual(["Delete"]);

    type("E", "20.5");
    expect(actions()).toEqual(["Apply", "Reset", "Delete"]);
    fireEvent.click(button("Apply"));
    expect(store.get("umat_hard")).toMatchObject({
      parameters: { E: 20.5, nu: 0.3 },
    });
    expect(field("E").value).toBe("20.5");
    expect(actions()).toEqual(["Delete"]);

    act(() => store.undo());
    expect(field("E").value).toBe("10");
  });

  it("switches the Mullins effect of a hyperelastic material on (#346)", () => {
    const { store, field, button } = edit("umat_soft");
    // off by default: the option of the material has no fields
    const toggle = () => field("Mullins effect");
    expect(toggle().checked).toBe(false);
    expect(() => field("r")).toThrow();
    fireEvent.click(toggle());
    expect(toggle().checked).toBe(true);
    expect(field("r").value).toBe("3");
    expect(field("β").value).toBe("0.1");
    fireEvent.click(button("Apply"));
    expect(store.get("umat_soft")).toMatchObject({
      model: "NeoHooke",
      mullins: { r: 3, m: 1, beta: 0.1 },
    });
    // a linear-elastic material has none
    cleanup();
    const hard = edit("umat_hard");
    expect(() => hard.field("Mullins effect")).toThrow();
  });

  it("edits the steps of a job in order, also a repeated one (#331)", () => {
    const document = structuredClone(fixture) as CommandList;
    const unload = {
      command: "step.add",
      name: "unload",
      ramp: { num: 5, items: [{ target: "move", start: 0.5, end: 0 }] },
    } as Command;
    document.commands.splice(-1, 0, unload);
    const { store, tree, properties, field, button } = edit("job_1", document);
    const steps = () =>
      within(properties)
        .getAllByRole("combobox")
        .filter((s) => /^Steps \d+$/.test(s.getAttribute("aria-label") ?? ""))
        .map((s) => (s as HTMLSelectElement).value);
    expect(steps()).toEqual(["step_1"]);
    // the last step cannot be removed: a job has at least one
    expect(button("Remove step 1").disabled).toBe(true);

    // a new item takes the step after the last one, after the last the first again
    fireEvent.click(button("+ Add step"));
    expect(steps()).toEqual(["step_1", "unload"]);
    fireEvent.click(button("+ Add step"));
    expect(steps()).toEqual(["step_1", "unload", "step_1"]);
    fireEvent.click(button("Apply"));
    expect(store.get("job_1")).toMatchObject({
      steps: ["step_1", "unload", "step_1"],
    });
    expect(
      within(tree).getByRole("treeitem", { name: /job_1/ }).textContent,
    ).toContain("step_1, unload, step_1");

    // another step at a position, and a removed one
    fireEvent.change(field<HTMLSelectElement>("Steps 3"), {
      target: { value: "unload" },
    });
    fireEvent.click(button("Remove step 1"));
    expect(steps()).toEqual(["unload", "unload"]);
    fireEvent.click(button("Apply"));
    expect(store.get("job_1")).toMatchObject({ steps: ["unload", "unload"] });
  });

  it("gives a mesh an own color and takes it back (#336)", () => {
    const { store, field, button, type } = edit("specimen");
    // the form is made again after Apply: its fields are looked up each time
    const picker = () => field("Pick the color");
    const hex = () => field("Color");
    // without an own color: the automatic color of its position, the first one
    expect(picker().type).toBe("color");
    expect(picker().value).toBe("#3987e5");
    expect(hex().value).toBe("");
    expect(hex().placeholder).toBe("automatic (#3987e5)");
    expect(button("Automatic").disabled).toBe(true);

    fireEvent.input(picker(), { target: { value: "#7f8c8d" } });
    expect(hex().value).toBe("#7f8c8d");
    fireEvent.click(button("Apply"));
    expect(store.get("specimen")).toMatchObject({ color: "#7f8c8d" });

    // a typed value is checked like the schema
    type("Color", "gray");
    expect(hex().getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(`${hex().id}-error`)?.textContent).toBe(
      "Enter a color as #rrggbb, e.g. #7f8c8d.",
    );
    type("Color", "#2B2D42");
    fireEvent.click(button("Apply"));
    expect(store.get("specimen")).toMatchObject({ color: "#2B2D42" });
    expect(picker().value).toBe("#2b2d42");

    // back to the automatic color: the property is gone
    fireEvent.click(button("Automatic"));
    fireEvent.click(button("Apply"));
    expect(store.get("specimen")).not.toHaveProperty("color");
    expect(picker().value).toBe("#3987e5");
  });

  it("gives a section and a cell set an own color (#376)", () => {
    // the automatic color of its position among the sections: the second one
    const section = edit("section_soft");
    const picker = () => section.field("Pick the color");
    expect(picker().value).toBe("#d95926");
    expect(section.field("Color").placeholder).toBe("automatic (#d95926)");
    fireEvent.input(picker(), { target: { value: "#2b2d42" } });
    fireEvent.click(section.button("Apply"));
    expect(section.store.get("section_soft")).toMatchObject({
      color: "#2b2d42",
    });
    fireEvent.click(section.button("Automatic"));
    fireEvent.click(section.button("Apply"));
    expect(section.store.get("section_soft")).not.toHaveProperty("color");
    cleanup();

    // among the cell sets: the first one
    const cellset = edit("hard");
    expect(cellset.field("Pick the color").value).toBe("#3987e5");
    cellset.type("Color", "#7F8C8D");
    fireEvent.click(cellset.button("Apply"));
    expect(cellset.store.get("hard")).toMatchObject({ color: "#7F8C8D" });
  });

  it("applies with Enter and resets with Esc (#137)", () => {
    const { store, field, type } = edit("umat_hard");
    const form = () => field("E").closest("form")!;
    type("E", "20.5");
    fireEvent.submit(form()); // Enter in a field submits the form
    expect(store.get("umat_hard")).toMatchObject({ parameters: { E: 20.5 } });

    type("E", "99");
    fireEvent.keyDown(field("E"), { key: "Escape" });
    expect(field("E").value).toBe("20.5");
    expect(field("E").getAttribute("aria-invalid")).toBeNull();
    // Enter in an unchanged form applies nothing
    const update = vi.spyOn(store, "update");
    fireEvent.submit(form());
    expect(update).not.toHaveBeenCalled();
  });

  it("shows the key of a symbol in the tooltip, the numbers right-aligned", () => {
    const { properties, field } = edit("umat_hard");
    const label = within(properties).getByText("ν");
    expect(label.getAttribute("title")).toBe("nu: Poisson's ratio");
    expect(properties.textContent).toContain("Poisson's ratio");
    expect(properties.textContent).not.toContain("nu: Poisson's ratio");
    expect(field("ν").getAttribute("inputmode")).toBe("decimal");
  });

  it("shows errors and does not apply invalid values", () => {
    const { store, properties, field, button, type } = edit("umat_hard");
    type("ν", "0.5");
    expect(properties.textContent).toContain("Must be less than 0.5.");
    expect(field("ν").getAttribute("aria-invalid")).toBe("true");
    fireEvent.click(button("Apply"));
    expect(store.get("umat_hard")).toMatchObject({ parameters: { nu: 0.3 } });
    expect(document.activeElement).toBe(field("ν"));

    type("ν", "0,3");
    expect(properties.textContent).toContain(
      "with a point as decimal separator",
    );
    type("ν", "");
    expect(properties.textContent).toContain("Required.");
    // partly typed numbers stay as typed
    type("ν", "1e-");
    expect(field("ν").value).toBe("1e-");
    type("ν", "1e-2");
    expect(properties.textContent).not.toContain("decimal separator");
    fireEvent.click(button("Apply"));
    expect(store.get("umat_hard")).toMatchObject({ parameters: { nu: 0.01 } });
  });

  it("resets the form", () => {
    const { properties, field, button, type } = edit("umat_hard");
    type("E", "99");
    fireEvent.click(button("Reset"));
    expect(field("E").value).toBe("10");
    expect(within(properties).queryByRole("button", { name: "Apply" })).toBe(
      null,
    );
  });

  it("renames an object, its references and keeps it selected", () => {
    const { store, tree, properties, field, button, type } = edit("umat_hard");
    type("Name", "umat_soft");
    expect(properties.textContent).toContain(
      "The name 'umat_soft' is already used.",
    );
    type("Name", "steel");
    fireEvent.click(button("Apply"));

    expect(store.get("umat_hard")).toBeUndefined();
    expect(store.get("section_hard")).toMatchObject({ material: "steel" });
    expect(store.issues).toEqual([]);
    const row = within(tree).getByRole("treeitem", { name: "steel" });
    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(field("Name").value).toBe("steel");

    act(() => store.undo());
    expect(store.get("section_hard")).toMatchObject({ material: "umat_hard" });
  });

  it("switches the material model and its parameters", () => {
    const { store, properties, field, button, choose } = edit("umat_soft");
    // the models in the groups of the menus of the ribbon (#259)
    const groups = [...field<HTMLSelectElement>("Model").children].map(
      (g) => `${(g as HTMLOptGroupElement).label}: ${[...g.children].length}`,
    );
    expect(groups).toEqual([
      "Linear elasticity: 2",
      "Hyperelasticity: 8",
      "Viscoelasticity: 2",
      "Inelasticity: 1",
      "Strain-based elasticity: 2",
    ]);
    expect(field("K").value).toBe("");
    expect(field("K").placeholder).toBe("none");
    choose("Model", "NeoHookeCompressible");
    expect(field("μ").value).toBe("1");
    expect(field("λ").value).toBe("2");
    expect(within(properties).queryByLabelText("K")).toBeNull();
    fireEvent.click(button("Apply"));
    expect(store.get("umat_soft")).toEqual({
      command: "material.add",
      name: "umat_soft",
      model: "NeoHookeCompressible",
      parameters: { mu: 1, lmbda: 2 },
    });
  });

  it("shows the bulk modulus only for the mixed formulation", () => {
    const { store, properties, field, button, choose } = edit("section_soft");
    expect(field("Bulk modulus").value).toBe("5000");
    // the volumetric part of the strain energy (#134), default volume ratio
    const volumetric = field<HTMLSelectElement>("Volumetric part");
    expect([...volumetric.options].map((o) => o.textContent)).toEqual([
      "Volume ratio: K/2 (J − 1)² (default)",
      "Stretch: 9K/2 (J^⅓ − 1)²",
      "Logarithm: K/2 ln(J)²",
    ]);
    choose("Volumetric part", "log");
    fireEvent.click(button("Apply"));
    expect(store.get("section_soft")).toMatchObject({ volumetric: "log" });
    // the formulations of the registry in the groups of the ribbon (ADR 0024)
    const groups = [...field<HTMLSelectElement>("Formulation").children].map(
      (g) =>
        `${(g as HTMLOptGroupElement).label}: ${[...g.children].map((o) => o.textContent).join()}`,
    );
    expect(groups).toEqual([
      "Displacement: Displacement (u)",
      "Nearly incompressible: Automatic,Condensed per cell,Mixed fields,Three-field variation",
      "Third medium: Isochoric part only (third medium),Mixed field θ (third medium)",
    ]);
    // the hint of a formulation says when to use it (#420)
    const hint = () =>
      properties.querySelector("#field-formulation-hint")?.textContent;
    expect(hint()).toMatch(
      /^Condensed per cell of linear hexahedrons and quads/,
    );
    choose("Formulation", "u-p-J-three-field");
    expect(hint()).toMatch(/the slowest$/);
    expect(within(properties).queryByLabelText("Bulk modulus")).toBeNull();
    choose("Formulation", "u-p-J-condensed");
    expect(field("Bulk modulus").value).toBe("5000");
    choose("Formulation", "u");
    expect(within(properties).queryByLabelText("Bulk modulus")).toBeNull();
    expect(within(properties).queryByLabelText("Volumetric part")).toBeNull();
    fireEvent.click(button("Apply"));
    expect(store.get("section_soft")).not.toHaveProperty("bulk");
    expect(store.get("section_soft")).not.toHaveProperty("volumetric");
    // NeoHooke without a bulk modulus now needs attention, at the formulation
    // (#137), without the index of the command
    const issue = field("Formulation").getAttribute("aria-describedby")!;
    expect(issue).toContain("field-formulation-error");
    const message = properties.querySelector("#field-formulation-error")!;
    expect(message.className).toBe("field-issue");
    expect(message.textContent).toMatch(
      /^section 'section_soft' uses .*without a bulk modulus/,
    );
    expect(
      within(properties).queryByRole("list", { name: "Issues" }),
    ).toBeNull();
    // a changed formulation hides the issue of the stored command
    choose("Formulation", "u-p-J");
    expect(properties.querySelector("#field-formulation-error")).toBeNull();
  });

  it("offers the objects of a kind as references", () => {
    const { store, field, button, choose } = edit("section_hard");
    const options = [...field<HTMLSelectElement>("Material").options].map(
      (o) => o.value,
    );
    expect(options).toEqual(["umat_hard", "umat_soft"]);
    choose("Cell set", "soft");
    fireEvent.click(button("Apply"));
    expect(store.get("section_hard")).toMatchObject({ cellset: "soft" });
  });

  it("offers a material that was created later (#80)", () => {
    const { store, field, button, choose } = edit("section_hard");
    act(() =>
      store.apply({
        type: "add",
        command: {
          command: "material.add",
          name: "later",
          model: "NeoHooke",
          parameters: { mu: 2, bulk: 5000 },
        },
      }),
    );
    const options = [...field<HTMLSelectElement>("Material").options].map(
      (o) => o.value,
    );
    expect(options).toEqual(["umat_hard", "umat_soft", "later"]);
    choose("Material", "later");
    fireEvent.click(button("Apply"));
    expect(store.get("section_hard")).toMatchObject({ material: "later" });
    // the section moved behind the material; the model has no issues
    const names = store.commands.map((c) => c.name);
    expect(names.indexOf("section_hard")).toBeGreaterThan(
      names.indexOf("later"),
    );
    expect(store.issues).toEqual([]);
    expect(field<HTMLSelectElement>("Material").value).toBe("later");
    act(() => store.undo());
    expect(store.get("section_hard")).toMatchObject({ material: "umat_hard" });
  });

  it("takes one value or one per component of a boundary (#225)", () => {
    const boundary = edit("fixed");
    fireEvent.click(boundary.field("y"));
    boundary.type("Value", "0.5, -0.1");
    fireEvent.click(boundary.button("Apply"));
    expect(boundary.store.get("fixed")).toMatchObject({
      constrained: ["x", "z"],
      value: [0.5, -0.1],
    });
    // one number is a number for all components, as before
    boundary.type("Value", "0.2");
    fireEvent.click(boundary.button("Apply"));
    expect(boundary.store.get("fixed")).toMatchObject({ value: 0.2 });
    // the count is checked against the constrained components
    boundary.type("Value", "0.5, -0.1, 0");
    fireEvent.click(boundary.button("Apply"));
    expect(boundary.properties.textContent).toContain(
      "boundary 'fixed' has 3 values, but it constrains 2 components.",
    );
  });

  it("edits a Cartesian constraint and checks its base vectors (#421)", () => {
    const document = structuredClone(fixture) as CommandList;
    document.commands.splice(11, 0, {
      command: "cartesian.add",
      name: "slide",
      points: "right",
      e1: [0, 0, 1],
      constrained: ["1"],
    } as Command);
    const slide = edit("slide", document);
    // the directions with their base vectors
    for (const label of ["1 (e1)", "2 (e2)", "3 (e3)"])
      expect(slide.field(label)).toBeTruthy();
    fireEvent.click(slide.field("2 (e2)"));
    slide.type("Displacement", "0.1, 0");
    fireEvent.click(slide.button("Apply"));
    expect(slide.store.get("slide")).toMatchObject({
      constrained: ["1", "2"],
      value: [0.1, 0],
    });
    // e2 (0, 1, 0 by default) is not orthogonal to e1 = (0, 1, 1)
    slide.type("e1", "0, 1, 1");
    fireEvent.click(slide.button("Apply"));
    expect(slide.properties.textContent).toContain(
      "Cartesian constraint 'slide' has e1 and e2 that are not orthogonal.",
    );
  });

  it("edits a cylindrical constraint and checks its axis (#422)", () => {
    const document = structuredClone(fixture) as CommandList;
    document.commands.splice(11, 0, {
      command: "cylindrical.add",
      name: "sleeve",
      points: "right",
      axis: [1, 0, 0],
      constrained: ["r"],
    } as Command);
    const sleeve = edit("sleeve", document);
    // the directions with their meaning
    for (const label of [
      "r (radial)",
      "θ (around the axis)",
      "z (along the axis)",
    ])
      expect(sleeve.field(label)).toBeTruthy();
    fireEvent.click(sleeve.field("θ (around the axis)"));
    sleeve.type("Displacement", "0, 0.5");
    fireEvent.click(sleeve.button("Apply"));
    expect(sleeve.store.get("sleeve")).toMatchObject({
      constrained: ["r", "theta"],
      value: [0, 0.5],
    });
    sleeve.type("Axis", "0, 0, 0");
    fireEvent.click(sleeve.button("Apply"));
    expect(sleeve.properties.textContent).toContain(
      "cylindrical constraint 'sleeve' has an axis of zero length.",
    );
  });

  it("edits checkbox groups, optional groups and variants", () => {
    const boundary = edit("fixed");
    fireEvent.click(boundary.field("y"));
    fireEvent.click(boundary.button("Apply"));
    expect(boundary.store.get("fixed")).toMatchObject({
      constrained: ["x", "z"],
    });
    for (const axis of ["x", "z"]) fireEvent.click(boundary.field(axis));
    expect(boundary.properties.textContent).toContain("Select at least one.");
    cleanup();

    const step = edit("step_1");
    expect(step.field("Increments").value).toBe("5");
    // the ramped items are rows: a new row takes the other boundary
    expect(step.field<HTMLSelectElement>("Item 1").value).toBe("move");
    expect(step.field("End 1").value).toBe("0.5");
    const add = step.button("+ Add row");
    fireEvent.click(add);
    expect(step.field<HTMLSelectElement>("Item 2").value).toBe("fixed");
    expect(add.disabled).toBe(true);
    // a boundary is offered in one row only
    const options = (label: string) =>
      [...step.field<HTMLSelectElement>(label).options].map((o) => o.value);
    expect(options("Item 1")).toEqual(["move"]);
    step.type("End 2", "-0.1");
    fireEvent.click(step.button("Apply"));
    expect(step.store.get("step_1")).toMatchObject({
      ramp: {
        num: 5,
        items: [
          { target: "move", start: 0, end: 0.5 },
          { target: "fixed", end: -0.1 },
        ],
      },
    });
    fireEvent.click(step.button("Remove row 1"));
    expect(step.button("Remove row 1").disabled).toBe(true);
    step.type("End 1", "");
    expect(step.properties.textContent).toContain("End 1: Required.");
    fireEvent.click(step.field("Ramp"));
    expect(within(step.properties).queryByLabelText("Increments")).toBeNull();
    // All of the sections unchecked (#563), then the hard one
    const sections = within(step.properties).getByRole("group", {
      name: "Sections",
    });
    fireEvent.click(within(sections).getByLabelText("All"));
    fireEvent.click(step.field("section_hard"));
    fireEvent.click(step.button("Apply"));
    expect(step.store.get("step_1")).toEqual({
      command: "step.add",
      name: "step_1",
      sections: ["section_soft"],
    });
    cleanup();

    const points = edit("left");
    points.choose("Select", "ids");
    points.type("Point ids", "4, 8 15");
    fireEvent.click(points.button("Apply"));
    expect(points.store.get("left")).toMatchObject({
      select: { ids: [4, 8, 15] },
    });
    expect(points.field("Point ids").value).toBe("4, 8, 15");

    // nodes by their coordinates, one per line (#92)
    points.choose("Select", "points");
    const nodes = points.field<HTMLTextAreaElement>("Nodes");
    expect(nodes.tagName).toBe("TEXTAREA");
    points.type("Nodes", "0, 0, 0\n3 1");
    fireEvent.click(points.button("Apply"));
    expect(points.properties.textContent).toContain(
      "Line 2: enter three numbers x, y, z",
    );
    points.type("Nodes", "0, 0, 0\n3 1 1\n");
    fireEvent.click(points.button("Apply"));
    expect(points.store.get("left")).toMatchObject({
      select: {
        points: [
          [0, 0, 0],
          [3, 1, 1],
        ],
      },
    });
    expect(points.field("Nodes").value).toBe("0, 0, 0\n3, 1, 1");
  });
});

describe("the settings of a job (#133)", () => {
  it("switch the cutback and set its parameters", () => {
    const { store, properties, field, button, type } = edit("job_1");
    expect(field("Max. iterations").placeholder).toBe("8");
    // the cutback is on by default (#653), with its parameters
    expect((field("Cutback") as HTMLInputElement).checked).toBe(true);
    expect(properties.textContent).toContain(
      "Retry a non-converged substep with smaller increments (on by default)",
    );
    expect(field("Factor").placeholder).toBe("0.5");
    expect(field("Max. cutbacks").placeholder).toBe("10");
    expect(field("Growth").placeholder).toBe("2");

    type("Factor", "1");
    fireEvent.click(button("Apply"));
    expect(properties.textContent).toContain("Must be less than 1.");
    expect(store.get("job_1")).not.toHaveProperty("cutback");
    type("Factor", "0.25");
    type("Max. cutbacks", "4");
    type("Max. iterations", "30");
    fireEvent.click(button("Apply"));
    expect(store.get("job_1")).toMatchObject({
      maxiter: 30,
      cutback: { factor: 0.25, max_cutbacks: 4 },
    });

    // off with false, without its parameters
    fireEvent.click(field("Cutback"));
    expect((field("Cutback") as HTMLInputElement).checked).toBe(false);
    expect(within(properties).queryByLabelText("Factor")).toBeNull();
    fireEvent.click(button("Apply"));
    expect(store.get("job_1")).toMatchObject({ cutback: false });

    // on again: the default, without a value
    fireEvent.click(field("Cutback"));
    expect(field("Factor").placeholder).toBe("0.5");
    fireEvent.click(button("Apply"));
    expect(store.get("job_1")).not.toHaveProperty("cutback");
  });
});

describe("units of the model (#132)", () => {
  it("are shown at the labels and the rows", () => {
    const settings = {
      command: "model.settings",
      name: "settings",
      units: { length: "mm", force: "N" },
    } as Command;
    const list = fixture as CommandList;
    const store = new ModelStore({
      ...list,
      commands: [settings, ...list.commands],
    });
    render(<App store={store} />);
    const tree = screen.getByRole("tree", { name: "Model" });
    const properties = () => screen.getByRole("region", { name: "Properties" });
    const select = (name: string) =>
      fireEvent.click(within(tree).getByRole("treeitem", { name }));
    select("umat_hard");
    expect(within(properties()).getByLabelText("E [MPa]")).toBeTruthy();
    expect(within(properties()).getByLabelText("ν")).toBeTruthy();
    select("left");
    expect(within(properties()).getByLabelText("Coordinate [mm]")).toBeTruthy();
    select("move");
    expect(within(properties()).getByLabelText("Value [mm]")).toBeTruthy();
    select("step_1");
    expect(
      [...properties().querySelectorAll(".unit")].map((u) => u.textContent),
    ).toEqual(["mm", "mm"]);

    // the units of the settings are those of the form, before applying
    select("settings");
    fireEvent.change(within(properties()).getByLabelText("Length"), {
      target: { value: "m" },
    });
    fireEvent.click(
      within(properties()).getByRole("button", { name: "Apply" }),
    );
    expect(store.get("settings")).toMatchObject({
      units: { length: "m", force: "N" },
    });
    select("umat_hard");
    expect(within(properties()).getByLabelText("E [Pa]")).toBeTruthy();
  });

  it("of a parameter follow its quantity (#180)", () => {
    const list = fixture as CommandList;
    const store = new ModelStore({
      ...list,
      commands: [
        {
          command: "model.settings",
          name: "settings",
          units: { length: "mm", force: "N" },
        },
        {
          command: "parameter.add",
          name: "radius",
          value: 50,
          quantity: "length",
          min: 10,
        },
        ...list.commands,
      ] as Command[],
    });
    render(<App store={store} />);
    const tree = screen.getByRole("tree", { name: "Model" });
    fireEvent.click(within(tree).getByRole("treeitem", { name: "radius" }));
    const properties = screen.getByRole("region", { name: "Properties" });
    expect(within(properties).getByLabelText("Value [mm]")).toBeTruthy();
    expect(within(properties).getByLabelText("Minimum [mm]")).toBeTruthy();
    // a stress, before applying
    fireEvent.change(within(properties).getByLabelText("Quantity"), {
      target: { value: "stress" },
    });
    expect(within(properties).getByLabelText("Value [MPa]")).toBeTruthy();
    // a value below the minimum is an issue at the value
    fireEvent.input(within(properties).getByLabelText("Value [MPa]"), {
      target: { value: "5" },
    });
    fireEvent.click(within(properties).getByRole("button", { name: "Apply" }));
    expect(store.get("radius")).toMatchObject({ value: 5, quantity: "stress" });
    expect(properties.textContent).toContain(
      "the value is smaller than the minimum.",
    );
  });
});

describe("a form for a new object", () => {
  it("has its own field ids beside the properties (#181)", () => {
    // the labels of the dialog point to its fields, not to the properties of the
    // selected object, which have the same keys
    const store = new ModelStore(fixture as CommandList);
    render(<App store={store} />);
    const tree = screen.getByRole("tree", { name: "Model" });
    fireEvent.click(within(tree).getByRole("treeitem", { name: "left" }));
    fireEvent.click(screen.getByRole("button", { name: "Point set" }));
    const dialog = screen.getByRole("dialog");
    const name = within(dialog).getByLabelText("Name") as HTMLInputElement;
    expect(name.id).toBe("new-field-name");
    expect(name.value).toBe("points_1");
    const properties = screen.getByRole("region", { name: "Properties" });
    expect(
      (within(properties).getByLabelText("Name") as HTMLInputElement).value,
    ).toBe("left");
  });

  it("shows errors of untouched fields only after submitting", () => {
    const context = { commands: (fixture as CommandList).commands };
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    render(
      <CommandForm
        type="mesh.import"
        initial={initialDraft("mesh.import", context)}
        context={context}
        submitLabel="Create"
        onSubmit={onSubmit}
        onCancel={onCancel}
      />,
    );
    const form = screen.getByRole("form");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
      "mesh_1",
    );
    expect(form.textContent).not.toContain("Required.");

    fireEvent.submit(form);
    expect(form.textContent).toContain("Required.");
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.input(screen.getByLabelText("File"), {
      target: { value: "part.msh" },
    });
    fireEvent.submit(form);
    expect(onSubmit).toHaveBeenCalledWith({
      command: "mesh.import",
      name: "mesh_1",
      file: "part.msh",
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe("sections without volume (#429)", () => {
  it("are grayed out in the sections of a step, their choice kept", () => {
    const commands = (fixture as CommandList).commands.map((c) =>
      c.name === "step_1"
        ? { ...c, sections: ["section_hard", "section_soft"] }
        : c,
    ) as Command[];
    const step = commands.find((c) => c.name === "step_1")!;
    const onSubmit = vi.fn();
    const props = {
      type: "step.add" as const,
      initial: step as unknown as Record<string, unknown>,
      submitLabel: "Apply",
      requireChange: true,
      onSubmit,
    };
    const { rerender } = render(
      <CommandForm
        {...props}
        context={{
          commands,
          editing: "step_1",
          withoutVolume: new Set(["section_hard"]),
        }}
      />,
    );
    const check = (name: string) =>
      screen.getByRole("checkbox", { name: new RegExp(`^${name}`) })
        .parentElement!;
    expect(check("section_hard").className).toBe("check off");
    expect(check("section_hard").textContent).toBe(
      "section_hardzero volume (V = 0), inactive in all steps",
    );
    expect(check("section_soft").className).toBe("check");
    // the choice of the step stays its own
    const hard = screen.getByRole("checkbox", {
      name: /^section_hard/,
    }) as HTMLInputElement;
    expect(hard.checked).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /^section_soft/ }));
    fireEvent.submit(screen.getByRole("form"));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ sections: ["section_hard"] }),
    );
    // with a volume again, as the parameters say
    rerender(
      <CommandForm
        {...props}
        context={{ commands, editing: "step_1", withoutVolume: new Set() }}
      />,
    );
    expect(check("section_hard").className).toBe("check");
  });
});

describe("load cases", () => {
  it("are created with checkboxes for their flags", () => {
    const store = new ModelStore(fixture as CommandList);
    render(<App store={store} />);
    fireEvent.click(screen.getByRole("tab", { name: "Loads & BCs" }));
    // the menu Load case of the ribbon (#454)
    fireEvent.click(screen.getByRole("button", { name: "Load case" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Planar" }));
    const dialog = screen.getByRole("dialog");
    const symmetry = within(dialog).getByLabelText(
      "Symmetry planes",
    ) as HTMLInputElement;
    const clamped = within(dialog).getByLabelText(
      "Clamped",
    ) as HTMLInputElement;
    // the defaults of fem.dof
    expect(symmetry.checked).toBe(true);
    expect(clamped.checked).toBe(false);
    // the default axes are not listed twice
    const options = (label: string) =>
      [
        ...(within(dialog).getByLabelText(label) as HTMLSelectElement).options,
      ].map((o) => o.text);
    expect(options("Axis")).toEqual(["x (default)", "y", "z"]);
    expect(options("Second axis")).toEqual(["y (default)", "x", "z"]);
    // the types of the menu, without a group of all of them
    const type = within(dialog).getByLabelText("Type") as HTMLSelectElement;
    expect(options("Type")).toEqual(["Uniaxial", "Biaxial", "Planar", "Shear"]);
    expect(type.querySelector("optgroup")).toBeNull();
    fireEvent.click(clamped);
    fireEvent.click(symmetry);
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    expect(store.commands.at(-1)).toEqual({
      command: "loadcase.add",
      name: "loadcase_1",
      type: "planar",
      clamped: true,
      symmetry: false,
    });
    const tree = screen.getByRole("tree", { name: "Model" });
    expect(
      within(tree).getByRole("treeitem", { name: /loadcase_1/ }).textContent,
    ).toContain("planar x, y · clamped · no symmetry");
  });
});

/** The fixture with units and the parameters length, stroke and cells first. */
function parametric(changes: Record<string, object> = {}): CommandList {
  const list = structuredClone(fixture) as CommandList;
  for (const [name, fields] of Object.entries(changes))
    Object.assign(
      list.commands.find((c) => c.name === name)!,
      fields,
    );
  return {
    ...list,
    commands: [
      {
        command: "model.settings",
        name: "settings",
        units: { length: "mm", force: "N" },
      },
      { command: "parameter.add", name: "length", value: 3 },
      { command: "parameter.add", name: "stroke", value: 0.5 },
      { command: "parameter.add", name: "cells", value: 5, integer: true },
      ...list.commands,
    ] as Command[],
  };
}

describe("expressions of parameters (#242)", () => {
  it("are typed in number fields, with their values", () => {
    const { store, properties, field, button, type } = edit(
      "right",
      parametric(),
    );
    expect(field("Coordinate [mm]").getAttribute("inputmode")).toBe("text");
    type("Coordinate [mm]", "length");
    expect(properties.textContent).toContain("= 3 mm");
    type("Coordinate [mm]", "= length / 2 + 1.5");
    expect(properties.textContent).toContain("= 3 mm");
    fireEvent.click(button("Apply"));
    expect(store.get("right")).toMatchObject({
      select: { axis: "x", value: "length / 2 + 1.5" },
    });
    // the field shows the expression as written, with its value
    expect(field("Coordinate [mm]").value).toBe("length / 2 + 1.5");
    expect(properties.textContent).toContain("= 3 mm");
    // a number is a number
    type("Coordinate [mm]", "2.5");
    fireEvent.click(button("Apply"));
    expect(store.get("right")).toMatchObject({ select: { value: 2.5 } });
  });

  it("are checked in the form", () => {
    const { store, properties, button, type } = edit("right", parametric());
    type("Coordinate [mm]", "2 * lenght");
    fireEvent.click(button("Apply"));
    expect(properties.textContent).toContain(
      "'lenght' is not a parameter in '2 * lenght'.",
    );
    expect(store.get("right")).toMatchObject({ select: { value: 3 } });
    type("Coordinate [mm]", "0,5");
    expect(properties.textContent).toContain(
      "Enter a number, with a point as decimal separator.",
    );
    cleanup();

    const material = edit("umat_soft", parametric());
    material.type("μ [MPa]", "stroke - 1");
    fireEvent.click(material.button("Apply"));
    expect(material.properties.textContent).toContain(
      "'stroke - 1' is -0.5. Must be greater than 0.",
    );
  });

  it("are values of rows and of lists", () => {
    const step = edit("step_1", parametric());
    step.type("Increments", "2 * cells");
    step.type("End 1", "stroke");
    expect(step.properties.textContent).toContain("End 1 = 0.5 mm");
    fireEvent.click(step.button("Apply"));
    expect(step.store.get("step_1")).toMatchObject({
      ramp: { num: "2 * cells", items: [{ target: "move", end: "stroke" }] },
    });
    step.type("Increments", "cells / 2");
    fireEvent.click(step.button("Apply"));
    expect(step.properties.textContent).toContain(
      "'cells / 2' is 2.5. Enter a whole number.",
    );
    // an error in a row keeps the form from being applied
    step.type("Increments", "cells");
    step.type("End 1", "stroke * x");
    fireEvent.click(step.button("Apply"));
    expect(step.properties.textContent).toContain(
      "End 1: 'x' is not a parameter in 'stroke * x'.",
    );
    expect(step.store.get("step_1")).toMatchObject({
      ramp: { num: "2 * cells", items: [{ end: "stroke" }] },
    });
    cleanup();

    const boundary = edit("fixed", parametric());
    fireEvent.click(boundary.field("y"));
    boundary.type("Value [mm]", "min(stroke, 1), -stroke / 5");
    expect(boundary.properties.textContent).toContain("= (0.5, -0.1) mm");
    fireEvent.click(boundary.button("Apply"));
    expect(boundary.store.get("fixed")).toMatchObject({
      value: ["min(stroke, 1)", "-stroke / 5"],
    });
  });

  it("show an issue of a stored expression at its cell", () => {
    const end = { target: "move", start: 0, end: "0.5 * strok" };
    const { properties } = edit(
      "step_1",
      parametric({ step_1: { ramp: { num: 5, items: [end] } } }),
    );
    expect(properties.textContent).toContain(
      "End 1: 'strok' is not a parameter in '0.5 * strok'.",
    );
  });

  it("are numbers without parameters, and the value of a derived parameter", () => {
    const { field } = edit("right");
    expect(field("Coordinate").getAttribute("inputmode")).toBe("decimal");
    cleanup();
    // a parameter of other parameters (ADR 0021): with its value, without a range
    const parameter = edit("stroke", parametric());
    expect(parameter.field("Minimum").getAttribute("inputmode")).toBe(
      "decimal",
    );
    parameter.type("Value", "length / 2");
    expect(parameter.field("Value").getAttribute("aria-invalid")).toBeNull();
    expect(parameter.properties.textContent).toContain("= 1.5");
    expect(within(parameter.properties).queryByLabelText("Minimum")).toBeNull();
    fireEvent.click(parameter.button("Apply"));
    expect(parameter.store.get("stroke")).toMatchObject({
      value: "length / 2",
    });
    // a number again: a free parameter with a range
    parameter.type("Value", "0.5");
    expect(parameter.field("Minimum")).toBeTruthy();
  });
});

describe("the friction of a contact between bodies (#463)", () => {
  const contact = {
    command: "bodycontact.add",
    name: "touch",
    section: "section_soft",
    primary: "section_hard",
  } as Command;
  const model = {
    ...(fixture as CommandList),
    commands: [...(fixture as CommandList).commands, contact],
  };

  it("grays out the fields of the slip without friction, with their values", () => {
    const { store, properties, field, button, type } = edit("touch", model);
    const row = (label: string) => field(label).closest(".form-control")!;
    // the labels of the grayed out rows: of a field, or of a checkbox
    const grayed = () =>
      [...properties.querySelectorAll(".form-row.off")].map(
        (r) =>
          (r.querySelector("label.check") ?? r.firstElementChild)!.textContent,
      );
    // the maximum gap of the stress-based method (#670)
    const slip = [
      "Max. gap",
      "Elastic slip",
      "Tangential penalty",
      "Symmetric",
    ];
    expect(grayed()).toEqual(slip);
    expect(row("Elastic slip").textContent).toContain("Only with friction");
    expect(row("Symmetric").textContent).toContain("Only with friction");
    // the value of a grayed out field is kept
    type("Elastic slip", "0.01");
    type("Friction", "0.3");
    expect(grayed()).toEqual(["Max. gap"]);
    expect(row("Elastic slip").textContent).toContain("starts to slide");
    fireEvent.click(button("Apply"));
    expect(store.get("touch")).toMatchObject({
      friction: 0.3,
      elastic_slip: 0.01,
    });
    // a friction of zero has no effect either
    type("Friction", "0");
    expect(grayed()).toEqual(slip);
    expect(field("Elastic slip").value).toBe("0.01");
  });
});

describe("the method of a contact between bodies (#670)", () => {
  const contact = {
    command: "bodycontact.add",
    name: "touch",
    section: "section_soft",
    primary: "section_hard",
    friction: 0.3,
    elastic_slip: 0.01,
  } as Command;
  const model = {
    ...(fixture as CommandList),
    commands: [...(fixture as CommandList).commands, contact],
  };

  it("offers the penalty and the stress-based method, with their options", () => {
    const { store, properties, field, button } = edit("touch", model);
    const method = field("Method") as unknown as HTMLSelectElement;
    expect([...method.options].map((o) => [o.value, o.textContent])).toEqual([
      // the default once, not again as an option of its own
      ["", "Penalty (springs) (default)"],
      ["nitsche", "Stress-based (Nitsche)"],
    ]);
    const grayed = () =>
      [...properties.querySelectorAll(".form-row.off")].map(
        (r) =>
          (r.querySelector("label.check") ?? r.firstElementChild)!.textContent,
      );
    expect(grayed()).toEqual(["Max. gap"]);
    fireEvent.change(method, { target: { value: "nitsche" } });
    // the options of the penalty method stay, without an effect
    expect(grayed()).toEqual(["Elastic slip", "Symmetric"]);
    expect(field("Elastic slip").value).toBe("0.01");
    fireEvent.click(button("Apply"));
    expect(store.get("touch")).toMatchObject({
      method: "nitsche",
      elastic_slip: 0.01,
    });
  });
});

describe("an extrusion of meshes (#516)", () => {
  const mesh = (
    name: string,
    tool: string,
    parameters: object,
    inputs?: string[],
  ) => ({
    command: "mesh.generate" as const,
    name,
    tool,
    ...(inputs ? { inputs } : {}),
    parameters,
  });
  const document = {
    schema_version: 5,
    commands: [
      mesh("flat", "Rectangle", { a: [1.5, 0.5], b: [2.5, 1.5], n: [3, 3] }),
      mesh("section", "embed", { value: 0 }, ["flat"]),
      mesh("point", "Point", { a: 2 }),
      mesh("point_2d", "embed", { value: 1 }, ["point"]),
      mesh("arc", "revolve", { n: 7, phi: 90, axis: "x" }, ["point_2d"]),
      mesh("small", "Rectangle", {
        a: [1.75, 0.75],
        b: [2.25, 1.25],
        n: [3, 3],
      }),
      mesh("end", "embed", { value: 0 }, ["small"]),
      mesh("bar", "extrude", {}, ["section", "arc"]),
    ],
  } as unknown as CommandList;

  it("has a select for the section, the path and the optional end section", () => {
    const { store, field, button, choose } = edit("bar", document);
    expect(field<HTMLSelectElement>("Section").value).toBe("section");
    expect(field<HTMLSelectElement>("Path").value).toBe("arc");
    const end = field<HTMLSelectElement>("End section (optional)");
    expect(end.value).toBe("");
    expect([...end.options].map((o) => o.value)).toContain("end");
    // the end section: a list of three, and none again: a list of two
    choose("End section (optional)", "end");
    fireEvent.click(button("Apply"));
    expect(store.get("bar")).toMatchObject({
      inputs: ["section", "arc", "end"],
    });
    choose("End section (optional)", "");
    fireEvent.click(button("Apply"));
    expect(store.get("bar")).toMatchObject({ inputs: ["section", "arc"] });
  });
});

describe("the lists of a step (#563)", () => {
  const group = (properties: HTMLElement, name: string) =>
    within(properties).getByRole("group", { name });

  it("has all objects by default, and an empty list for none of a kind", () => {
    const step = edit("step_1");
    // the form is drawn anew after Apply: the group of the boundaries anew
    const boundary = (label: string) =>
      within(
        group(step.properties, "Boundaries"),
      ).getByLabelText<HTMLInputElement>(label);
    const all = boundary("All");
    const fixed = boundary("fixed");
    // All checked: the objects are checked and cannot be changed
    expect(all.checked).toBe(true);
    expect(fixed.checked).toBe(true);
    expect(fixed.disabled).toBe(true);
    // without the ramp, which ramps both boundaries
    fireEvent.click(step.field("Ramp"));
    // unchecked, every object stays chosen until one is unchecked
    fireEvent.click(all);
    expect(fixed.checked).toBe(true);
    expect(fixed.disabled).toBe(false);
    fireEvent.click(step.button("Apply"));
    expect(step.store.get("step_1")).toMatchObject({
      boundaries: ["fixed", "move"],
    });
    // none of them: a step without boundaries
    fireEvent.click(boundary("fixed"));
    fireEvent.click(boundary("move"));
    fireEvent.click(step.button("Apply"));
    expect(step.store.get("step_1")).toMatchObject({ boundaries: [] });
    expect(step.store.get("step_1")).not.toHaveProperty("ramp");
    // All again: the list is left out
    fireEvent.click(boundary("All"));
    fireEvent.click(step.button("Apply"));
    expect(step.store.get("step_1")).not.toHaveProperty("boundaries");
  });

  it("needs a section", () => {
    const step = edit("step_1");
    const sections = group(step.properties, "Sections");
    fireEvent.click(within(sections).getByLabelText("All"));
    fireEvent.click(within(sections).getByLabelText("section_hard"));
    fireEvent.click(within(sections).getByLabelText("section_soft"));
    expect(step.properties.textContent).toContain("Select at least one.");
  });
});
