# 0026 Contact between bodies

- Status: Accepted
- Date: 2026-11-26

## Context

[ADR 0011](0011-rigid-surfaces-and-contacts.md) connects points with rigid surfaces. A contact between two deformable bodies, or of a body with itself, is not possible, e.g. a rubber buffer on a plate that bends.

felupe-contact, an extension package of FElupe, has `SolidBodyContact`: a surface-to-surface contact of the outlines of solid bodies, with a regularized penalty and optional Coulomb friction, as an item of a `fem.Step`. It also has a stress-based contact after Nitsche.

## Decision

- **A command of its own,** `bodycontact.add {name, section, primary, points, points_primary, method, …}`. Without `primary`, the bodies of the section may touch each other.
- **The arguments have the names and defaults of felupe-contact,** e.g. `penalty_scale`, not `multiplier` of `contact.add`. So the script and the documentation of felupe-contact read alike.
- **The method is a choice of the contact:** the penalty (default), or the stress-based one, whose contact pressure is the normal stress of the bodies. Options that only the other method has stay in the command, but are not written into the script. So a change of the method loses nothing.
- **The contact is a constraint of the steps,** but not by default of a step that leaves out one of its sections.
- **Issues before *Solve*:** cells that felupe-contact does not take, and an iterative solver for symmetric matrices with an unsymmetric contact (friction, or the stress-based method).
- **The warnings of felupe-contact** are shown with the job.

## Consequences

- The penetration of the penalty is an error of the force: in the golden cases 0.5 to 1.6 % with `penalty_scale=100`, and 2.2 % with the default 10. The stress-based contact penetrates less: with the default 10, its force is that of the penalty with 100 within 0.5 %.
- With friction, a contact has a state. A cutback and a job that starts from another one ([ADR 0027](0027-start-from-a-job.md)) have to restore it.
- The app depends on the releases of felupe-contact, a separate package with its own versions.
- A steel body in contact with rubber in single precision has a large estimate of the round-off ([ADR 0016](0016-single-precision.md)).
- Not supported: face sets as contact surfaces, an infinite friction coefficient, arguments that change from step to step, and the gap as a result.

## Alternatives

- **A variant of `contact.add`:** one command less, but the fields of two kinds of contact would mix in one form.
- **Face sets as contact surfaces:** felupe-contact would need the solid bodies for its penalty again, which the sections give.
- **The names of `contact.add`:** consistent within felupe-studio, but the script would not read like felupe-contact, and the meaning differs.
- **A command of its own for the stress-based contact:** both methods share the sections, the point sets, the search and the friction.

## Amendments

- 2026-12-15: Tetrahedrons and triangles, with felupe-contact 0.3; since 2026-12-16 also the MINI element. Before, only hexahedrons and quads.
- 2026-12-16: The stress-based method, with felupe-contact 0.6 for mixed fields.
- 2026-12-27: The contact pressure is a result, beside the contact status.
