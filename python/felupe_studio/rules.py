"""The rules of the validation of a command list beyond its JSON schema (#310).

A rule is a function ``(model, command) -> problems`` of a command and the
:class:`Model` of the command list: the type of its analysis, its rotation points
and the objects of the commands before. Every command is checked by
the rules of all commands (its type of analysis, its references, and its name) and
by the rules of its command type (:data:`RULES`), in this order. The rules mirror
``app/src/core/rules.ts`` with the same names (in camel case), and both are tested with
``tests/data/validation_cases.json``, so the messages are identical.
"""

from functools import cached_property

from . import meshtools
from .analysis import analysis_of, analysis_problems, rotation_points
from .cartesian import norm, orthogonal, vectors
from .commands import (
    AXES,
    KIND_NAMES,
    KINDS,
    MOVED,
    RAMPED,
    REFERENCE_NAMES,
    REFERENCES,
    SINGLE,
    VERTICES,
    parameter_problems,
    reserved,
    value_at,
)
from .cylindrical import axis
from .directions import DIRECTIONS, NAMES, directions
from .formulations import first, formulation_of, formulations, sibling
from .loadcases import problems as loadcase_problems
from .materials import MULLINS, is_function, is_script, models, strain_based
from .materials import problems as material_problems


def count(number, word):
    """A number with its noun, in the plural if needed, e.g. `1 value`.

    Examples
    --------
    >>> count(1, "value"), count(3, "component")
    ('1 value', '3 components')
    """
    return f"{number} {word}" if number == 1 else f"{number} {word}s"


def isclose(a, b, atol):
    """Like ``np.isclose`` of the generated script (relative tolerance 1e-5)."""
    return abs(a - b) <= atol + 1e-5 * abs(b)


def selects_point(select, point):
    """Return whether a point set by a coordinate, on a cylinder or by nodes selects
    the coordinates of a point, like the script: also a control point or the
    reference point of a rigid surface, e.g. on the plane of a bonded face (#222).
    Point sets at a bound, on the surface or by ids select no such point.

    Examples
    --------
    >>> selects_point({"axis": "z", "value": 0}, [5, 5, 0])
    True
    >>> selects_point({"axis": "z", "bound": "min"}, [5, 5, 0])
    False
    """
    atol = select.get("atol", 1e-8)
    if "value" in select:
        return isclose(point[AXES.index(select["axis"])], select["value"], atol)
    if "radius" in select:
        center = select.get("center", [0, 0, 0])
        i, j = (k for k in range(3) if k != AXES.index(select["axis"]))
        distance = ((point[i] - center[i]) ** 2 + (point[j] - center[j]) ** 2) ** 0.5
        return isclose(distance, select["radius"], atol)
    if "points" in select:
        return any(
            all(isclose(a, b, atol) for a, b in zip(point, node, strict=True))
            for node in select["points"]
        )
    return False


class Model:
    """A command list and the values that the rules use: the type of its analysis
    (#175) with its axes, the rotation points, and the objects of
    the commands before the checked one (``defined``)."""

    def __init__(self, commands, analysis="3d"):
        self.commands = commands
        self.analysis = analysis
        self.axes = AXES if analysis == "3d" else AXES[:2]
        self.rotations = rotation_points(commands)
        # name -> (index, command) of the commands before, the first of a name
        self.defined = {}
        # the reserved keywords, names and prefixes of names
        self.reserved = reserved()

    @classmethod
    def of(cls, commands):
        """The model of a command list, with the analysis of its settings."""
        return cls(commands, analysis_of(commands))

    @cached_property
    def dimensions(self):
        """The dimensions of the meshes of the model, by their names (ADR 0019)."""
        return meshtools.dimensions(self.commands)

    @cached_property
    def tag_names(self):
        """The names of the cell tags of the meshes with cell tags, also of those
        made by tools (#438)."""
        return meshtools.tag_names(self.commands)

    @cached_property
    def selects(self):
        """The selections of the point sets, by their names."""
        return {
            c["name"]: c["select"]
            for c in self.commands
            if c["command"] == "pointset.add"
        }

    def before(self, name):
        """The command of an object defined before, or None."""
        entry = self.defined.get(name)
        return None if entry is None else entry[1]

    def kind_of(self, name):
        """The kind of an object defined before, or None."""
        command = self.before(name)
        return None if command is None else KINDS[command["command"]]


def analysis(model, cmd):
    """The cells of a mesh and, in a 2D model, the z components of a command (see
    :mod:`.analysis`)."""
    return analysis_problems(cmd, model.analysis, model.rotations)


