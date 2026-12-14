import { describe, expect, it } from "vitest";
import type { MaterialAdd } from "./commands";
import {
  defaultFitted,
  fitParameters,
  formatValue,
  withValues,
} from "./materialfit";

const material = {
  command: "material.add",
  name: "rubber",
  model: "MooneyRivlin",
  parameters: { C10: 0.4, C01: "c01", bulk: 5000 },
  mullins: { r: 3, m: 0.5, beta: 0.1 },
} as unknown as MaterialAdd;

describe("the fit of a material on measurements (#646)", () => {
  it("fits the parameters of its model, not its compressibility", () => {
    const parameters = fitParameters(material);
    expect(parameters.map((p) => p.key)).toEqual([
      "C10",
      "C01",
      "bulk",
      "mullins.r",
      "mullins.m",
      "mullins.beta",
    ]);
    // a parameter of an expression is held
    expect(parameters[1]).toMatchObject({ expression: true, fitted: false });
    expect(parameters[3].label).toBe("Mullins r");
    expect(defaultFitted(material)).toEqual(["C10"]);
    const ogden = {
      ...material,
      model: "Ogden",
      parameters: { mu: [1, 0.1], alpha: [2, "a"] },
    } as unknown as MaterialAdd;
    expect(defaultFitted(ogden)).toEqual(["mu"]);
  });

  it("replaces the values of the command by the fitted ones", () => {
    const fitted = withValues(material, {
      C10: 0.35,
      "mullins.m": 0.8,
    }) as unknown as typeof material & {
      mullins: Record<string, number>;
    };
    expect(fitted.parameters).toEqual({ C10: 0.35, C01: "c01", bulk: 5000 });
    expect(fitted.mullins).toEqual({ r: 3, m: 0.8, beta: 0.1 });
    // the command is not changed
    expect(material.parameters).toEqual({ C10: 0.4, C01: "c01", bulk: 5000 });
  });

  it("formats the values compactly", () => {
    expect(formatValue(0.123456789)).toBe("0.1235");
    expect(formatValue([1, 0.00012346])).toBe("[1, 0.0001235]");
    expect(formatValue("2 * c")).toBe("2 * c");
  });
});
