import { describe, expect, it, vi } from "vitest";
import type { Command } from "./commands";
import {
  CurvesCache,
  curvesDomain,
  curvesKey,
  curvesMaterial,
  fittable,
  hasCurves,
  LOAD_CASES,
  RATE,
  stretchRanges,
  type MaterialCurves,
} from "./materialcurves";
import { MATERIAL_MODELS } from "./materials";
import type { ResolvedCommand } from "./resolve";

const yeoh = (C10: number | string, name = "rubber"): Command =>
  ({
    command: "material.add",
    name,
    model: "Yeoh",
    parameters: { C10, C20: -0.1, C30: 0.02 },
  }) as Command;

const result: MaterialCurves = {
  incompressible: true,
  curves: [
    {
      load_case: "ux",
      label: "Uniaxial",
      stretch: [0.7, 1, 2.5],
      force: [-0.9, 0, 2.3],
    },
    {
      load_case: "ps",
      label: "Planar shear",
      error: "Planar deformation failed.",
    },
    { load_case: "bx", label: "Biaxial", stretch: [1, 1.75], force: [0, null] },
  ],
};

describe("force-stretch curves of the materials (#644)", () => {
  it("are of the hyperelastic models of the registry", () => {
    const models = MATERIAL_MODELS.filter((m) =>
      hasCurves({
        command: "material.add",
        name: "m",
        model: m.name,
        parameters: {},
      } as unknown as Command),
    ).map((m) => m.name);
    expect(models).toEqual([
      "NeoHooke",
      "NeoHookeCompressible",
      "MooneyRivlin",
      "Yeoh",
      "ThirdOrderDeformation",
      "Ogden",
      "ArrudaBoyce",
      "ExtendedTube",
      "FiniteStrainViscoelastic",
    ]);
    expect(LOAD_CASES).toEqual(["ux", "ps", "bx"]);
    const script = {
      command: "material.script",
      name: "soft",
      kind: "constitutive",
      file: "soft.py",
    } as Command;
    expect(hasCurves(script)).toBe(false);
    expect(fittable(script)).toBe(false);
  });

  it("of a time-dependent material at a stretch rate, not fitted (#683)", async () => {
    const viscoelastic = {
      command: "material.add",
      name: "rubber",
      model: "FiniteStrainViscoelastic",
      parameters: { mu: 1, eta: 10 },
    } as Command;
    expect(hasCurves(viscoelastic)).toBe(true);
    expect(fittable(viscoelastic)).toBe(false);
    expect(fittable(yeoh(0.5))).toBe(true);
    expect(RATE).toBe(0.1);
    // a material at another stretch rate is evaluated again
    const evaluate = vi.fn(async () => result);
    const cache = new CurvesCache(evaluate);
    const a = viscoelastic as unknown as ResolvedCommand;
    await cache.get(a, undefined, 0.1);
    await cache.get(a, undefined, 0.1);
    await cache.get(a, undefined, 1);
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(evaluate).toHaveBeenLastCalledWith(a, undefined, 1);
    expect(curvesKey(a, undefined, 1)).not.toBe(curvesKey(a, undefined, 0.1));
    expect(curvesKey(a, { ux: [1, 2] }, 1)).not.toBe(
      curvesKey(a, undefined, 1),
    );
  });

  it("take the values of the expressions of a material", () => {
    const commands = [
      { command: "parameter.add", name: "c", value: 0.25 } as Command,
      yeoh("2 * c"),
    ];
    expect(curvesMaterial("rubber", commands)).toMatchObject({
      parameters: { C10: 0.5 },
    });
    // a problem of an expression, or a material without curves
    expect(curvesMaterial("rubber", [yeoh("2 * d")])).toBeUndefined();
    expect(curvesMaterial("other", commands)).toBeUndefined();
  });

  it("are evaluated once per material, not per name", async () => {
    const evaluate = vi.fn(async () => result);
    const cache = new CurvesCache(evaluate, 2);
    const a = yeoh(0.5) as ResolvedCommand;
    await cache.get(a);
    await cache.get(yeoh(0.5, "renamed") as ResolvedCommand);
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(evaluate).toHaveBeenCalledWith(a, undefined, undefined);
    expect(curvesKey(a)).not.toContain("rubber");
    // the oldest one is dropped
    await cache.get(yeoh(0.6) as ResolvedCommand);
    await cache.get(yeoh(0.7) as ResolvedCommand);
    await cache.get(a);
    expect(evaluate).toHaveBeenCalledTimes(4);
  });

  it("cover the stretches of the measurements (ADR 0029)", async () => {
    const measured = [
      { load_case: "ux" as const, stretch: [1, 2.5, 4] },
      { load_case: "ux" as const, stretch: [0.8, 1.5] },
      { load_case: "bx" as const, stretch: [1, 1.8] },
    ];
    const ranges = stretchRanges(measured);
    expect(ranges).toEqual({ ux: [0.8, 4], bx: [1, 1.8] });
    expect(stretchRanges([])).toBeUndefined();
    // a material over other stretches is evaluated again
    const evaluate = vi.fn(async () => result);
    const cache = new CurvesCache(evaluate);
    const a = yeoh(0.5) as ResolvedCommand;
    await cache.get(a);
    await cache.get(a, ranges);
    await cache.get(a, ranges);
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(evaluate).toHaveBeenLastCalledWith(a, ranges, undefined);
    expect(curvesKey(a, ranges)).not.toBe(curvesKey(a));
  });

  it("evaluate a failed material again", async () => {
    const evaluate = vi
      .fn()
      .mockRejectedValueOnce(new Error("not ready"))
      .mockResolvedValueOnce(result);
    const cache = new CurvesCache(evaluate);
    await expect(cache.get(yeoh(0.5) as ResolvedCommand)).rejects.toThrow();
    await expect(cache.get(yeoh(0.5) as ResolvedCommand)).resolves.toBe(result);
  });

  it("reject a thrown error", async () => {
    const cache = new CurvesCache(() => {
      throw new TypeError("no runtime");
    });
    await expect(cache.get(yeoh(0.5) as ResolvedCommand)).rejects.toThrow(
      "no runtime",
    );
  });

  it("have a domain with the undeformed state", () => {
    expect(curvesDomain(result)).toEqual({ x: [0.7, 2.5], y: [-0.9, 2.3] });
    const tension: MaterialCurves = {
      incompressible: false,
      curves: [
        {
          load_case: "ux",
          label: "Uniaxial",
          stretch: [1.5, 2],
          force: [1, 2],
        },
      ],
    };
    expect(curvesDomain(tension)).toEqual({ x: [1, 2], y: [0, 2] });
    expect(
      curvesDomain({ incompressible: true, curves: [result.curves[1]] }),
    ).toBeUndefined();
  });
});
