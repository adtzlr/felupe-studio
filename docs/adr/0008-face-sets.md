# 0008 Face sets

- Status: Accepted
- Date: 2026-11-12

## Context

A pressure acts on faces, not on points. FElupe integrates it over a boundary region, e.g. `fem.RegionHexahedronBoundary(mesh, mask=...)`: the outer faces of the cells whose points are all in a mask of points. A field on this region, linked to the field of the solid, is the field of `fem.SolidBodyPressure`.

A model has one field container per section, merged with `fem.field.merge` ([ADR 0006](0006-control-points.md)). The ids of points and faces of the merged mesh change when a section is added or removed.

## Decision

A face set is a command of its own, `faceset.add {name, section, select}`: faces of the boundary of one section.

- **On a plane:** the outer faces of the section whose points are all on it, like a point set.
- **By their centers,** e.g. of faces picked in the viewport: every center takes the nearest outer face of the section within a tolerance.

The script makes the boundary region after the merge, on the merged mesh of the section, with the helper `boundary_faces()`:

```python
region_lid = boundary_faces(region_rubber_block.mesh, plane=(2, 20))
field_lid = fem.FieldContainer([fem.Field(region_lid, dim=3)])
field_lid.link(field)
```

FElupe selects faces by a mask of points. For picked faces, the helper takes the boundary region of the cells of these faces only, so a face enclosed by picked ones is not selected.

## Consequences

- A face set keeps its identity when the sections change.
- The selection of picked faces is ambiguous if their points also select other faces of the same cells, e.g. both sides of a plate one cell thick. The helper raises an error then. A selection of faces by their indices in FElupe would solve it.
- Cells without a boundary region in FElupe, e.g. wedges, have no face sets. The app notes it and blocks *Solve*.

## Alternatives

- **The ids of the faces:** change with the cells of the sections and with the merge.
- **A point set as a face set** (all faces whose points are in it): would also take the faces enclosed by picked ones, and a plane selects faces of other sections.
- **One face set for all sections:** a boundary region needs one mesh and one cell type. A pressure on two sections takes two face sets.

## Amendments

- 2026-12-15: Face sets of tetrahedrons, with the boundary regions of FElupe 12.5; since 2026-12-16 also of the MINI element (FElupe 12.6).
