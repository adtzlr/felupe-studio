"""The parts of the script of the items besides the solid bodies (ADR 0018).

The multi-point constraints, the Cartesian and cylindrical constraints, the contacts
with rigid surfaces and between bodies, the point loads, the pressures and the
surface loads on face sets and the body forces on sections.
"""

from .cartesian import E2
from .directions import components, skip
from .formatting import LINE_LENGTH, Call, List, call, quote, vector


def single_point(name):
    """The point of a point set of one point, e.g. a center point."""
    return f"single_point({name}, {quote(name)})"


def constraint(context, mpc):
    """A multi-point constraint."""
    args = [
        "field",
        f"points=np.flatnonzero({mpc['points']})",
        f"centerpoint={single_point(mpc['center'])}",
    ]
    skip = tuple(a not in mpc["constrained"] for a in context.axes)
    if any(skip):
        args.append(f"skip={skip!r}")
    if "multiplier" in mpc:
        args.append(f"multiplier={mpc['multiplier']!r}")
    if "rotation" in mpc:
        args.append(f"rotationpoint={single_point(mpc['rotation'])}")
    return [call(mpc["name"], "fem.MultiPointConstraint", args)]


def base_vectors(context, command):
    """The rotation matrix of a Cartesian constraint as written: ``base_vectors()``
    of its e1 and e2, of a 2D model of e1 only (e2 is e1 turned by 90°)."""
    vectors = [command["e1"][: context.dim]]
    if context.dim == 3:
        vectors.append(command.get("e2", E2))
    return Call("rotation=base_vectors", [List(map(repr, v)) for v in vectors])


def local_args(context, command):
    """The arguments of a constraint in local coordinates (#421, #422) after its
    coordinate system: its displacement if not zero, the skipped directions and the
    multiplier if given."""
    args = []
    displacement = components(command, command.get("value", 0), context.dim)
    if any(float(v) != 0 for v in displacement):
        args.append(f"displacement={vector(displacement)}")
    skipped = skip(command, context.dim)
    if any(skipped):
        args.append(f"skip={skipped!r}")
    if "multiplier" in command:
        args.append(f"multiplier={command['multiplier']!r}")
    return args


def cartesian(context, command):
    """A Cartesian constraint (#421): the points of a point set in the directions of
    a rotated coordinate system, the skipped directions free."""
    args = [
        "field",
        f"points=np.flatnonzero({command['points']})",
        base_vectors(context, command),
        *local_args(context, command),
    ]
    return [call(command["name"], "fem.CartesianConstraint", args)]


def cylindrical(context, command):
    """A cylindrical constraint (#422): the points of a point set radially, around
    and along an axis, the skipped directions free. The center and the axis if
    written (the defaults of FElupe are the origin and z); in a 2D model, the axis is
    z."""
    args = ["field", f"points=np.flatnonzero({command['points']})"]
    if "center" in command:
        args.append(f"center={vector(command['center'][: context.dim])}")
    if "axis" in command and context.dim == 3:
        args.append(f"axis={vector(command['axis'])}")
    args += local_args(context, command)
    return [call(command["name"], "fem.CylindricalConstraint", args)]


def shape_args(context, shape):
    """The function and the arguments of the shape of a rigid surface: in a 2D model
    (#221), a plane is a line in the xy-plane and a cylinder a circle about z
    (without an axis)."""
    if "normal" in shape:
        normal = [float(x) for x in shape["normal"][: context.dim]]
        return "fem.ContactRigidPlane", [f"normal={normal!r}"]
    args = [f"radius={shape['radius']!r}"]
    if context.dim == 3:
        args.append(f"axis={[float(x) for x in shape['axis']]!r}")
    if shape.get("inside"):
        args.append("inside=True")
    return "fem.ContactRigidCylinder", args


def contact(context, command):
    """A contact of the points of a point set (of the sections) or of a face set with
    a rigid surface (#220)."""
    rigid = context.rigids[command["surface"]]
    if command["points"] in context.faceset_names:
        points = f"np.unique(region_{command['points']}.mesh.cells_faces)"
    else:
        points = f"np.intersect1d(np.flatnonzero({command['points']}), solid_points)"
    func, shape = shape_args(context, rigid["shape"])
    args = [
        "field",
        f"points={points}",
        f"centerpoint={single_point(rigid['name'])}",
        *shape,
    ]
    if "rotation" in rigid:
        args.append(f"rotationpoint={single_point(rigid['rotation'])}")
    for key in ("friction", "multiplier", "elastic_slip"):
        if key in command:
            args.append(f"{key}={command[key]!r}")
    args.append(f"items={List(context.solids)}")
    return [call(command["name"], func, args)]