def references(model, cmd):
    """The references of a command point to objects of the right kind, created
    before."""
    problems = []
    for field, (kinds, is_list) in REFERENCES.get(cmd["command"], {}).items():
        value = value_at(cmd, field)
        if value is None:
            continue
        kinds = (kinds,) if isinstance(kinds, str) else kinds
        text = REFERENCE_NAMES.get((cmd["command"], field)) or " or ".join(
            KIND_NAMES.get(k, k) for k in kinds
        )
        # a name once, also one that a list repeats, e.g. a step of a job (#331)
        for ref in dict.fromkeys(value) if is_list else [value]:
            other = model.kind_of(ref)
            if other is None:
                problems.append(
                    f"{cmd['command']} '{cmd['name']}' references unknown {text} "
                    f"'{ref}' in '{field}'."
                )
            elif other not in kinds:
                problems.append(
                    f"'{ref}' in '{field}' of '{cmd['name']}' is a "
                    f"{KIND_NAMES.get(other, other)}, not a {text}."
                )
    return problems


def single(model, cmd):
    """A command of which a model has at most one."""
    if cmd["command"] in SINGLE and any(
        c["command"] == cmd["command"] for _, c in model.defined.values()
    ):
        return [f"only one {cmd['command']} is allowed."]
    return []


def reserved_name(model, cmd):
    """A name that the generated script uses."""
    keywords, names, prefixes = model.reserved
    name = cmd["name"]
    if name in keywords or name in names or name.startswith(prefixes):
        return [f"name '{name}' is reserved for the generated script."]
    return []


def duplicate_name(model, cmd):
    """A name of an object before."""
    if cmd["name"] in model.defined:
        return [
            f"name '{cmd['name']}' is already used by "
            f"commands/{model.defined[cmd['name']][0]}."
        ]
    return []


# the commands of the materials: of the registry, and of files (ADR 0025)
MATERIALS = ("material.add", "material.script")

# the names of the commands of the kind constraint in the messages
CONSTRAINTS = {
    "mpc.add": "multi-point constraint",
    **NAMES,
    "contact.add": "contact",
    "bodycontact.add": "contact between bodies",
}

# what a step ramps, and what a curve is of, in the messages (#421, #422)
RAMPS = (
    "a boundary, a load case, a Cartesian or cylindrical constraint, a point load, "
    "a pressure, a surface load or a body force"
)
CURVES = (
    "a boundary, a load case, a Cartesian or cylindrical constraint or a point load"
)


def moved(model, name):
    """Whether an object is a boundary, a load, a pressure, a surface load (#702) or a
    body force (#700), or a constraint that a step ramps and that is the curve of a
    job (#421, #422)."""
    command = model.before(name)
    if command is None:
        return False
    return KINDS[command["command"]] in RAMPED or command["command"] in MOVED


def ramp_targets(model, cmd):
    """The ramped items of a step are boundaries, load cases, Cartesian or
    cylindrical constraints, loads or pressures."""
    problems = []
    for item in cmd.get("ramp", {}).get("items", []):
        target = model.before(item["target"])
        if target is not None and target["command"] in CONSTRAINTS:
            if not moved(model, item["target"]):
                problems.append(
                    f"step '{cmd['name']}' ramps the "
                    f"{CONSTRAINTS[target['command']]} '{item['target']}': a step "
                    f"ramps {RAMPS}."
                )
        elif not moved(model, item["target"]):
            problems.append(
                f"step '{cmd['name']}' ramps unknown boundary or load "
                f"'{item['target']}'."
            )
    return problems


def ramp_twice(model, cmd):
    """An item is ramped once by a step."""
    targets = [item["target"] for item in cmd.get("ramp", {}).get("items", [])]
    twice = sorted({t for t in targets if targets.count(t) > 1})
    return [f"step '{cmd['name']}' ramps '{ref}' twice." for ref in twice]


# the commands that ramp one value per constrained component or direction, with
# their names in the messages (#225, #421, #422)
PER_COMPONENT = {
    "boundary.add": ("boundary", "component"),
    **{command: (name, "direction") for command, name in NAMES.items()},
}


def ramp_empty(model, cmd):
    """A ramp ramps items, or it has a duration: a step that holds its boundaries
    over a time (#683), also of the time column of a table (#684)."""
    ramp = cmd.get("ramp")
    if ramp is None or ramp["items"] or "duration" in ramp:
        return []
    if "time_column" in ramp.get("table", {}):
        return []
    return [f"step '{cmd['name']}' ramps no items: add one, or give it a duration."]


