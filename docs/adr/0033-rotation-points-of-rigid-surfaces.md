# 0033 Rotation points of rigid surfaces

- Status: Accepted
- Date: 2026-12-29
- Amends: [ADR 0011](0011-rigid-surfaces-and-contacts.md), a rigid surface may rotate

## Context

Until FElupe 12.7, a rigid surface kept its orientation. FElupe 12.8 adds the argument `rotationpoint` to `fem.ContactRigidPlane` and `fem.ContactRigidCylinder`: the values of this point are the rotations of the surface about its center point. Use cases are a roller that rolls and a plate that tilts.

FElupe has the rotation point at the contact, but several contacts of FElupe Studio may share one rigid surface.

## Decision

- **The rotation point belongs to the rigid surface:** `rotation` of `rigid.add`, optional, a control point like that of `mpc.add`. All contacts of the surface take it, so the surface rotates as a whole.
- **A free rotation needs a stiffness,** which only the contacts give. The validation asks for a boundary of a rotation that no contact holds: without a contact, or without friction about the normal of a plane or the axis of a cylinder.
- **The results have the orientation of the surface** as a rotation vector beside the values of the rotation point. FElupe adds up the increments of a rotation, so the values are not the orientation if the axis of the rotation varies.

## Consequences

- A project without `rotation` gives the same script as before.
- The boundaries, the moments and the moment-rotation curve of a rotation point work as for a multi-point constraint.
- The validation cannot see whether a contact is closed. A free rotation fails to converge as long as the surface touches nothing, so a first step has to hold it.

## Alternatives

- **The rotation point at `contact.add`,** like in FElupe: two contacts of one surface could rotate it differently.
- **Three rotations at the rigid surface itself,** without a point: boundaries, loads and curves act on points, so each of them would need a second kind of target.
