# 0019 Mesh tools

- Status: Accepted
- Date: 2026-11-19

## Context

The meshes of a model come from files and from Python scripts ([ADR 0009](0009-mesh-scripts.md)). FElupe makes structured meshes in a few lines, with primitives (`Line`, `Rectangle`, `Cube`, …) and operations (`expand`, `revolve`, `fill_between`, …). The app should make such meshes as objects of the model, with expressions of parameters ([ADR 0013](0013-expressions-of-parameters.md)).

The tools change the dimensions of a mesh, of its **points** and of its **cells**. Both may differ: `expand` makes quads of lines, and the two lines of a `fill_between` have 1D cells and 2D points.

## Decision

- **One command per step of a mesh,** `mesh.generate {name, tool, inputs, parameters}`. Every step is a named mesh object ([ADR 0003](0003-command-interpretation.md)); `inputs` are the names of earlier meshes, made by tools, of files or of scripts.
- **The tools are a registry in the schema,** like the materials. A definition has the label of a tool, its FElupe call, its parameters and its rule of the dimensions (`x-dimension`). The forms, the validation and the script are made from it.
- **The dimensions and the cell type of a made mesh are known from the commands alone,** without a run of Python. Only what a file or a script decides, e.g. its cell type if the command does not give it, is checked after it is read.
- **Model meshes and construction meshes.** A mesh whose points and cells have the dimension of the model is a model mesh and may have cell sets. Every other mesh is a construction mesh: an input of tools, drawn in the viewport, not part of the model. A mesh of a file or a script is one if its command asks for 2D cells in a 3D model, e.g. a profile to revolve.
- **The conventions are those of FElupe:** the order of the axes, the length of the vectors, points per edge, angles in degrees.
- **The script has one line per step,** with the name of the step as its variable. The worker makes the meshes with the same lines and keeps them, so a change makes only the meshes again that depend on it.
- **Operations keep the cell tags of their inputs,** so a cell set of tags works on a made mesh.

## Consequences

- The script reads like FElupe written by hand.
- A new tool is a definition in the schema, an emitter of its line, and a rule of its own only if its output depends on more than the cell type of its input. The [command reference](../commands.md#meshes-made-by-tools) lists the tools.
- The rules of the dimensions exist in Python and in TypeScript, and have to follow a change of a tool in FElupe.
- The tags rely on the order in which FElupe makes the cells of an operation.
- A mesh of several steps is several objects in the browser. The meshes that another tool uses are hidden by default and shown below the mesh that uses them.

## Alternatives

- **A command type per tool:** many command types, each with its own validation and form.
- **One command with a list of operations:** fewer objects, but the meshes between the steps could not be selected, drawn or taken by two tools.
- **The dimensions from the worker:** a simpler registry, but the validation would need a run of Python, and the forms could not know the length of a vector.
- **Points always in 3D:** the tools of FElupe rely on the dimension of the points, so the script would not be the one of FElupe.
- **Reused names in the script** (`face = face.add_runouts(...)`): shorter, but a step would have no variable and no line of its own.
- **Meshes of scripts only:** every mesh is possible, but a user has to write Python, and its values are no fields of the app.

## Amendments

- 2026-11-25: The tools take the meshes of files and scripts too, not only those made by tools, and keep their cell tags.
