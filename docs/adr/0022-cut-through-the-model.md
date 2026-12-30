# 0022 A cut through the model

- Status: Accepted
- Date: 2026-11-22

## Context

The viewport draws the outer surfaces of the sections, so the inside of a model is not seen, e.g. the rubber of a bushing between its sleeves. A cut by a plane normal to x, y or z should show it, in the model and in the results.

The outer surfaces are made in Python with `triangulate_surface` of FElupe, which follows the shape functions of quadratic cells. A sparse matrix interpolates the values at the points of the mesh to the points of the surface. The app draws them as they are, and the vendored viewer ([ADR 0004](0004-viewer.md)) only knows surfaces, lines and points.

## Decision

- **The cut goes through the undeformed model.** In the results, the cut face deforms with the model, so it shows the same material points in every substep and at every scale.
- **The cut is made in Python and is a surface like any other** (`felupe_studio.cuts`): the outer surface clipped at the plane, and the cut face. So the colors, the hover, the extremes and the picture of the view work with it unchanged.
- **The cells are cut through their faces.** A cell at the plane is split into tetrahedrons, from the triangles of its faces to its center, and every tetrahedron is cut. The faces are triangulated like the outer surface, so the cut face meets it without a gap, also at curved faces.
- **The points of a cut are interpolated linearly** on their edges, as rows of the sparse matrix. So a new substep, a quantity or a scale needs only a sparse product.
- **What is drawn over the model is cut in the app** by the same plane: markers, lines, face sets, rigid surfaces and construction meshes.
- **The cut is a setting of the view,** not of the project.
- **The model stays whole:** a pick on a cut mesh is a pick of its outer surface, and the ranges and the extremes are those of the whole sections.

## Consequences

- A new cut is a request to Python, about 35 ms for 8000 hexahedrons in the browser ([Benchmarks](../benchmarks.md#a-cut-through-the-model-395)). The slider asks for it when it stops.
- During a run, the worker takes no requests, so the live results keep the cut of the start of the run.
- The cut face has more triangles than needed, about 18 per cut hexahedron. That is simple and the same for every cell type.
- The code uses private helpers of `felupe.view._surface`. The tests of the cut (a closed surface of every cell type) catch a change in FElupe.

## Alternatives

- **A clipping plane of the viewer:** hides the half, but has no cut face and no values inside, and changes the vendored viewer.
- **The cut in the app:** the app has the outer surfaces only, not the cells and their shape functions.
- **A cut through the deformed model:** shows other material points in every substep, and has to be made again for each of them.
- **Tetrahedrons without the center of the cell:** fewer triangles, but their diagonals are not those of the outer surface (gaps), and quadratic cells are not subdivided.
- **Quadratic cells cut through their corners:** the straight cut face does not meet the curved outer surface.
- **Tables of the cases per cell type:** many cases, and none for subdivided faces.
- **The symbols over the results clipped in the deformed model:** would not meet the cut face, which moves with the material.