def ramp_table(model, cmd):
    """An item of a column of a table is ramped by a step with a table, and a table
    is used by an item or by its time column (#684)."""
    ramp = cmd.get("ramp", {})
    columns = [item["target"] for item in ramp.get("items", []) if "column" in item]
    table = ramp.get("table")
    if table is None:
        return [
            f"step '{cmd['name']}' ramps '{target}' with a column of a table, but it "
            "has no table."
            for target in columns
        ]
    # a ramp without items: ramp_empty()
    if not columns and "time_column" not in table and ramp["items"]:
        return [
            f"step '{cmd['name']}' uses no column of its table '{table['file']}': "
            "ramp an item with a column, or give the time column."
        ]
    return []


def ramp_values(model, cmd):
    """The ramp of a boundary with one value per constrained component (#225), or of
    a Cartesian or cylindrical constraint with one value per constrained direction
    (#421, #422), also with one column of a table per component (#684)."""
    problems = []
    for item in cmd.get("ramp", {}).get("items", []):
        # the values of the start and the end, or the columns of a table (#684)
        noun = "column" if "column" in item else "value"
        given = (item.get("column"),) if "column" in item else (item.get("start", 0),)
        given += () if "column" in item else (item["end"],)
        values = [v for v in given if isinstance(v, list)]
        target = model.before(item["target"])
        if not values or target is None:
            continue
        if target["command"] not in PER_COMPONENT:
            problems.append(
                f"step '{cmd['name']}' ramps '{item['target']}' with "
                f"{count(len(values[0]), noun)}: only a boundary, a Cartesian "
                f"constraint or a cylindrical constraint ramps one {noun} per "
                "constrained component."
            )
            continue
        kind, word = PER_COMPONENT[target["command"]]
        constrained = len(target["constrained"])
        for number in sorted({len(v) for v in values if len(v) != constrained}):
            problems.append(
                f"step '{cmd['name']}' ramps '{item['target']}' with "
                f"{count(number, noun)}, but the {kind} constrains "
                f"{count(constrained, word)}."
            )
    return problems


# the field of a step that chooses the objects of a kind (#393)
CHOSEN = {"boundary": "boundaries", "constraint": "constraints"}


def ramp_off(model, cmd):
    """A step ramps no boundary, load case or constraint in local coordinates that is
    off in it (#393, #421, #422)."""
    problems = []
    for item in cmd.get("ramp", {}).get("items", []):
        field = CHOSEN.get(model.kind_of(item["target"]))
        if field in cmd and item["target"] not in cmd[field]:
            problems.append(
                f"step '{cmd['name']}' ramps '{item['target']}', which is off in it."
            )
    return problems


def curve_kind(model, cmd):
    """The curve of a job is a boundary, a load case, a point load or a Cartesian or
    cylindrical constraint, not another constraint (#421, #422)."""
    target = model.before(cmd.get("curve", ""))
    if target is None or target["command"] not in CONSTRAINTS:
        return []
    if moved(model, cmd["curve"]):
        return []
    return [
        f"job '{cmd['name']}' records the curve of the "
        f"{CONSTRAINTS[target['command']]} '{cmd['curve']}': a curve is of "
        f"{CURVES}."
    ]


def boundary_values(model, cmd):
    """A boundary with a value per constrained component (#225)."""
    value, constrained = cmd.get("value"), len(cmd["constrained"])
    if not isinstance(value, list) or len(value) == constrained:
        return []
    return [
        f"boundary '{cmd['name']}' has {count(len(value), 'value')}, but it "
        f"constrains {count(constrained, 'component')}."
    ]


def cartesian_vectors(model, cmd):
    """The base vectors of a Cartesian constraint have a length and are orthogonal
    (#421); e2 of a 2D model is e1 turned by 90° (a rule of the analysis)."""
    e1, e2 = vectors(cmd)
    names = [n for n, v in (("e1", e1), ("e2", e2)) if norm(v) == 0]
    if names:
        return [
            f"Cartesian constraint '{cmd['name']}' has {n} of zero length."
            for n in names
        ]
    if len(model.axes) == 3 and not orthogonal(e1, e2):
        return [
            f"Cartesian constraint '{cmd['name']}' has e1 and e2 that are not "
            "orthogonal."
        ]
    return []


def direction_values(model, cmd):
    """A Cartesian or cylindrical constraint with a value per constrained direction
    (#421, #422)."""
    value, constrained = cmd.get("value"), len(cmd["constrained"])
    if not isinstance(value, list) or len(value) == constrained:
        return []
    return [
        f"{NAMES[cmd['command']]} '{cmd['name']}' has {count(len(value), 'value')}, "
        f"but it constrains {count(constrained, 'direction')}."
    ]


def cylindrical_axis(model, cmd):
    """The axis of a cylindrical constraint has a length (#422)."""
    if norm(axis(cmd)) != 0:
        return []
    return [f"cylindrical constraint '{cmd['name']}' has an axis of zero length."]


