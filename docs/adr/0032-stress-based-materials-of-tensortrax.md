# 0032 Stress-based materials of tensortrax

Status: Accepted

## Context

The material registry has models of a strain energy (`fem.Hyperelastic` of a function of tensortrax, or a class of FElupe) and of a strain (`fem.MaterialStrain`, #191). The MORPH model (#688) is neither: it is a function of tensortrax in terms of the stress, with thirteen state variables of its load history, `fem.constitution.tensortrax.Material(fem.morph, p=[...], nstatevars=13)`. Its eight parameters are one list `p`, not keywords. It depends on its load history but not on the time (unlike the viscoelastic models of ADR 0030), and its tangent is not symmetric.

## Decision

- **A third kind of models of the registry**: `x-felupe` with a `material` (the class), its `function`, the name of the `list` of its parameters and `nstatevars`, e.g. `{"material": "fem.constitution.tensortrax.Material", "function": "fem.morph", "list": "p", "nstatevars": 13}`. The parameters stay fields of their own in the schema, the form and the command (`p1` … `p8`, with labels, descriptions, defaults and `x-quantity`), and the code generation writes them as the list in their order: `fem.morph, p=[...], nstatevars=13`. A bulk modulus marked `volumetric` is a `fem.Volumetric` after it, like for the hyperelastic models. A model of tensortrax, hyperelastic or stress-based, loads the package `tensortrax` in the app.
- **`"history": true`** marks a model that depends on its load history but not on the time: it takes no time step. Its force-stretch curves are the cycles of the *Loading* (#686) without a stretch rate and without times; the app hides the rate. Like a time-dependent material, it is not fitted: a fit of curves that depend on the path needs the path of the measurement.
- **The curves of a stress-based material are isochoric** (`fem.ViewMaterialIncompressible`, the bulk modulus left out). The compressible view solves every point for the lateral stretches, about 0.1 s a point for MORPH, more than a minute for the curves of three load cases (more in Pyodide); the isochoric ones take about 3 s.
- **`"unsymmetric": true`** marks a model with a tangent that is not symmetric. The iterative methods for symmetric matrices, `minres` and `cg`, are an error of the rule `solver_symmetry` with such a material in a section of a step, like the friction of a contact. The direct solvers stay as they are: faer by default factorizes with LDLᵀ and falls back to LU (`symmetric=None`), so MORPH does not get `FaerSolver(symmetric=False)`. A clamped cube of MORPH (6³ cells, a bulk modulus of 50, cycles to 0.5 and 0.75) converges with the default at tolerances of 0.01 and 0.1 (6.1 s and 5.6 s); LDLᵀ alone (`symmetric=True`) does not converge. On a cube of 13³ cells the default took 136 s and LU alone 152 s with the same forces: the evaluation of the material dominates.
- **A ribbon group of one model** (*Inelasticity*) is a button of the model, labeled by the group, like other groups of one item.

## Consequences

- MORPH is a model of the registry with its form, validation, script, results (its state variables, like those of any material) and curves; the golden case `cube_morph` follows the path of the Mullins cubes and agrees with FElupe along it.
- Another stress-based model of tensortrax with a parameter list is a schema definition and tests, no code.
- The MORPH model is unstable for strongly distorted states (FElupe raises *Eigenvalues did not converge*), e.g. of a clamped cube with a large bulk modulus: this is a property of the model, documented in the commands.
- Not in this decision: compressible curves of stress-based materials, a fit along the path of a measurement, and the other stress-based models of `fem.constitution.tensortrax.models.lagrange`.

## Alternatives

- **One parameter `p` of eight values**, like the Prony series: the form would show a list without the meanings of its entries, defaults per entry and the quantity of the stress-like ones.
- **`FaerSolver(symmetric=False)` for unsymmetric materials**: slower than LDLᵀ, which is enough near convergence at the usual tolerances of 0.01 and 0.1, and faer falls back to LU by itself.
- **Compressible curves**: exact for a given bulk modulus, but too slow for a chart that follows the edits of the parameters.
