# 0028 Force-stretch curves of the materials

Status: Accepted

## Context

A material is chosen by its behaviour in the elementary homogeneous deformations: uniaxial tension and compression, planar shear and equi-biaxial tension. FElupe plots it with `ConstitutiveMaterial.plot(incompressible=..., ux=..., ps=..., bx=...)`: the normal force per undeformed area over the stretch, by `fem.ViewMaterial`, or by `fem.ViewMaterialIncompressible` for an incompressible material. The docstring of every hyperelastic model plots it with the load cases that suit the model. The properties of a material in the app had its parameters only (#644).

`ConstitutiveMaterial.optimize(ux=..., ps=..., bx=..., incompressible=..., relative=...)` fits the parameters of a material to measured data of the same load cases, each one optional: the stretches and the normal force per undeformed area of a test. A calibration in the app would use it, and its result is judged by the same curves.

## Decision

- **The properties of a hyperelastic material of the registry show its curves** (`material.add` of a model of the group *Hyperelasticity*): one chart of the load cases uniaxial (`ux`), planar shear (`ps`) and biaxial (`bx`), with the stretch `l/L` and the normal force per undeformed area `N/A` in the unit of a stress of the model (e.g. MPa). The strain-based models and the materials of files (ADR 0025) have none in this first step.
- **The load cases are named like the arguments of FElupe,** `ux`, `ps` and `bx`, in this order, and each one may be left out (`curves(material, load_cases)` of `felupe_studio.curves`), like the arguments of `plot()` and of `optimize()`.
- **Incompressible without a bulk modulus:** a material whose model has an optional bulk modulus, and none is given (`needs_bulk`, the same rule as the u-p-J formulation, ADR 0024), is incompressible: its curves are those of `fem.ViewMaterialIncompressible`. The others, `NeoHookeCompressible` or a material with its bulk modulus, are those of `fem.ViewMaterial`, whose lateral stretches are solved for free lateral surfaces.
- **The stretches are those of the docstrings of FElupe:** the hyperelastic models of the registry plot the load cases of `fem.ViewMaterial` in their docstrings (`ux` 0.7 to 2.5, `ps` 1 to 2.5, `bx` 1 to 1.75). A material with the Mullins effect (#346) is loaded and unloaded in uniaxial cycles to 2.5 and 3.5, like the docstring of `fem.ogden_roxburgh`, so the chart shows its softening.
- **Python evaluates the curves:** a request `material-curves` with the `material.add` command, with the values of its expressions, answers the curves as JSON text: whether the material is incompressible, and per load case its label, its stretches and forces (`null` where the volume ratio is not positive), or its error, e.g. a uniaxial deformation that did not converge, while the other load cases are shown. The material is made by the lines of the generated script (`material_call`), so the curves are those of the material of a job. The worker loads tensortrax for it, like for a material of a file.
- **The app evaluates a material once:** the curves are kept by the material without its name (the last 32), so switching between materials, undo or renaming shows them at once; a failed evaluation is evaluated again. The curves follow the applied material, not a draft of the form.

## Consequences

- The curves need the runtime: without one, e.g. before Pyodide has loaded, the properties wait for it.
- An evaluation in Pyodide takes milliseconds for an incompressible material; a compressible one solves its lateral stretches by `scipy.optimize.root` and takes longer, still well below a second.
- The colors of the load cases are tokens of the themes (`--color-series-ux`, `-ps`, `-bx`), with a contrast of at least 3 on the surfaces.
- A time-dependent model of the group *Viscoelasticity* has curves too, loaded and unloaded in three consecutive cycles of a chosen loading at a stretch rate with the times of the stretches, and no fit (#683, ADR 0030).
- The load cases of the chart are checked and the stretches have a resolution (#704): a load case that is not checked is not evaluated (`curves(material, load_cases)` takes their names), all of a hyperelastic material are checked by default, only uniaxial of one that depends on its load history. The resolution *Default* has 10 stretches per unit stretch, *Fine* 20 like `fem.ViewMaterial` (`RESOLUTIONS`), e.g. 109 instead of 217 stretches per load case of the cycles of MORPH.

### A calibration with `optimize()`

A later step can fit the parameters of a material on the same terms:

- measured data per load case (`ux`, `ps`, `bx`), each one optional, e.g. a CSV file of the stretches and the normal force per undeformed area next to the project, like a mesh file;
- `incompressible` by the same rule as the curves, and absolute or relative residuals (`relative`);
- a request like `material-curves` that runs `umat.optimize(...)` on the material of `felupe_studio.curves.umat()` and answers the fitted parameters with the curves of the fitted material over the measured stretches (`curves(material, ranges=...)`);
- the measured points in the chart of the curves, and the fitted parameters applied to the `material.add` command, so undo restores the parameters before the fit.

## Alternatives

- **The curves in TypeScript:** the stress of every model, of the Mullins effect and of the compressible load cases would be a second implementation next to FElupe, and a fit would still need Python.
- **A picture of `plot()` of matplotlib:** Pyodide would load matplotlib, the picture would not follow the theme, and measured data could not be added to it.
- **The stretches in the command schema,** per model (`x-felupe`): only Python needs them, and the models of the registry share those of `fem.ViewMaterial`.
