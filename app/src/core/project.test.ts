import { afterEach, describe, expect, it } from "vitest";
import twoSections from "../../../tests/data/two_sections.felupe.json?raw";
import numbers from "../../../tests/data/numbers.felupe.json?raw";
import newerCases from "../../../tests/data/newer_version_cases.json";
import fixture from "../../../tests/data/two_sections.json";
import type { CommandList } from "./commands";
import {
  MIGRATIONS,
  newerFeatures,
  newerMessage,
  parse,
  ProjectError,
  serialize,
} from "./project";
import { ModelStore } from "./store";

describe("project files", () => {
  // the same files are written by the Python implementation
  it.each([
    ["two_sections.felupe.json", twoSections],
    ["numbers.felupe.json", numbers],
  ])("%s survives a round trip", (_, text) => {
    expect(serialize(parse(text))).toBe(text);
  });

  it("does not depend on the key order", () => {
    const document = fixture as CommandList;
    const shuffled = {
      commands: document.commands.map((c) =>
        Object.fromEntries(Object.entries(c).reverse()),
      ),
      schema_version: 5,
    } as unknown as CommandList;
    expect(serialize(document)).toBe(twoSections);
    expect(serialize(shuffled)).toBe(twoSections);
  });

  it("round-trips through the store", () => {
    const store = new ModelStore(parse(twoSections));
    expect(serialize(store.document)).toBe(twoSections);
  });

  it("rejects invalid files", () => {
    expect(() => parse("{")).toThrow("not valid JSON");
    expect(() => parse("[]")).toThrow("does not contain");
    expect(() => parse('{"commands": []}')).toThrow("no valid schema_version");
    expect(() => parse('{"schema_version": 6, "commands": []}')).toThrow(
      "Please update",
    );
    try {
      parse('{"schema_version": 5, "commands": [{"command": "mesh.import"}]}');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ProjectError);
      expect((error as ProjectError).errors.length).toBeGreaterThan(0);
    }
  });

  it("checks parameters per material model", () => {
    const text = (parameters: object) =>
      JSON.stringify({
        schema_version: 5,
        commands: [
          { command: "material.add", name: "m", model: "NeoHooke", parameters },
        ],
      });
    expect(() => parse(text({ mu: 1 }))).not.toThrow();
    expect(() => parse(text({ E: 1 }))).toThrow(ProjectError);
  });

  it("checks the units of the model settings (#132)", () => {
    const text = (units: object) =>
      JSON.stringify({
        schema_version: 5,
        commands: [{ command: "model.settings", name: "settings", units }],
      });
    expect(() => parse(text({ length: "m", force: "kN" }))).not.toThrow();
    expect(() => parse(text({ length: "inch", force: "N" }))).toThrow(
      ProjectError,
    );
    expect(() => parse(text({ length: "mm" }))).toThrow(ProjectError);
  });

  it("opens a job that repeats a step (#331)", () => {
    const text = (steps: string[]) =>
      JSON.stringify({
        schema_version: 5,
        commands: [{ command: "job.add", name: "cycle", steps }],
      });
    const steps = ["load", "unload", "load"];
    expect(parse(text(steps)).commands[0]).toMatchObject({ steps });
    expect(() => parse(text([]))).toThrow(ProjectError);
  });

  it("does not check references when loading", () => {
    const text = JSON.stringify({
      schema_version: 5,
      commands: [{ command: "cellset.from_file", name: "a", mesh: "missing" }],
    });
    expect(parse(text).commands[0]).toMatchObject({ mesh: "missing" });
  });
});