def cellset_tag(model, cmd):
    """A cell set from tags needs a mesh with cell tags: of a file or a script
    imported with a tag, or made by a tool of such meshes, which keeps their tags
    (#438). A primitive of the tools has none."""
    mesh = model.before(cmd["mesh"])
    if mesh is None or mesh["name"] in model.tag_names:
        return []
    start = f"cell set '{cmd['name']}' uses tag values, but mesh '{mesh['name']}'"
    if mesh["command"] in meshtools.SOURCES:
        return [f"{start} was imported without a tag."]
    if mesh["command"] != "mesh.generate" or mesh.get("tool") not in meshtools.tools():
        return []
    untagged = [
        name for name in meshtools.tag_inputs(mesh) if name not in model.tag_names
    ]
    if not untagged:
        return [f"{start} is made by a tool, without cell tags."]
    names = ", ".join(f"'{name}'" for name in untagged)
    meshes = "a mesh" if len(untagged) == 1 else "meshes"
    return [f"{start} is made by a tool of {meshes} without cell tags: {names}."]


def cellset_model_mesh(model, cmd):
    """A cell set needs a mesh of the model: its points and its cells have the
    dimension of the model; a lower mesh is a construction mesh (ADR 0019), also of a
    file or a script with 2D cells in a 3D model (#438)."""
    mesh = model.before(cmd["mesh"])
    if mesh is None:
        return []
    dimension = model.dimensions.get(mesh["name"])
    dim = len(model.axes)
    if dimension is None or meshtools.model_mesh(dimension, dim):
        return []
    return [
        f"cell set '{cmd['name']}' takes mesh '{mesh['name']}' of "
        f"{dimension['cell_type']} cells ({dimension['cells']}D), but a cell set of "
        f"a {dim}D model needs {dim}D cells with {dim}D points."
    ]


def mesh_tool(model, cmd):
    """The values of a mesh tool (ADR 0019)."""
    return [f"mesh '{cmd['name']}': {p}" for p in meshtools.problems(cmd)]


def mesh_inputs(model, cmd):
    """The inputs of an operation of the mesh tools are meshes of the model before,
    made by tools, of files or of scripts (#438), whose dimensions fit the operation
    (ADR 0019). A rule of the cell type of a mesh of a file or a script that is not
    given is checked by the app with its read."""
    problems = meshtools.input_problems(cmd, model.dimensions)
    return [f"mesh '{cmd['name']}': {p}" for p in problems]


def material_of(model, section):
    """The material of a section, if it is defined before: of the registry, or of a
    file (ADR 0025)."""
    material = model.before(section["material"])
    if material is None or material["command"] not in MATERIALS:
        return None
    return material


def section_material(model, cmd):
    """The material fits the formulation of the section (ADR 0024): by ``material`` of
    the formulation registry, its volumetric part. The message names a formulation
    that fits."""
    material = material_of(model, cmd)
    formulation = formulations().get(cmd["formulation"])
    if material is None or formulation is None or formulation.fits(material):
        return []
    return [f"section '{cmd['name']}' uses {misfit(formulation, material)}"]


def without_volumetric(name):
    """Whether a formulation takes a material without a volumetric part, e.g. the
    isochoric part only of a third medium beside its mixed field θ."""
    return name is not None and formulations()[name].material == "none"


def volumetric_ones(other):
    """The formulations of a material with a volumetric part instead of a third
    medium of the isochoric part only: ``u``, and the mixed field θ of its menu.

    Examples
    --------
    >>> volumetric_ones("u-theta")
    "'u' or 'u-theta'"
    """
    names = [first("volumetric"), *([other] if other else [])]
    return " or ".join(f"'{n}'" for n in names)


