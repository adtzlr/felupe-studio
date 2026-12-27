# 0026 Contact between bodies

Status: Accepted

## Context

ADR 0011 connects points with rigid surfaces. It did not support a contact between two deformable bodies, or of a body with itself, e.g. a rubber buffer pressed on a plate that bends, or the walls of a tube or of a slit that touch each other.

felupe-contact, an extension package of FElupe, has `SolidBodyContact`:
- a surface-to-surface contact of the faces on the outline of the meshes of solid bodies, with a regularized penalty and optional Coulomb friction;
- an item of a `fem.Step` like a `SolidBody`;
- 3D, plane strain and axisymmetric fields;
- the boundary regions of linear and quadratic hexahedrons and quads.

It also has a Nitsche contact (`SolidBodyContactNitsche`), which v0.12 leaves out (since #670, the method *stress-based*). felupe-contact 0.1.0 is on PyPI and a dependency of felupe-studio (#461). The app loads its wheel only for a model with a contact between bodies, like tensortrax (ADR 0017).

A spike (#460) ran `SolidBodyContact` in a script like the generated one. The contact takes the solid bodies of the sections after `fem.field.merge`, also with mixed fields and the vertices of control points, and the point sets of the script limit its faces.

## Decision

- **A command of its own,** `bodycontact.add {name, section, primary, points, points_primary, …}` (#462), beside `contact.add` of the rigid surfaces, of the kind *constraint*.
  - A project with it does not open in v0.11, which names the command (#344).
  - The forms of the two kinds of contact stay apart: a rigid surface and its points here, two sections there.
- **The arguments of `SolidBodyContact`, with its names and defaults:**
  - `section` and `primary` are the sections of the secondary and of the primary surface (`field`, `field_primary`). Without `primary`, the section is its own primary surface, so all bodies of its mesh may touch each other.
  - `points` and `points_primary` are point sets that limit the faces (`mask`, `mask_primary`).
  - The others are as in felupe-contact, e.g. `penalty_scale`, not `multiplier` of `contact.add`, so the script and the documentation of felupe-contact read alike.
  - `items` is not a field: felupe-contact estimates the penalty from the solid bodies of the sections.
- **The friction** (#463) is `friction`, `elastic_slip`, `penalty_tangential` and `symmetric`, also with the names and defaults of felupe-contact:
  - `elastic_slip` and `penalty_tangential` are not both given. Without friction, the form grays out the three fields of the slip, with their values.
  - The anchors of the points are state variables of the contact. `fem.CutbackPlugin` restores them by `checkpoint()` and `restore()` of the contact, so a substep that is retried with smaller increments starts from those of the last converged one.
  - The iterative methods `minres` and `cg` need a symmetric matrix. A job with one of them and a contact with friction without `symmetric` is an issue, also with the friction of a `contact.add`, whose stiffness is not symmetric either.
- **The script** imports `SolidBodyContact` only if it has a contact between bodies, so the other scripts are unchanged. The contact is made after the solid bodies: `SolidBodyContact(solid_rubber, solid_steel, mask=..., penalty_scale=100)`.
- **The steps:**
  - The contact is a constraint of the steps (`constraints`, default all), but not by default of a step that leaves out one of its sections. A step that names it and leaves out one of its sections is an issue.
  - In a script with meshes of scripts, a section may have no volume (#429), and felupe-contact fails on a degenerate cell. So the contact is then `None` (`if has_volume(...) else None`), and the steps take the contacts that the script made (`*present(...)`).
- **The checks:**
  - Before *Solve*: the cells of its sections are hexahedrons or quads, linear or quadratic (`checks.contact_problem()`, `contactNotes()` of the app). Since felupe-contact 0.3 (#664) also tetrahedrons and triangles, linear or quadratic; since 0.3.1 also of different cell types of the two surfaces (only the Nitsche contact, which the app does not use, needs the same cell type); since 0.4 also those of the MINI element (linear tetrahedrons and triangles on mixed fields, with the boundary regions of their bubble meshes of FElupe 12.6).
  - Rules of the commands: a point set of a control point, a section of the third medium (which fills the gap instead of a contact), and a step without its sections.
- **The method** (#670): `method` is `"penalty"` (default, `SolidBodyContact`) or `"nitsche"` (`SolidBodyContactNitsche`), named *Penalty (springs)* and *Stress-based (Nitsche)* in the app, after its physics: the contact pressure is the normal stress of the bodies at the surface, and the penalty only stabilizes it, so the bodies penetrate much less with the same `penalty_scale`.
  - One command with a choice, not a command of its own: the two share the sections, the point sets, the search and the friction, and a contact changes its method without losing them.
  - The options of one method only (`elastic_slip` and `symmetric` of the penalty, `max_gap` of the stress-based one) are grayed out in the form with *Only with …* (`only` of the registry), with their values, and the script leaves them out (`METHOD_OPTIONS` of `items.py`), so a change of the method is not an issue. The schema has no `if`/`then` for them, whose errors would not name the field.
  - The script imports the classes of the contacts that it has (`codegen.contact_import()`).
  - The stress-based contact takes the stresses of the solid bodies at the surface, also of mixed fields: since felupe-contact 0.6, it interpolates their pressure and volume ratio at the surface, so all formulations of the sections and the cells of the penalty contact work, also the MINI element.
  - Its stiffness is never symmetric, so a job with `minres` or `cg` and a stress-based contact is an issue (`solver_symmetry`).
- **The warnings of felupe-contact,** e.g. *no contact will be detected* of one body without `self_contact`, are events `warning` of the run. The app shows them with the job, and the tool `solve` of the MCP server returns them.

## Consequences

- **Accuracy:** the golden cases compare the contact with the rubber body held by boundaries, without a contact. The difference is the penetration of the penalty:
  - 4.7e-3 for a block on a steel plate in 3D, and 4.6e-3 for a pad in plane strain, with `penalty_scale=100`, and 2.2e-2 with the default 10;
  - 1.6e-2 for a cylinder on a disc, axisymmetric with mixed fields, with `penalty_scale=100`.
- **Stress-based contact** (#670): the golden cases `blocks_contact_bodies_nitsche`, `plate_contact_bodies_nitsche_plane_strain` and `cylinder_contact_bodies_nitsche_axisymmetric` (mixed fields) give the force of the penalty contact with `penalty_scale=100` within 5e-3 with the default 10, and penetrate less; so do the MINI element and mixed fields of triangles, and the three-field variation of the block (`tests/test_nitsche_contact.py`). Since felupe-contact 0.6.1, the faces of an axisymmetric section on the axis (r = 0), which are inside the solid of revolution, are no contact surface; before, they gave a division by zero of `FieldAxisymmetric`, and the forces of the axisymmetric cases differ by 1e-4.
- **Self-contact:** `slit_self_contact_plane_strain` closes the slit of one body with `self_contact`; without the contact, its arms pass through each other.
- **Friction:** `block_sliding_bodies` presses a rubber block onto a stiff base and slides it. In gross sliding, the tangential force is the friction coefficient (0.3) times the normal force within 1e-3. With a cutback, one increment of the whole slide gives the force of two increments, so the anchors are restored.
- **Single precision:** felupe-contact 0.1.0 assembled the contact in `float64`. FElupe then estimated the round-off of the `float32` forces of the solid bodies with the epsilon of `float64`, and the residual of a steel body (or of the stiff base of the friction) in contact with rubber stalled above it, also at the default tolerance (adtzlr/felupe-contact#16). Since felupe-contact 0.1.1 assembles the contact in the precision of the field, such a model converges in single precision. The estimate of the round-off of a steel body in contact with rubber is above 1e-2 (the golden cases: 1.3e-2 to 4.9e-2, the curves deviate by 7e-5 to 2.7e-3), which the app reports like for a steel body bonded to rubber.
- **Not supported:**
  - results of the contact but the contact status (#669) and the contact pressure (#719) of the points, e.g. the gap;
  - contact surfaces of tetrahedrons and triangles, and of face sets;
  - an infinite friction coefficient (`np.inf`, no sliding), since JSON has no infinity;
  - arguments that change from step to step.

## Alternatives

- **A variant of `contact.add`** (a `oneOf` of a rigid surface and of two sections): one command fewer. But v0.11 would report a missing `surface` instead of naming what it does not know, and the fields of the two would mix in one form.
- **Face sets as contact surfaces:** a face set is a boundary region of a section. felupe-contact takes field containers on boundary regions, but then it needs the items for its penalty and identifies the bodies by the cells of the boundary regions. The point sets of `mask` keep the solid bodies, so the penalty and the bodies come from the sections.
- **The names of `contact.add`** (`multiplier` for `penalty_scale`): consistent within felupe-studio, but the script would not read like felupe-contact, and the meaning differs (a factor of the stiffness at the points, or of an estimate per area).