describe("migrations", () => {
  afterEach(() => {
    delete MIGRATIONS[0];
  });

  it("are applied in order", () => {
    MIGRATIONS[0] = (document) => ({
      ...document,
      schema_version: 1,
      commands: (document.commands as Record<string, unknown>[]).map(
        ({ id, ...c }) => ({
          ...c,
          name: id,
        }),
      ),
    });
    const old = {
      schema_version: 0,
      commands: [{ command: "mesh.import", id: "m", file: "m.vtu" }],
    };
    expect(parse(JSON.stringify(old)).commands[0].name).toBe("m");
  });

  it("turn the ramp of version 1 into items (#90)", () => {
    const old = structuredClone(fixture) as unknown as {
      schema_version: number;
      commands: Record<string, unknown>[];
    };
    old.schema_version = 1;
    const step = old.commands.find((c) => c.command === "step.add")!;
    step.ramp = { boundary: "move", also: ["fixed"], end: 0.5, num: 5 };
    const document = parse(JSON.stringify(old));
    expect(document.schema_version).toBe(5);
    expect(document.commands.find((c) => c.name === "step_1")).toEqual({
      command: "step.add",
      name: "step_1",
      ramp: {
        num: 5,
        items: [
          { target: "move", end: 0.5 },
          { target: "fixed", end: 0.5 },
        ],
      },
    });
    expect(document.commands.slice(0, -2)).toEqual(
      (fixture as CommandList).commands.slice(0, -2),
    );
  });

  it("turn the cutback of version 2 into settings (#133)", () => {
    const old = structuredClone(fixture) as unknown as {
      schema_version: number;
      commands: Record<string, unknown>[];
    };
    old.schema_version = 2;
    const job = old.commands.find((c) => c.command === "job.add")!;
    job.cutback = true;
    old.commands.push({ ...job, name: "job_2", cutback: false });
    const document = parse(JSON.stringify(old));
    expect(document.schema_version).toBe(5);
    const [job1, job2] = document.commands.filter(
      (c) => c.command === "job.add",
    );
    expect(job1).toMatchObject({ cutback: {} });
    // without a cutback, also from version 5 on (#653)
    expect(job2).toMatchObject({ cutback: false });
  });

  it("start every job of version 3 but the first from the job before it (#572)", () => {
    const old = structuredClone(fixture) as unknown as {
      schema_version: number;
      commands: Record<string, unknown>[];
    };
    old.schema_version = 3;
    const job = old.commands.find((c) => c.command === "job.add")!;
    old.commands.push({ ...job, name: "job_2" }, { ...job, name: "job_3" });
    const document = parse(JSON.stringify(old));
    expect(document.schema_version).toBe(5);
    const jobs = document.commands.filter((c) => c.command === "job.add");
    expect(jobs.map((c) => c.start)).toEqual([undefined, job.name, "job_2"]);
    expect(document.commands.slice(0, -3)).toEqual(
      (fixture as CommandList).commands.slice(0, -1),
    );
    // in the order of the schema: after the name
    expect(serialize(document)).toContain(
      '"name": "job_3",\n      "start": "job_2",\n',
    );
  });

  it("keep a job of version 4 without the cutback and with 16 iterations (#653)", () => {
    const old = structuredClone(fixture) as unknown as {
      schema_version: number;
      commands: Record<string, unknown>[];
    };
    old.schema_version = 4;
    const job = old.commands.find((c) => c.command === "job.add")!;
    old.commands.push({ ...job, name: "job_2", cutback: {}, maxiter: 30 });
    const document = parse(JSON.stringify(old));
    expect(document.schema_version).toBe(5);
    const [job1, job2] = document.commands.filter(
      (c) => c.command === "job.add",
    );
    expect(job1).toMatchObject({ cutback: false, maxiter: 16 });
    expect(job2).toMatchObject({ cutback: {}, maxiter: 30 });
    // in the order of the schema, like felupe_studio.project
    expect(serialize(document)).toContain(
      '"curve": "move",\n      "maxiter": 16,\n      "cutback": false\n',
    );
    expect(document.commands.slice(0, -2)).toEqual(
      (fixture as CommandList).commands.slice(0, -1),
    );
  });

  it("must exist for older files", () => {
    expect(() => parse('{"schema_version": 0, "commands": []}')).toThrow(
      "No migration from schema version 0",
    );
  });
});

describe("projects of a newer version (#344)", () => {
  // the same cases as felupe_studio.project (tests/data/newer_version_cases.json)
  type Case = (typeof newerCases)[number];
  it.each(newerCases.map((c) => [c.name, c] as [string, Case]))(
    "%s",
    (_, c) => {
      const document = c.document as Record<string, unknown>;
      expect(newerFeatures(document)).toEqual(c.features);
      try {
        parse(JSON.stringify(document));
        expect.unreachable();
      } catch (error) {
        const errors = (error as ProjectError).errors;
        if (c.message) {
          expect(errors[0]).toBe(
            c.message.replace("{version}", __APP_VERSION__),
          );
          expect(errors.length).toBeGreaterThan(1);
        } else {
          expect(errors[0]).not.toMatch(/^This project uses/);
        }
      }
    },
  );

  it("lists the features in one sentence", () => {
    expect(newerMessage([])).toBeUndefined();
    expect(newerMessage(["`a`", "`b`", "`c`"], "1.2.3")).toMatch(
      /^This project uses `a`, `b` and `c`, which FElupe Studio 1\.2\.3 does not/,
    );
  });

  it("names no version outside of the app", () => {
    expect(newerMessage(["`a`"], null)).toContain(
      "which this version of FElupe Studio does not know",
    );
  });

  it("finds nothing in valid projects", () => {
    for (const text of [twoSections, numbers])
      expect(newerFeatures(JSON.parse(text))).toEqual([]);
  });
});