def misfit(formulation, material):
    """Why a formulation does not take a material, and the formulations that do: of a
    material with a volumetric part of its own (``u``, the three-field variation of
    #420), the isochoric part of a strain energy (``u-p-J``, #417, #191) or without
    a volumetric part (``u-isochoric``, #241). A formulation of the same menu that
    takes the material is named too, e.g. the three-field variation of a
    nearly incompressible one (#420)."""
    if is_script(material):
        return script_misfit(formulation, material)
    name, what = formulation.name, f"{material['model']} '{material['name']}'"
    other = sibling(formulation, material)
    if formulation.material == "volumetric" and without_volumetric(other):
        # a third medium with the mixed field θ, beside the isochoric part only
        return (
            f"the {name} formulation with {what} without a bulk modulus: it takes the "
            f"volumetric part of the material. Add 'bulk' to the material, or use "
            f"'{other}' for a material without a volumetric part."
        )
    if formulation.material == "volumetric" and other is not None:
        # a nearly incompressible formulation, e.g. the three-field variation
        return (
            f"the {name} formulation with {what} without a bulk modulus: it takes the "
            f"volumetric part of the material. Add 'bulk' to the material, or use "
            f"'{other}' with the bulk modulus of the section."
        )
    if formulation.material == "volumetric":
        return (
            f"the displacement formulation with {what} without a bulk modulus. Add "
            f"'bulk' to the material, use '{first('isochoric')}', or "
            f"'{first('none')}' for a material without a volumetric part, e.g. air "
            "as a third medium."
        )
    if formulation.material == "none":
        return (
            f"the formulation {name} with {what}, which has a volumetric part. Use "
            f"{volumetric_ones(other)}."
        )
    displacement = f"the displacement formulation '{first('volumetric')}'"
    if other is not None:
        displacement += f" or '{other}'"
    if strain_based(material):
        return (
            f"the {name} formulation with the strain-based {what}. Use {displacement}."
        )
    if models()[material["model"]].optional_bulk:
        return (
            f"the {name} formulation with {what}, which has a volumetric part (its "
            f"bulk modulus). Remove 'bulk' from the material, or use {displacement}."
        )
    return (
        f"the {name} formulation with {what}, which is compressible. Use "
        f"{displacement}, or a nearly incompressible model without a bulk modulus."
    )


def script_misfit(formulation, material):
    """Why a formulation does not take a material of a file (ADR 0025), by whether
    it has a volumetric part of its own (``volumetric`` of a constitutive model, the
    bulk modulus of a strain energy function, #424, always of a strain-based
    function, #425), and the formulations that take it, like :func:`misfit`."""
    name = formulation.name
    what = f"the material '{material['name']}' of '{material['file']}'"
    other = sibling(formulation, material)
    function = is_function(material)
    if formulation.material == "volumetric" and without_volumetric(other):
        # a third medium with the mixed field θ, beside the isochoric part only
        remedy = (
            "add 'bulk' to the material"
            if function
            else "set 'volumetric' to true if its umat has one"
        )
        return (
            f"the {name} formulation with {what} without a volumetric part. Use "
            f"'{other}' for a material without a volumetric part, or {remedy}."
        )
    if formulation.material == "volumetric":
        # the displacement formulation, or the three-field variation (#420)
        start = (
            "the displacement formulation"
            if other is None
            else f"the {name} formulation"
        )
        remedy = (
            "add 'bulk' to the material"
            if function
            else "set 'volumetric' to true if its umat has one"
        )
        return (
            f"{start} with {what} without a volumetric part. Use "
            f"'{other or first('isochoric')}' with the bulk modulus of the section, "
            f"or {remedy}."
        )
    # a strain-based function has a volumetric part, like a strain-based model (#425)
    strain = strain_based(material)
    if strain:
        remedy = ""
    elif function:
        remedy = ", or remove 'bulk' from the material"
    else:
        remedy = ", or set 'volumetric' to false if its umat has none"
    if formulation.material == "none":
        return (
            f"the formulation {name} with {what}, which has a volumetric part. Use "
            f"{volumetric_ones(other)}{remedy}."
        )
    displacement = f"the displacement formulation '{first('volumetric')}'"
    if other is not None:
        displacement += f" or '{other}'"
    if strain:
        what = what.replace("the material", "the strain-based material", 1)
        return f"the {name} formulation with {what}. Use {displacement}."
    return (
        f"the {name} formulation with {what}, which has a volumetric part. Use "
        f"{displacement}{remedy}."
    )


# the arguments that the material of a function of a file gives it or takes itself,
# and the message, by its kind: fem.Hyperelastic of a strain energy function (#424)
# and fem.MaterialStrain of a strain-based function (#425); and the arguments of the
# Mullins effect (#346)
GIVEN = {
    "hyperelastic": (
        ("C", "statevars", "fun", "nstatevars", "parallel"),
        "fem.Hyperelastic gives C and statevars, and takes fun, nstatevars and "
        "parallel itself.",
    ),
    "strain": (
        ("dε", "εn", "σn", "ζn", "tangent", "material", "dim", "statevars")
        + ("framework", "symmetry", "strain_exponent"),
        "fem.MaterialStrain gives dε, εn, σn, ζn and tangent, and takes material, "
        "dim, statevars, framework, symmetry and strain_exponent itself.",
    ),
}
SOFTENING = (*MULLINS, "material")


