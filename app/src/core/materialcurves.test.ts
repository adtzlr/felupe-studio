import { describe, expect, it, vi } from "vitest";
import type { Command } from "./commands";
import {
  curvesDomain,
  curvesKey,
  CurvesCache,
  curvesMaterial,
  hasCurves,
  LOAD_CASES,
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
    ]);
    expect(LOAD_CASES).toEqual(["ux", "ps", "bx"]);
    const script = {
      command: "material.script",
      name: "soft",
      kind: "constitutive",
      file: "soft.py",
    } as Command;
    expect(hasCurves(script)).toBe(false);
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
    expect(evaluate).toHaveBeenCalledWith(a);
    expect(curvesKey(a)).not.toContain("rubber");
    // the oldest one is dropped
    await cache.get(yeoh(0.6) as ResolvedCommand);
    await cache.get(yeoh(0.7) as ResolvedCommand);
    await cache.get(a);
    expect(evaluate).toHaveBeenCalledTimes(4);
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
