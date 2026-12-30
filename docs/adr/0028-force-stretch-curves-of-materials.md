# 0028 Force-stretch curves of the materials

- Status: Accepted
- Date: 2026-12-14

## Context

A material is chosen by its behaviour in the elementary homogeneous deformations: uniaxial tension and compression, planar shear and equi-biaxial tension. FElupe plots the normal force per undeformed area over the stretch with `ConstitutiveMaterial.plot()`, and fits parameters to measured data of the same load cases with `optimize()`. The properties of a material in the app show its parameters only.

## Decision

- **The properties of a material of the registry show its curves** in one chart: the load cases uniaxial, planar shear and biaxial, named `ux`, `ps` and `bx` like the arguments of FElupe. The linear elastic and the elastic-plastic models and the materials of files have none.
- **Python evaluates the curves** (`felupe_studio.curves`), with the material made by the lines of the generated script. So the curves are those of the material of a job.
- **A material without a bulk modulus is incompressible,** by the rule of the formulation `u-p-J` ([ADR 0024](0024-formulations-of-the-sections.md)). The others solve their lateral stretches for free surfaces.
- **A material that depends on its history is loaded in cycles,** so the chart shows its softening or its hysteresis. The user chooses the amplitude and, for a time-dependent material, the stretch rate.
- **The curves follow the applied material,** not a draft of the form, and are kept by its values.

## Consequences

- The curves need the runtime. Before Pyodide has loaded, the properties wait for it.
- A load case that does not converge has an error of its own, while the others are shown.
- The chart is the place to compare a material with measurements and to judge a fit ([ADR 0029](0029-measurements-and-calibration.md)).
- An evaluation takes well below a second for a hyperelastic material, but seconds for one with many state variables. So the load cases and the resolution are a choice.

## Alternatives

- **The curves in TypeScript:** a second implementation of every model next to FElupe, and a fit would still need Python.
- **A picture of matplotlib:** Pyodide would have to load it, it would not follow the theme, and measured data could not be added.
- **The stretches in the command schema:** only Python needs them, and the models share them.

## Amendments

- 2026-12-17: Curves of time-dependent materials ([ADR 0030](0030-the-time-of-the-steps.md)) in three consecutive cycles, since the hysteresis of a cycle depends on the cycles before it.
- 2026-12-18: The load cases and the resolution are a choice, and the last cycle of increasing amplitudes is repeated.