def function_arguments(model, cmd):
    """The arguments of a function of a file (#424, #425): not those that its
    material (``fem.Hyperelastic`` or ``fem.MaterialStrain``) gives or takes itself,
    nor a keyword of Python, nor those of ``fem.ogden_roxburgh`` with the Mullins
    effect, which has a state variable of its own, so the function has none."""
    if not is_function(cmd):
        return []
    what = f"material '{cmd['name']}'"
    keywords, _, _ = reserved()
    given, message = GIVEN[cmd["kind"]]
    problems = []
    for key in cmd.get("arguments", {}):
        if key in given:
            problems.append(
                f"{what}: '{key}' is not an argument of the function to give: {message}"
            )
        elif key in keywords:
            problems.append(f"{what}: the argument '{key}' is a keyword of Python.")
        elif "mullins" in cmd and key in SOFTENING:
            problems.append(
                f"{what}: the argument '{key}' is one of the Mullins effect "
                "(fem.ogden_roxburgh) too. Rename it in the function, or remove the "
                "Mullins effect."
            )
    if "mullins" in cmd and "nstatevars" in cmd:
        problems.append(
            f"{what}: a function with state variables has no Mullins effect, which "
            "has a state variable of its own. Remove 'nstatevars' or the Mullins "
            "effect."
        )
    return problems


def loadcase(model, cmd):
    """The axes of a load case."""
    return loadcase_problems(cmd)


def vertex_coordinates(model, cmd):
    """Control points (and reference points of rigid surfaces, #219) at the same
    coordinates are merged by the script."""
    for _, other in model.defined.values():
        if other["command"] in VERTICES and other["coordinates"] == cmd["coordinates"]:
            return [
                f"{VERTICES[cmd['command']]} '{cmd['name']}' is at the coordinates of "
                f"{VERTICES[other['command']]} '{other['name']}': the script merges "
                "them."
            ]
    return []


def contact_points(model, cmd):
    """The points of a contact are points of the sections (#220)."""
    other = model.before(cmd["points"])
    if other is None or other["command"] != "point.add":
        return []
    return [
        f"contact '{cmd['name']}' takes the control point '{other['name']}': a "
        "contact needs points of the sections."
    ]


def bodycontact_names(cmd):
    """The sections of a contact between bodies, its section first (#462)."""
    return list(dict.fromkeys([cmd["section"], cmd.get("primary", cmd["section"])]))


def bodycontact_points(model, cmd):
    """The point sets of a contact between bodies limit the faces of its sections, so
    they are points of the sections (#462)."""
    problems = []
    for key in ("points", "points_primary"):
        other = model.before(cmd.get(key, ""))
        if other is not None and other["command"] == "point.add":
            problems.append(
                f"contact '{cmd['name']}' takes the control point '{other['name']}': "
                "a contact between bodies needs points of its sections."
            )
    return problems


def bodycontact_sections(model, cmd):
    """A section of the third medium is no surface of a contact between bodies
    (#462): the third medium fills the gap between bodies instead of a contact."""
    problems = []
    for name in bodycontact_names(cmd):
        other = model.before(name)
        if other is None or other["command"] != "section.add":
            continue
        if formulation_of(other).group == "Third medium":
            problems.append(
                f"contact '{cmd['name']}' takes the section '{name}' of the third "
                "medium, which fills the gap between bodies instead of a contact."
            )
    return problems


def bodycontact_slip(model, cmd):
    """The tangential penalty of the friction of a contact between bodies replaces
    its elastic slip, so they are not both given (#463)."""
    if stress_based(cmd):
        # the stress-based contact has no elastic slip (#670)
        return []
    if "elastic_slip" in cmd and "penalty_tangential" in cmd:
        return [
            f"contact '{cmd['name']}' has an elastic slip and a tangential penalty: "
            "the tangential penalty replaces the elastic slip, so give one of them."
        ]
    return []


def contacts_of(model, step):
    """The contacts of a step: of its constraints, by default all contacts, without
    the contacts between bodies of a section that it leaves out (#462)."""
    contacts = {
        c["name"]: c
        for c in model.commands
        if c["command"] in ("contact.add", "bodycontact.add")
    }
    if "constraints" in step:
        return [contacts[name] for name in step["constraints"] if name in contacts]
    sections = step.get("sections")
    return [
        c
        for c in contacts.values()
        if sections is None
        or c["command"] == "contact.add"
        or set(bodycontact_names(c)) <= set(sections)
    ]


def stress_based(contact):
    """Whether a contact between bodies is stress-based: by Nitsche's method (#670)."""
    return contact["command"] == "bodycontact.add" and (
        contact.get("method") == "nitsche"
    )


def unsymmetric(contact):
    """Whether the stiffness of a contact is not symmetric: of its friction, unless
    the symmetric part of the friction of a contact between bodies (#463), and of a
    stress-based contact always, also without friction (#670)."""
    if stress_based(contact):
        return True
    friction = contact.get("friction", 0)
    frictional = isinstance(friction, (int, float)) and friction > 0
    return frictional and not contact.get("symmetric", False)


