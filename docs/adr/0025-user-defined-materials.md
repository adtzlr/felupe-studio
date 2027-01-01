# 0025 User-defined materials

- Status: Accepted
- Date: 2026-11-25

## Context

The registry of the schema has the common material models. A user may need another one: a strain energy function, a combination of models, or a class of their own. FElupe takes any object with the methods `gradient` and `hessian`. Mesh scripts already run Python code of a project, as a file next to it ([ADR 0009](0009-mesh-scripts.md)).

## Decision

- **A user-defined material is a Python file next to the project,** like a mesh script. It can be edited and tried with any editor and Python, or edited in the app.
- **One command, `material.script {name, file, kind, …}`,** with a registry of its kinds:
  - `constitutive`: the file makes a variable `umat`, any constitutive model of FElupe, with the parameters of the model as variables;
  - `hyperelastic`: the file defines a strain energy function of tensortrax, which the script passes to `fem.Hyperelastic`;
  - `strain`: the file defines a strain-based function, which the script passes to `fem.MaterialStrain`.
- **The arguments of a function are fields of the material** (`arguments`). The app reads them from the signature.
- **The command says whether the material has a volumetric part of its own.** The rule of the formulations ([ADR 0024](0024-formulations-of-the-sections.md)) needs it without a run of the file.
- **The file runs once before a job.** The app evaluates the material, so an error is an issue of the material, with the traceback of the file, before *Solve*.
- **A template per kind** is part of the package, and a golden case runs each of them.

## Consequences

- A section takes a material of a file like one of the registry.
- A project may run Python code of its own, with the rules of the mesh scripts for it.
- A wrong `volumetric` is not detected.
- The state variables of a material of a file are carried through a job, but have no contour, except the Mullins effect of a strain energy function.
- Every job with a material of a file loads tensortrax in the browser ([ADR 0034](0034-wheels-loaded-on-demand.md)), whether the file needs it or not.

## Alternatives

- **Code inside the project file:** one file less, but no editor, no `python soft.py` to try it, and long strings in JSON.
- **A command per kind:** three commands of one kind of object.
- **The arguments of a function in `parameters`:** `parameters` lists parameters of the model, which are references. One name would have two meanings.
- **Young's modulus and Poisson's ratio as fields,** converted by the script: a convention that the function does not show. The template converts them itself.
- **The shapes of the state variables from the function:** it needs the state variables before it can run. The run before a job checks the shapes instead.
- **The volumetric part from a run of the file:** the validation would need Python.

## Amendments

- 2027-01-01: The app has a simple editor of the files, as for the mesh scripts ([ADR 0009](0009-mesh-scripts.md)). A new material starts with the template of its kind in this editor.
