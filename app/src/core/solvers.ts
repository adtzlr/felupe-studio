// The linear solver of a job, like felupe_studio.codegen.solver_source(): faer by
// default, SuperLU, spsolve of SciPy or PARDISO, also in single precision (ADR 0016),
// or an iterative method of SciPy.
import type { Command } from "./commands";
import type { Command as ResolvedCommand } from "./resolved";

type Job = Extract<Command, { command: "job.add" }>;
type ResolvedJob = Extract<ResolvedCommand, { command: "job.add" }>;

/** The default tolerance of a job, like `TOL` of the code generator. */
export const TOL = 0.01;

/**
 * The relative tolerance of the iterative solver of a job: its `rtol`, else two
 * orders of magnitude finer than the tolerance of the job (six digits), like
 * `solver_rtol()` in Python.
 */
export function solverRtol(job: ResolvedJob): number {
  if (job.solver?.rtol !== undefined) return job.solver.rtol;
  return Number(((job.tol ?? TOL) / 100).toPrecision(6));
}

/** A number in short exponential notation, e.g. 1e-4 or 1.49e-10. */
const exponential = (value: number) => value.toExponential().replace("e+", "e");

/**
 * A short description of the linear solver of a job, e.g. `minres, rtol 1e-4` or
 * `SuperLU, single precision`
 * (undefined without a solver: the default of FElupe); an expression of the
 * parameters as written.
 */
export function describeSolver(job: Job): string | undefined {
  const solver = job.solver;
  if (!solver) return undefined;
  // the linear equation system in single precision (ADR 0016)
  const single = solver.precision === "single" ? ", single precision" : "";
  if (solver.type === "superlu") return `SuperLU${single}`;
  if (solver.type === "spsolve") return `spsolve${single}`;
  if (solver.type === "pardiso") return `PARDISO${single}`;
  if (solver.type === "faer") return `faer${single}`;
  const rtol =
    typeof solver.rtol === "string"
      ? solver.rtol
      : typeof job.tol === "string" && solver.rtol === undefined
        ? `(${job.tol}) / 100`
        : exponential(solverRtol(job as ResolvedJob));
  return [
    solver.method ?? "minres",
    `rtol ${rtol}`,
    solver.maxiter !== undefined && `maxiter ${solver.maxiter}`,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * The round-off of the forces in single precision relative to the reaction forces,
 * `felupe_studio.runner.RoundOff`. The curves deviate by about a tenth of it; from 1e-2
 * on, the job panel warns.
 */
export const ROUNDOFF_WARNING = 1e-2;

/** The note of the round-off of a job of a model in single precision. */
export function roundoffNote(
  estimate: number | null | undefined,
): { text: string; warning: boolean } | undefined {
  if (estimate === undefined) return undefined;
  if (estimate === null)
    return { text: "Single precision (no reaction forces)", warning: false };
  const percent = estimate * 100;
  const value =
    percent < 0.01 ? "< 0.01" : Number(percent.toPrecision(2)).toString();
  if (estimate < ROUNDOFF_WARNING)
    return {
      text: `Single precision: round-off ${value} % of the reaction forces`,
      warning: false,
    };
  return {
    text:
      `Single precision: round-off of up to ${value} % of the reaction forces. ` +
      "Verify the results in double precision (Model settings).",
    warning: true,
  };
}