# the iterative methods of symmetric matrices (#203)
SYMMETRIC_METHODS = ("minres", "cg")


def solver_symmetry(model, cmd):
    """The iterative methods minres and cg need a symmetric matrix, which the
    friction of a contact does not have (#463), nor a material like MORPH (#688)."""
    method = cmd.get("solver", {}).get("method")
    if method not in SYMMETRIC_METHODS:
        return []
    contacts = {}
    for name in cmd["steps"]:
        step = model.before(name)
        if step is not None and step["command"] == "step.add":
            contacts.update((c["name"], c) for c in contacts_of(model, step))
    problems = []
    for name, contact in contacts.items():
        if not unsymmetric(contact):
            continue
        remedy = "gmres, bicgstab or a direct solver"
        if stress_based(contact):
            # the stiffness of the stresses of a stress-based contact (#670)
            problems.append(
                f"job '{cmd['name']}' solves with {method}, which needs a symmetric "
                f"matrix, but the stiffness of the stress-based contact '{name}' is "
                f"not symmetric: take {remedy}, or the penalty method."
            )
            continue
        if contact["command"] == "bodycontact.add":
            remedy = f"the symmetric part of its friction, or {remedy}"
        problems.append(
            f"job '{cmd['name']}' solves with {method}, which needs a symmetric "
            f"matrix, but the stiffness of the friction of the contact '{name}' is "
            f"not symmetric: take {remedy}."
        )
    for material in unsymmetric_materials(model, cmd["steps"]):
        label = models()[material["model"]].label
        problems.append(
            f"job '{cmd['name']}' solves with {method}, which needs a symmetric "
            f"matrix, but the stiffness of the material '{material['name']}' "
            f"({label}) is not symmetric: take gmres, bicgstab or a direct solver."
        )
    return problems


def unsymmetric_materials(model, steps):
    """The materials of the sections of steps whose tangent is not symmetric (#688),
    e.g. of MORPH, in the order of the sections."""
    sections = [c for c in model.commands if c["command"] == "section.add"]
    names = set()
    for name in steps:
        step = model.before(name)
        if step is not None and step["command"] == "step.add":
            names.update(step.get("sections", [s["name"] for s in sections]))
    result = {}
    for section in sections:
        material = model.before(section.get("material"))
        if (
            section["name"] in names
            and material is not None
            and material["command"] == "material.add"
            and models()[material["model"]].unsymmetric
        ):
            result[material["name"]] = material
    return list(result.values())


def step_contacts(model, cmd):
    """A step that leaves out a section has no contact between bodies of it (#462):
    the contact acts on both of its sections."""
    if "sections" not in cmd:
        return []
    problems = []
    for name in cmd.get("constraints", []):
        other = model.before(name)
        if other is None or other["command"] != "bodycontact.add":
            continue
        off = [s for s in bodycontact_names(other) if s not in cmd["sections"]]
        if off:
            problems.append(
                f"step '{cmd['name']}' has the contact '{name}' between bodies, but "
                f"not its section '{off[0]}'."
            )
    return problems


def rigid_shape(model, cmd):
    """The normal of a plane and the axis of a cylinder of a rigid surface."""
    problems = []
    for key, label in (("normal", "a normal"), ("axis", "an axis")):
        vector = cmd["shape"].get(key)
        if vector is not None and not any(vector):
            problems.append(
                f"rigid surface '{cmd['name']}' has {label} of zero length."
            )
    return problems


def rotation_components(model, cmd):
    """A rotation point needs all components of the center point (x and y of a 2D
    model, #175)."""
    if "rotation" not in cmd or set(cmd["constrained"]) == set(model.axes):
        return []
    components = "x and y" if len(model.axes) == 2 else "x, y and z"
    return [
        f"constraint '{cmd['name']}' with a rotation point connects all components "
        f"{components}."
    ]


def material(model, cmd):
    """The parameters of a material."""
    return [f"material '{cmd['name']}': {p}" for p in material_problems(cmd)]


def parameter(model, cmd):
    """The value and the range of a parameter of the model (#180)."""
    return [f"parameter '{cmd['name']}': {p}" for p in parameter_problems(cmd)]


def held_rotations(model, rigid):
    """The rotations of a rigid surface that its contacts hold: without friction, not
    the rotation about the normal of a plane or about the axis of a cylinder."""
    contacts = [
        c
        for c in model.commands
        if c["command"] == "contact.add" and c["surface"] == rigid["name"]
    ]
    if any(c.get("friction", 0) for c in contacts):
        return set(AXES)
    direction = rigid["shape"].get("normal") or rigid["shape"].get("axis")
    return {
        axis
        for k, axis in enumerate(AXES)
        if contacts and any(x for j, x in enumerate(direction) if j != k)
    }


