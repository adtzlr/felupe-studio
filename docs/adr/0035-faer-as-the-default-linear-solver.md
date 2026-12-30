# 0035 faer as the default linear solver

- Status: Accepted
- Date: 2026-12-10

## Context

The factorization of the stiffness matrix takes a large part of the time of a 3D model, and more the larger the model is. The default was SuperLU of SciPy, the default of FElupe. In Pyodide, the numeric factorization of quadratic tetrahedrons with 18,449 degrees of freedom takes 6.39 s.

PARDISO is much faster ([ADR 0014](0014-local-python-runtime.md)), but it has no build for WebAssembly. So a user of the browser had no fast direct solver.

felupe-faer wraps the sparse factorizations of the Rust library faer for FElupe: LDLᵀ of a symmetric matrix with a nested dissection ordering. The same factorization takes 0.69 s. It has wheels for Linux, macOS, Windows and Pyodide.

## Decision

- **A job without a `solver` solves with faer,** in the browser and in Python on the computer. The other solvers stay as a choice of the job.
- **felupe-faer is a dependency of the package** and a wheel that the app loads at its start. There is no fallback to SuperLU.
- **The script names the solver:** `solver=felupe_faer.FaerSolver()`, since the default of FElupe is another one.
- **The schema version stays.** A missing `solver` means another solver than before, but the same results within the tolerances of the golden tests.

## Consequences

- Larger 3D models are solved faster in the browser without a setting, and both runtimes have the same default.
- An exported script needs felupe-faer beside FElupe.
- FElupe Studio depends on a compiled package that has to publish a wheel for the Python version of every new Pyodide. It is maintained together with FElupe.
- LDLᵀ is for symmetric matrices, without pivoting for stability. felupe-faer checks the backward error of a solution and falls back to LU, e.g. for contacts with friction. A singular matrix gives `NaN`, so the job stops as with SuperLU.
- The curves of the golden tests are still those of SuperLU, an independent reference for faer.

## Alternatives

- **SuperLU as the default and faer as an option:** no new dependency, but the slow solver for everyone who does not know the setting.
- **faer if it is installed, else SuperLU:** the same project would be solved by different solvers, and the script would need a `try` around its import.
- **PARDISO as the default on the computer:** fast, but the two runtimes would differ, and it has no wheels for macOS on Apple silicon.
- **An iterative solver:** needs less memory, but a preconditioner and a tolerance that fit the model, and nearly incompressible materials and contacts are badly conditioned.
