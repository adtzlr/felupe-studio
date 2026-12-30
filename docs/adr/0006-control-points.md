# 0006 Control points

- Status: Accepted
- Date: 2026-11-10

## Context

A multi-point constraint (`fem.MultiPointConstraint`) connects points of the mesh to a center point, and optionally to a rotation point. These points are usually not nodes of the imported mesh, e.g. the center of a face plus an offset. For a single mesh, FElupe adds such points with `fem.Mesh.add_points()`.

A model of felupe-studio has one field container per section, merged into the top-level field with `fem.field.merge`. The ids of the points of the merged mesh change when a section is added or removed.

## Decision

A control point is a command of its own, `point.add {name, coordinates}`. All control points of a model form one mesh of vertices, whose field container is merged after those of the sections:

```python
region_control_points = vertex_region([[4, 0.5, 0.5]])
field_control_points = fem.FieldContainer([fem.Field(region_control_points, dim=3)])
field = fem.field.merge([field_section_hard, field_section_soft, field_control_points])
```

- A control point is a point set of one point, found by its coordinates. Boundaries, constraints and the curve of a job reference it by its name.
- It has no stiffness of its own. The validation asks for a boundary or a constraint of every component.
- The results and the exports show the cells of the sections only.

## Consequences

- The fields and the solid bodies of the sections do not change with the control points.
- A control point keeps its identity when the sections change, because it is found by its coordinates.
- A control point at the coordinates of a node is merged with that node and takes its stiffness. The app warns about it.

## Alternatives

- **`fem.Mesh.add_points()` on the mesh of a section:** the point would belong to one section, and its id would depend on it. A model of several sections has no natural owner for it.
- **Points by the ids of the merged mesh:** the ids change with the sections.