def fixed_components(model, vertex):
    """The components of a control point with a boundary (also of a point set that
    selects it, e.g. of a plane through it, #222), a constraint (as the center point,
    or all of them as the rotation point) or the contacts of a rigid surface (as its
    rotation point)."""
    fixed = set()
    for other in model.commands:
        if other["command"] == "boundary.add":
            select = model.selects.get(other["pointset"])
            if other["pointset"] == vertex["name"] or (
                select is not None and selects_point(select, vertex["coordinates"])
            ):
                fixed.update(other["constrained"])
        elif other["command"] == "mpc.add":
            if other["center"] == vertex["name"]:
                fixed.update(other["constrained"])
            if other.get("rotation") == vertex["name"]:
                fixed.update(AXES)
        elif other["command"] == "rigid.add":
            if other.get("rotation") == vertex["name"]:
                fixed.update(held_rotations(model, other))
        elif other["command"] in DIRECTIONS and other["points"] == vertex["name"]:
            # a constraint in local coordinates (#421, #422) of all directions of
            # the model: all components
            if set(directions(other, len(model.axes))) <= set(other["constrained"]):
                fixed.update(AXES)
    return fixed


def vertex_stiffness(model, cmd):
    """A control point has no stiffness of its own: its components need a boundary
    or a constraint; the reference point of a rigid surface needs boundaries (#219).
    Checked after all commands."""
    fixed = fixed_components(model, cmd)
    rotation = cmd["name"] in model.rotations
    # the rotation point of a 2D model has the rotation about z only
    axes = AXES[2:] if rotation and len(model.axes) == 2 else model.axes
    missing = [a for a in axes if a not in fixed]
    if not missing:
        return []
    components = missing[0]
    if len(missing) > 1:
        components = ", ".join(missing[:-1]) + " and " + missing[-1]
    if cmd["command"] == "rigid.add":
        return [
            f"rigid surface '{cmd['name']}' has no stiffness in {components}: its "
            "reference point needs a boundary of these components."
        ]
    if rotation:
        return [
            f"rotation point '{cmd['name']}' has no stiffness about {components}: it "
            "needs a boundary of these components, or a contact with friction."
        ]
    return [
        f"control point '{cmd['name']}' has no stiffness in {components}: it needs a "
        "boundary or a multi-point constraint of these components."
    ]


# the rules of every command: before and after the rules of its type
FIRST = (analysis, references)
LAST = (single, reserved_name, duplicate_name)

# the rules of a command type, in this order
RULES = {
    "step.add": (
        ramp_targets,
        ramp_twice,
        ramp_empty,
        ramp_table,
        ramp_values,
        ramp_off,
        step_contacts,
    ),
    "job.add": (curve_kind, solver_symmetry),
    "boundary.add": (boundary_values,),
    "cartesian.add": (cartesian_vectors, direction_values),
    "cylindrical.add": (cylindrical_axis, direction_values),
    "mesh.generate": (mesh_tool, mesh_inputs),
    "cellset.from_tag": (cellset_tag, cellset_model_mesh),
    "cellset.from_file": (cellset_model_mesh,),
    "section.add": (section_material,),
    "loadcase.add": (loadcase,),
    "point.add": (vertex_coordinates,),
    "rigid.add": (vertex_coordinates, rigid_shape),
    "contact.add": (contact_points,),
    "bodycontact.add": (
        bodycontact_points,
        bodycontact_sections,
        bodycontact_slip,
    ),
    "mpc.add": (rotation_components,),
    "material.add": (material,),
    "material.script": (function_arguments,),
    "parameter.add": (parameter,),
}

# the rules of a command type that are checked after all commands
AFTER = {"point.add": (vertex_stiffness,), "rigid.add": (vertex_stiffness,)}


def problems(commands):
    """Return the problems of the commands of a command list (with the values of the
    expressions of its parameters), prefixed by ``commands/<index>: ``."""
    model = Model.of(commands)
    messages = []
    for i, cmd in enumerate(commands):
        rules = (*FIRST, *RULES.get(cmd["command"], ()), *LAST)
        messages.extend(f"commands/{i}: {p}" for r in rules for p in r(model, cmd))
        model.defined.setdefault(cmd["name"], (i, cmd))
    for i, cmd in enumerate(commands):
        rules = AFTER.get(cmd["command"], ())
        messages.extend(f"commands/{i}: {p}" for r in rules for p in r(model, cmd))
    return messages
