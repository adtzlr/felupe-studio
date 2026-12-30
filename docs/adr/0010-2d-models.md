# 0010 2D models

- Status: Accepted
- Date: 2026-11-13

## Context

FElupe solves plane strain and axisymmetric models with 2D cells and fields of two components; their deformation gradient and stresses are 3×3. The axisymmetric field takes x as the axis of rotation and y as the radius. A rotation point of a 2D multi-point constraint has the rotation about z as its first component.

The commands, the viewer and the results of felupe-studio were made for three components.

## Decision

A model is 3D or 2D by `analysis` of `model.settings`: `3d` (the default), `plane-strain` or `axisymmetric`, one type per model.

- **The commands keep three components.** A 2D model is the plane z = 0 of a 3D one. The validation reports a z where a 2D model has none, and the script takes x and y.
- **Rotations are about z,** also in the commands of a plane strain model. The script and the runner map them to the component of FElupe. A rotation point in an axisymmetric model is an issue, since a rotation about z is no motion of an axisymmetric body.
- **Meshes** have the cells of the dimension of the model. The z of the points of a mesh file is dropped.
- **Face sets** of a 2D model are edges of the cells, with the same command.
- **Results** have three components with z = 0, so the viewer, the contours and the exports are those of 3D models. The forces are per unit thickness (plane strain) or totals over the circumference (axisymmetric).

## Consequences

- The projects, the forms and the schema need no 2D variants. A change of the analysis keeps the commands and shows what does not fit as issues.
- Every rule about components has to know the analysis of the model.
- Not supported: plane stress (FElupe has it only for linear elasticity), mixed 2D and 3D models, and a revolved view of an axisymmetric model.

## Alternatives

- **Two components in the commands of 2D models:** exact, but every command, form and rule would need variants, and a model could not change its type.
- **The convention of FElupe for rotation points:** fewer mappings, but the same command would mean a rotation about x in 3D and about z in 2D.
- **Edge sets as a command of their own:** clearer names, but the same selection, script and pressures as face sets.

## Amendments

- 2026-12-15: Face sets of triangles, with the boundary regions of FElupe 12.5; since 2026-12-16 also of the MINI element (FElupe 12.6).
