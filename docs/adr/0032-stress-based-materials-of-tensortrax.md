# 0032 Stress-based materials of tensortrax

- Status: Accepted
- Date: 2026-12-17

## Context

The registry has models of a strain energy (`fem.Hyperelastic`) and of a strain (`fem.MaterialStrain`). The MORPH model is neither: it is a function of tensortrax for the stress, with thirteen state variables of its load history. Its eight parameters are one list, not keywords. It depends on its load history but not on the time, and its tangent is not symmetric.

## Decision

- **A third kind of models in the registry,** stress-based functions of tensortrax. The parameters are fields of their own in the schema and the form, and the code generation writes them as the list of the function.
- **Properties of a model are flags of its definition:** `history` (its curves are cycles without a rate, and it is not fitted) and `unsymmetric` (iterative solvers for symmetric matrices are an issue).
- **The direct solvers stay as they are.** faer factorizes with LDLᵀ and falls back to LU by itself.
- **The force-stretch curves are isochoric,** without the bulk modulus.

## Consequences

- Another stress-based model with a list of parameters is a definition and tests, no code.
- The curves of a material with a bulk modulus are not exactly those of the material in a job.
- MORPH is unstable for strongly distorted states. That is a property of the model, documented in the [command reference](../commands.md).

## Alternatives

- **One parameter of eight values:** a list without the meanings, defaults and units of its entries.
- **Always LU for unsymmetric materials:** not faster in the measured cases (152 s instead of 136 s for a cube of 13³ cells), since LDLᵀ is enough near convergence.
- **Compressible curves:** exact, but every point has to be solved for its lateral stretches, more than a minute instead of about 3 s.
