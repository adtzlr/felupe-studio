# 0016 Single precision

- Status: Accepted
- Date: 2026-11-18

## Context

Large models hit the memory limit of WebAssembly first: a tab gets at most 4 GB, often less. The factorization of the linear equation system is the largest array, followed by the matrix, the gradients of the regions, the stresses and the tangents. FElupe can build regions, fields and items in `float32`.

Measured with FElupe 12.1, a cube of 27,783 degrees of freedom ([Benchmarks](../benchmarks.md#the-linear-equation-system-in-single-precision-adr-0016)):

| Precision | Time | Memory | Deviation of the curves |
| --- | ---: | ---: | --- |
| double | 45 s | 1083 MB | |
| only the linear equation system in `float32` | 22 s | 826 MB | within the tolerance of the job |
| the whole model in `float32` | 17 s | 575 MB | depends on the model: 5e-5 to 4e-2 |

Stiff parts bonded to soft ones are beyond `float32`: in the sandwich spring (steel and rubber), the round-off of the residual forces is 6 % of the reaction forces.

## Decision

There are two settings, both `double` by default:

- **The precision of the linear solver of a job** (`solver.precision`): the matrix and the factorization are in `float32`; the model, the residual forces and the convergence check stay in double precision. So the results are those of double precision, for every model.
- **The precision of the model** (`model.settings.precision`): the regions and the fields are in `float32` too. It is a setting of the model, because they are built once for all jobs. Its accuracy depends on the model, so every job reports an estimate of the round-off of the forces relative to the reaction forces. Above 1e-2, the app warns and suggests double precision.

## Consequences

- With the linear solver in single precision, a large model takes about a quarter less memory and up to half the time, with a few more iterations at tight tolerances. The memory is not halved, since the Newton iteration keeps the matrix in double precision.
- The estimate is cautious: the measured deviation is about a tenth of it ([Benchmarks](../benchmarks.md#the-model-in-single-precision-297)). It relies on every item being assembled in the precision of the field, so an extension or a material that returns `float64` makes it too small.
- An ill-conditioned system (a condition number above about 1e7) may not converge in single precision. Double precision is the fallback.
- Indefinite systems, e.g. mixed fields of tetrahedrons, are slower with SuperLU, which falls back to pivoting.

## Alternatives

- **Only the model in single precision:** no safe option for models of steel and rubber.
- **An explicit absolute tolerance of the Newton iteration** to reach convergence in `float32`: depends on the units and the model.
- **Iterative solvers in single precision:** their memory is the matrix only, and in `float32` they do not reach a relative tolerance of 1e-4 for ill-conditioned systems.

## Amendments

- 2026-11-18: The precision of the model, with FElupe 12.1.1 (adtzlr/felupe#1293, adtzlr/felupe#1294).
- 2026-11-26: Elastic-plastic models are in `float32` throughout, with FElupe 12.1.2 (adtzlr/felupe#1301); since 2026-12-04 also the strain-based linear elastic one, with FElupe 12.2 (adtzlr/felupe#1308).
- 2026-11-30: Contacts between bodies are assembled in the precision of the field, with felupe-contact 0.1.1 (adtzlr/felupe-contact#16).
- 2026-12-09: The solver faer in single precision refines the increment in double precision.
