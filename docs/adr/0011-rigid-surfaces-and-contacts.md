# 0011 Rigid surfaces and contacts

- Status: Accepted
- Date: 2026-11-13
- Amended by: [ADR 0033](0033-rotation-points-of-rigid-surfaces.md), a rigid surface may rotate

## Context

FElupe has contacts of points with rigid surfaces: `fem.ContactRigidPlane` and `fem.ContactRigidCylinder` connect points of a field to a center point of the same field. A penalty pushes a point that penetrates the surface back, with optional Coulomb friction. With `items`, the penalty is a multiplier of the mean stiffness of the solid bodies at the points. Use cases are a spring pressed between plates, a roller, and a tube around a bushing.

## Decision

- **A rigid surface is an object,** `rigid.add {name, coordinates, shape}`: a reference point with a plane through it or a cylinder whose axis goes through it. The reference point is a vertex like a control point ([ADR 0006](0006-control-points.md)) and a point set of one point. So boundaries move the surface, a point load acts on it, and the curve of a job may be its contact force.
- **A contact connects points to a surface,** `contact.add {name, points, surface, friction, multiplier, elastic_slip}`. Several contacts may share one surface, and one point set may touch several surfaces.
- **The penalties follow the stiffness** of the solid bodies of all sections, scaled by `multiplier`. They are evaluated once, with the initial stiffness.
- **Contacts are constraints of the steps,** like multi-point constraints.
- **2D models** ([ADR 0010](0010-2d-models.md)) have the same commands: a plane is a line, a cylinder a circle about z.

## Consequences

- A surface is drawn, moved, hidden and plotted as one thing. A contact only says which points touch it, with which friction.
- A point penetrates the surface a little, about 1e-3 in the golden cases. For rubber at a large compression it is more, since the initial stiffness is smaller than the tangent stiffness. In an axisymmetric model, the penalty does not follow the radius and needs a large multiplier (e.g. 1000).
- A plate that is bonded to a face and an end stop at the same time is one rigid surface with its reference point on the plane of the face.
- Not supported: other shapes than planes and cylinders, and a friction or multiplier that changes from step to step. A contact between deformable bodies is [ADR 0026](0026-contact-between-bodies.md).

## Alternatives

- **The shape at the contact:** one object less, but a surface touched by several point sets would be defined several times, and could not be drawn, moved or plotted as one thing.
- **The shape at `point.add`:** a control point is a point. A kind of its own keeps the forms and the browser clear.

## Amendments

- 2026-12-04: The penalties are evaluated once by FElupe 12.2 (adtzlr/felupe#1313). Before, they followed the tangent stiffness. The golden cases changed by less than 5e-4 of their largest force.
