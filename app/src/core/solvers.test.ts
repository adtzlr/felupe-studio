import { describe, expect, it } from "vitest";
import type { Command } from "./resolved";
import {
  describeSolver,
  linearSolverNote,
  roundoffNote,
  solverRtol,
} from "./solvers";

type Job = Extract<Command, { command: "job.add" }>;

const job = (extra: Partial<Job>): Job => ({
  command: "job.add",
  name: "job_1",
  steps: ["step_1"],
  ...extra,
});

describe("the linear solver of a job (#203)", () => {
  it("has a relative tolerance from the tolerance of the job, like Python", () => {
    const iterative = { type: "iterative", method: "minres" } as const;
    expect(solverRtol(job({ solver: iterative }))).toBe(1e-4);
    expect(solverRtol(job({ tol: 1.49e-8, solver: iterative }))).toBe(1.49e-10);
    expect(solverRtol(job({ tol: 0.03, solver: iterative }))).toBe(3e-4);
    expect(solverRtol(job({ solver: { ...iterative, rtol: 1e-6 } }))).toBe(
      1e-6,
    );
  });

  it("is described shortly", () => {
    expect(describeSolver(job({}))).toBeUndefined();
    expect(describeSolver(job({ solver: { type: "superlu" } }))).toBe(
      "SuperLU",
    );
    expect(describeSolver(job({ solver: { type: "spsolve" } }))).toBe(
      "spsolve",
    );
    // the linear equation system in single precision (ADR 0016)
    expect(
      describeSolver(job({ solver: { type: "superlu", precision: "single" } })),
    ).toBe("SuperLU, single precision");
    expect(
      describeSolver(job({ solver: { type: "spsolve", precision: "single" } })),
    ).toBe("spsolve, single precision");
    expect(
      describeSolver(job({ solver: { type: "superlu", precision: "double" } })),
    ).toBe("SuperLU");
    // PARDISO of Intel oneMKL in Python on the computer (#308)
    expect(describeSolver(job({ solver: { type: "pardiso" } }))).toBe(
      "PARDISO",
    );
    expect(
      describeSolver(job({ solver: { type: "pardiso", precision: "single" } })),
    ).toBe("PARDISO, single precision");
    // faer of felupe-faer (#617)
    expect(describeSolver(job({ solver: { type: "faer" } }))).toBe("faer");
    expect(
      describeSolver(job({ solver: { type: "faer", precision: "single" } })),
    ).toBe("faer, single precision");
    expect(
      describeSolver(
        job({
          tol: 1.49e-8,
          solver: { type: "iterative", method: "gmres", maxiter: 200 },
        }),
      ),
    ).toBe("gmres, rtol 1.49e-10, maxiter 200");
  });
});

describe("roundoffNote", () => {
  it("is none of a model in double precision", () => {
    expect(roundoffNote(undefined)).toBeUndefined();
  });

  it("says the estimate of a model in single precision (#297)", () => {
    expect(roundoffNote(null)).toEqual({
      text: "Single precision (no reaction forces)",
      warning: false,
    });
    expect(roundoffNote(0.0065043)).toEqual({
      text: "Single precision: round-off 0.65 % of the reaction forces",
      warning: false,
    });
    expect(roundoffNote(1e-7)?.text).toBe(
      "Single precision: round-off < 0.01 % of the reaction forces",
    );
  });

  it("warns from 1e-2 on, e.g. steel bonded to rubber", () => {
    expect(roundoffNote(0.4267)).toEqual({
      text:
        "Single precision: the round-off of the forces may be 43 % of the " +
        "reaction forces. Check the results in double precision (Model settings).",
      warning: true,
    });
  });
});

describe("linearSolverNote", () => {
  it("is none without times, e.g. of SuperLU", () => {
    expect(linearSolverNote(undefined)).toBeUndefined();
  });

  it("says the times of faer summed up over the solves of a job (#621)", () => {
    expect(
      linearSolverNote({
        solves: 18,
        analyze: 0.0074,
        factorize: 0.41,
        solve: 0.0032,
        kind: "ldlt",
        dtype: "float64",
      }),
    ).toBe(
      "Linear solver: 18 solves, analysis 0.01 s, factorization 0.41 s, " +
        "solve < 0.01 s (LDLᵀ, double precision)",
    );
    expect(
      linearSolverNote({
        solves: 1,
        analyze: 0,
        factorize: null,
        solve: 1.234,
        kind: "lu",
        dtype: "float32",
      }),
    ).toBe(
      "Linear solver: 1 solve, analysis < 0.01 s, factorization –, " +
        "solve 1.23 s (LU, single precision)",
    );
  });
});