# the arguments of felupe_contact.SolidBodyContact and SolidBodyContactNitsche after
# their surfaces (#462, #670), in the order of their signatures: the fields of
# bodycontact.add have their names, without those of the other method
BODYCONTACT_ARGUMENTS = (
    "penalty",
    "penalty_scale",
    "smoothing",
    "two_pass",
    "max_distance",
    # the stress-based contact (Nitsche's method, #670)
    "max_gap",
    "candidates",
    "tolerance",
    "facing",
    "self_contact",
    "geometric_stiffness",
    # the friction (#463)
    "friction",
    "elastic_slip",
    "penalty_tangential",
    "symmetric",
)


# the classes of felupe-contact of the methods of a contact between bodies (#670)
BODYCONTACT_CLASSES = {
    "penalty": "SolidBodyContact",
    "nitsche": "SolidBodyContactNitsche",
}


# the options of one method of a contact between bodies (#670): the script leaves
# them out of a contact of the other method, on which they have no effect, like the
# form, which grays them out
METHOD_OPTIONS = {
    "elastic_slip": "penalty",
    "symmetric": "penalty",
    "max_gap": "nitsche",
}


def bodycontact_class(command):
    """The class of felupe-contact of a contact between bodies: of the penalty method
    (the default) or of the stress-based one, Nitsche's method (#670)."""
    return BODYCONTACT_CLASSES[command.get("method", "penalty")]


def bodycontact_solids(command):
    """The names of the solid bodies of the surfaces of a contact between bodies: of
    its section, and of its primary section if it is another one (#462)."""
    solids = ["solid_" + command["section"]]
    if command.get("primary", command["section"]) != command["section"]:
        solids.append("solid_" + command["primary"])
    return solids


def conditional(target, expression, condition):
    """Return an assignment of an expression if a condition holds, else of None,
    wrapped like ruff format would wrap it."""
    line = f"{target} = {expression} if {condition} else None"
    if len(line) <= LINE_LENGTH:
        return line
    inner = f"    {expression}"
    if len(inner) > LINE_LENGTH and isinstance(expression, Call):
        inner = f"    {expression.exploded(1)}"
    return f"{target} = (\n{inner}\n    if {condition}\n    else None\n)"


def bodycontact(context, command):
    """A contact between the surfaces of solid bodies (felupe-contact, #462): of the
    solid bodies of its sections, on the faces on the outline of their meshes within
    its point sets, by the penalty method or by Nitsche's method (#670). In a script
    with meshes of scripts, None if a section has no volume (#429)."""
    solids = bodycontact_solids(command)
    cls = bodycontact_class(command)
    args = list(solids)
    for key, mask in (("points", "mask"), ("points_primary", "mask_primary")):
        if key in command:
            args.append(f"{mask}={command[key]}")
    method = command.get("method", "penalty")
    for key in BODYCONTACT_ARGUMENTS:
        if key in command and METHOD_OPTIONS.get(key, method) == method:
            args.append(f"{key}={command[key]!r}")
    if not context.volumes:
        return [call(command["name"], cls, args)]
    condition = " and ".join(f"has_volume({solid})" for solid in solids)
    return [conditional(command["name"], Call(cls, args), condition)]


def load(context, command):
    """A point load: the force at every point of a point set, scaled by the ramps."""
    force = vector(context.components(command["force"], command["points"]))
    args = ["field", f"points={command['points']}", f"values={force}"]
    return [call(command["name"], "fem.PointLoad", args)]


def pressure(context, p):
    """A pressure on a face set, scaled by the ramps."""
    args = [f"field_{p['faces']}", f"pressure={p['pressure']!r}"]
    return [call(p["name"], "fem.SolidBodyPressure", args)]


def surfaceload(context, command):
    """A surface load on a face set (#702): the traction per undeformed area, scaled
    by the ramps. ``fem.SolidBodyForce`` on the field of the boundary region of the
    face set is a dead load, its total force the traction times the area. A total
    force is scaled by one over the undeformed area of the face set (:data:`AREAS`),
    so that the ramps scale the force.

    Examples
    --------
    >>> from types import SimpleNamespace
    >>> context = SimpleNamespace(dim=3, analysis="3d")
    >>> pull = {"name": "pull", "faces": "end", "load": [1000, 0, 0]}
    >>> surfaceload(context, pull)
    ['pull = fem.SolidBodyForce(field_end, values=[1000, 0, 0])']
    >>> surfaceload(context, {**pull, "total": True})[0].split(", ")[-1]
    'scale=1 / region_end.dV.sum())'
    """
    faces = command["faces"]
    load = vector(command["load"][: context.dim])
    args = [f"field_{faces}", f"values={load}"]
    if command.get("total"):
        area = AREAS.get(context.analysis, AREAS["3d"]).format(faces=faces)
        args.append(f"scale=1 / {area}")
    return [call(command["name"], "fem.SolidBodyForce", args)]


AREAS = {
    "3d": "region_{faces}.dV.sum()",
    "axisymmetric": "(2 * np.pi * field_{faces}[0].radius * region_{faces}.dV).sum()",
}
"""The undeformed area of a face set: of the surface of revolution of an
axisymmetric model (#706)."""


def bodyforce(context, command):
    """A body force on a section (#700): the density times the acceleration per
    undeformed volume, its acceleration scaled by the ramps. Of mixed fields, FElupe
    takes the displacements only."""
    acceleration = vector(command["acceleration"][: context.dim])
    args = [
        f"field_{command['section']}",
        f"values={acceleration}",
        f"scale={command['density']!r}",
    ]
    return [call(command["name"], "fem.SolidBodyForce", args)]


CONSTRAINTS = {"mpc.add": constraint}
CARTESIANS = {"cartesian.add": cartesian}
CYLINDRICALS = {"cylindrical.add": cylindrical}
CONTACTS = {"contact.add": contact}
BODYCONTACTS = {"bodycontact.add": bodycontact}
LOADS = {"load.add": load}
PRESSURES = {"pressure.add": pressure}
SURFACELOADS = {"surfaceload.add": surfaceload}
BODYFORCES = {"bodyforce.add": bodyforce}


def constraints(context):
    """The part of the multi-point constraints."""
    comment = "# multi-point constraints"
    if any("rotation" in c for c in context.get("mpc.add")):
        comment += planar_rotation(context)
    return context.emit(CONSTRAINTS, comment)


def planar_rotation(context):
    """The comment on the rotation points of a 2D model."""
    if context.dim == 3:
        return ""
    return (
        "\n# a rotation point of a 2D model: its first component is the rotation "
        "about z"
    )


def cartesians(context):
    """The part of the Cartesian constraints (#421)."""
    return context.emit(
        CARTESIANS,
        "# Cartesian constraints: the points held or moved in the directions of a\n"
        "# coordinate system (the columns of the rotation), the skipped ones free",
    )


def cylindricals(context):
    """The part of the cylindrical constraints (#422)."""
    return context.emit(
        CYLINDRICALS,
        "# cylindrical constraints: the points held or moved radially, around (the\n"
        "# arc length on the undeformed radius) and along an axis, the skipped ones\n"
        "# free",
    )


def contacts(context):
    """The part of the contacts with rigid surfaces. The penalties are factors of the
    initial stiffness of the solid bodies, which FElupe 12.2 assembles with their own
    fields at the first evaluation of a contact and keeps for the whole analysis."""
    comment = (
        "# contacts with rigid surfaces (#220): the points of a point set (of the "
        "sections)\n# or of a face set"
    )
    if any("rotation" in r for r in context.rigids.values()):
        comment += planar_rotation(context)
    return context.emit(CONTACTS, comment)


def bodycontacts(context):
    """The part of the contacts between bodies (#462)."""
    comment = (
        "# contacts between bodies (felupe-contact, #462): of the faces on the outline "
        "of the\n# sections, the points of the secondary surface projected onto the "
        "primary one"
    )
    if context.volumes:
        comment += "; off\n# with a section without volume (#429)"
    return context.emit(BODYCONTACTS, comment)


def loads(context):
    """The part of the point loads."""
    return context.emit(
        LOADS, "# point loads: the force at every point, scaled by the ramps"
    )


def pressures(context):
    """The part of the pressures on face sets."""
    return context.emit(
        PRESSURES,
        "# pressures on face sets: positive onto the faces, scaled by the ramps",
    )


def surfaceloads(context):
    """The part of the surface loads on face sets (#702)."""
    return context.emit(
        SURFACELOADS,
        "# surface loads on face sets: the traction per undeformed area, or a total "
        "force\n# over the undeformed area of the faces, scaled by the ramps",
    )


def bodyforces(context):
    """The part of the body forces on sections (#700)."""
    return context.emit(
        BODYFORCES,
        "# body forces on sections: the density times the acceleration, e.g. gravity,"
        "\n# per undeformed volume, the acceleration scaled by the ramps",
    )
