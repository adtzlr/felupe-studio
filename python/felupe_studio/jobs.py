"""The parts of the script of the steps and the jobs (ADR 0018).

The steps with their items and ramps, the jobs (or characteristic curves) of the
steps and their evaluation with the settings of the Newton-Raphson method and of the
linear solver.
"""

from typing import NamedTuple

from .directions import components
from .formatting import (
    LINE_LENGTH,
    Call,
    Dict,
    List,
    assign,
    call,
    explode,
    quote,
    vector,
    wrap,
)
from .formulations import formulation_of
from .loadcases import moving
from .materials import time_dependent

# the default tolerance of the Newton-Raphson method: the norm of the residual forces
# relative to a reference force (the reaction forces, or the forces between the items
# like a pressure on a solid body if they are larger, FElupe 12.1), looser than
# FElupe's default (the square root of the machine epsilon) like commercial codes (#176)
TOL = 0.01

# the direct linear solvers of a job by their type: SuperLU of FElupe, spsolve of
# SciPy (#203), PARDISO of Intel oneMKL (#308) and faer of felupe-faer (#617)
DIRECT = {
    "superlu": "fem.solve.SuperLUSolver()",
    "spsolve": "spsolve",
    "pardiso": "pypardiso.spsolve",
    "faer": "felupe_faer.FaerSolver()",
}

# faer in single precision (#617): the factorization in float32, refined in float64
# against the matrix of the model, so the increment has the accuracy of double
# precision (mixed precision of felupe-faer instead of single_precision())
FAER_SINGLE = 'felupe_faer.FaerSolver(dtype="float32")'

# the default linear solver of a job without a solver (#623): faer of felupe-faer, a
# dependency of felupe-studio
DEFAULT_SOLVER = DIRECT["faer"]

# the parameters of fem.CutbackPlugin of the settings of a cutback (#133)
CUTBACK = {"factor": float, "max_cutbacks": int, "growth": float}

# the default maximum number of Newton iterations of a substep (#653): fewer than
# the 16 of FElupe, since a substep that does not converge within them is retried
# by the cutback, which is on by default, with a smaller increment
MAXITER = 8


def evaluate_options(job):
    """Return the keyword arguments of ``Job.evaluate()`` of a ``job.add`` command,
    besides ``x0``: the settings of the Newton-Raphson method, the tolerance
    (:data:`TOL` by default) and the maximum number of iterations (:data:`MAXITER`
    by default, #653).

    Examples
    --------
    >>> evaluate_options({"name": "job_1", "steps": ["step_1"]})
    {'tol': 0.01, 'maxiter': 8}
    >>> evaluate_options({"name": "job_1", "steps": ["step_1"], "tol": 0.05})
    {'tol': 0.05, 'maxiter': 8}
    >>> evaluate_options({"name": "job_1", "steps": ["step_1"], "maxiter": 30})
    {'tol': 0.01, 'maxiter': 30}
    """
    return {
        "tol": float(job.get("tol", TOL)),
        "maxiter": int(job.get("maxiter", MAXITER)),
    }


def solver_rtol(job):
    """Return the relative tolerance of the iterative linear solver of a ``job.add``
    command (#203): its ``rtol`` if given, else two orders of magnitude finer than
    the tolerance of the job, since an inexact linear solve makes the Newton
    iteration converge linearly with a rate of about ``rtol``.

    Examples
    --------
    >>> solver_rtol({"solver": {"type": "iterative", "method": "minres"}})
    0.0001
    >>> solver_rtol({"tol": 1.49e-8, "solver": {"type": "iterative"}})
    1.49e-10
    >>> solver_rtol({"solver": {"type": "iterative", "rtol": 1e-6}})
    1e-06
    """
    solver = job.get("solver", {})
    if "rtol" in solver:
        return float(solver["rtol"])
    return float(f"{float(job.get('tol', TOL)) / 100:.6g}")


def solver_source(job):
    """Return the source of the linear solver of a ``job.add`` command for
    ``Job.evaluate(solver=...)`` (#203), of a job without a solver the default
    (#623): faer of felupe-faer.

    Examples
    --------
    >>> solver_source({"solver": {"type": "superlu"}})
    'fem.solve.SuperLUSolver()'
    >>> solver_source({"solver": {"type": "spsolve"}})
    'spsolve'
    >>> solver_source({"solver": {"type": "iterative", "method": "cg", "maxiter": 500}})
    'iterative_solver("cg", rtol=0.0001, maxiter=500)'
    >>> solver_source({"solver": {"type": "superlu", "precision": "single"}})
    'single_precision(fem.solve.SuperLUSolver())'
    >>> solver_source({"solver": {"type": "pardiso"}})
    'pypardiso.spsolve'
    >>> solver_source({"solver": {"type": "faer", "precision": "single"}})
    'felupe_faer.FaerSolver(dtype="float32")'
    >>> solver_source({})
    'felupe_faer.FaerSolver()'
    """
    solver = job.get("solver")
    if solver is None:
        return DEFAULT_SOLVER
    if solver["type"] in DIRECT:
        source = DIRECT[solver["type"]]
        # the linear equation system in single precision (ADR 0016)
        if solver.get("precision") == "single" and solver["type"] == "faer":
            return FAER_SINGLE
        if solver.get("precision") == "single":
            return f"single_precision({source})"
        return source
    args = [quote(solver.get("method", "minres")), f"rtol={solver_rtol(job)!r}"]
    if "maxiter" in solver:
        args.append(f"maxiter={int(solver['maxiter'])}")
    return f"iterative_solver({', '.join(args)})"


def uses_pardiso(jobs):
    """Whether a job solves with PARDISO, which the script imports (#308)."""
    return any(job.get("solver", {}).get("type") == "pardiso" for job in jobs)


def uses_faer(jobs):
    """Whether a job solves with faer, which the script imports (#617), also a job
    without a linear solver, which solves with faer by default (#623)."""
    return any(job.get("solver", {"type": "faer"})["type"] == "faer" for job in jobs)


def uses_solver_helpers(jobs):
    """Whether a linear solver of the jobs needs the helpers of the solvers; faer
    solves in single precision by itself (#617)."""
    return any(
        job.get("solver", {}).get("type") in ("spsolve", "iterative")
        or (
            job.get("solver", {}).get("precision") == "single"
            and job.get("solver", {}).get("type") != "faer"
        )
        for job in jobs
    )


def cutback_options(job):
    """Return the keyword arguments of ``fem.CutbackPlugin`` of a ``job.add`` command
    with a cutback, the parameters that are given (``None`` without a cutback). A job
    has the cutback by default (#653), ``"cutback": false`` switches it off.

    Examples
    --------
    >>> cutback_options({"cutback": {"factor": 0.25}})
    {'factor': 0.25}
    >>> cutback_options({"cutback": {}})
    {}
    >>> cutback_options({})
    {}
    >>> cutback_options({"cutback": False}) is None
    True
    """
    cutback = job.get("cutback", {})
    if cutback is False:
        return None
    return {key: kind(cutback[key]) for key, kind in CUTBACK.items() if key in cutback}


class Rows:
    """The increments of a ramp of a table (#684) in the script: one less than the
    rows of the table, ``len(table_pull) - 1``; plus one, the number of its rows.

    Examples
    --------
    >>> repr(Rows("table_pull")), repr(Rows("table_pull") + 1)
    ('len(table_pull) - 1', 'len(table_pull)')
    """

    def __init__(self, table, offset=-1):
        self.table = table
        self.offset = offset

    def __repr__(self):
        rows = f"len({self.table})"
        if self.offset == 0:
            return rows
        return f"{rows} {'+' if self.offset > 0 else '-'} {abs(self.offset)}"

    def __add__(self, other):
        return Rows(self.table, self.offset + other)


def has_tables(context):
    """Whether a step reads a table (#684), with the helper ``read_table``."""
    return any(table_columns(step) for step in context.get("step.add"))


def table_name(step):
    """The variable of the table of the ramp of a step (#684)."""
    return f"table_{step['name']}"


def table_columns(step):
    """The columns of the table of the ramp of a step that it uses (#684), once each
    and in the order of their first use: of its items, then its time column.

    Examples
    --------
    >>> table_columns({"ramp": {"table": {"file": "a.csv", "time_column": 1},
    ...     "items": [{"target": "move", "column": 3},
    ...               {"target": "twist", "column": [4, 3]}]}})
    [3, 4, 1]
    """
    ramp = step.get("ramp", {})
    table = ramp.get("table")
    if table is None:
        return []
    columns = []
    for item in ramp["items"]:
        column = item.get("column", [])
        columns += column if isinstance(column, list) else [column]
    if "time_column" in table:
        columns.append(table["time_column"])
    return list(dict.fromkeys(columns))


# the format of a table, the keyword arguments of read_table() (#684)
TABLE_FORMAT = ("delimiter", "decimal", "skip_rows")


def table_read(step):
    """The line of the script that reads the table of the ramp of a step (#684): the
    columns that it uses, with its format, which is detected unless it is given.

    Examples
    --------
    >>> table_read({"name": "cycles", "ramp": {
    ...     "table": {"file": "history.csv", "decimal": "comma"},
    ...     "items": [{"target": "move", "column": 2}]}})
    'table_cycles = read_table("history.csv", columns=[2], decimal="comma")'
    """
    table = step["ramp"]["table"]
    args = [quote(table["file"]), List(table_columns(step), prefix="columns=")]
    args += [
        f"{key}={quote(table[key]) if isinstance(table[key], str) else table[key]}"
        for key in TABLE_FORMAT
        if key in table
    ]
    return call(table_name(step), "read_table", args)


def table_value(context, step, item):
    """The values of a ramped item of a column of the table of a step (#684), times
    its factor: a column of the array of the table, or of an item with several
    components a column per component; of a Cartesian or cylindrical constraint
    (#421, #422) one per direction, 0 of the free ones."""
    table = table_name(step)
    columns = table_columns(step)
    column = item["column"]
    if not isinstance(column, list) and item["target"] not in context.moved:
        values = f"{table}[:, {columns.index(column)}]"
    else:
        command = context.moved.get(item["target"])
        indices = column if isinstance(column, list) else [column]
        if command is not None:
            indices = components(command, column, context.dim)
        indices = [columns.index(c) if c else None for c in indices]
        if None in indices:
            zeros = f"np.zeros(len({table}))"
            parts = [zeros if i is None else f"{table}[:, {i}]" for i in indices]
            values = str(Call("np.column_stack", [List(parts)]))
        else:
            values = f"{table}[:, {List(indices)}]"
    factor = item.get("factor", 1)
    return values if factor == 1 else f"{factor!r} * {values}"


def ramp_value(item, num):
    """Return the values of a ramped item over the substeps of a step as an
    expression: ``fem.math.linsteps([start, end], num)``, or of a boundary with one
    value per constrained component ``np.linspace(start, end, num + 1)``, one row per
    substep (#225).

    Examples
    --------
    >>> str(ramp_value({"target": "move", "end": 0.5}, 5))
    'fem.math.linsteps([0, 0.5], num=5)'
    >>> str(ramp_value({"target": "move", "start": -0.5, "end": 0.5}, 2))
    'fem.math.linsteps([-0.5, 0.5], num=2)'
    >>> str(ramp_value({"target": "move", "end": [0.2, -0.1]}, 5))
    'np.linspace([0, 0], [0.2, -0.1], 6)'
    >>> str(ramp_value({"target": "move", "start": [0.1, 0], "end": 0.3}, 2))
    'np.linspace([0.1, 0], [0.3, 0.3], 3)'
    """
    start, end = item.get("start", 0), item["end"]
    if not isinstance(start, list) and not isinstance(end, list):
        return Call("fem.math.linsteps", [f"[{start!r}, {end!r}]", f"num={num!r}"])
    # a number of a list ramp applies to all components
    count = len(end) if isinstance(end, list) else len(start)
    start, end = ([v] * count if not isinstance(v, list) else v for v in (start, end))
    return Call(
        "np.linspace", [List(map(repr, start)), List(map(repr, end)), repr(num + 1)]
    )


def ramped(context, name, values):
    """The entries of the ramp of a step of an item: a boundary, the moving
    boundaries of a load case, a Cartesian or cylindrical constraint (its
    displacements, #421, #422), a point load (its force, scaled by the values), a
    pressure (scaled by the values), a surface load (its traction, scaled by the
    values, #702) or a body force (its acceleration, scaled by the values, #700)."""
    if name in context.moved:
        return [f"{name}: {values}"]
    if name in context.loads:
        load = context.loads[name]
        force = vector(context.components(load["force"], load["points"]))
        return [f"{name}: np.outer({values}, {force})"]
    if name in context.pressures:
        return [f"{name}: {context.pressures[name]['pressure']!r} * {values}"]
    if name in context.surfaceloads:
        traction = context.surfaceloads[name]["traction"][: context.dim]
        return [f"{name}: np.outer({values}, {vector(traction)})"]
    if name in context.bodyforces:
        acceleration = context.bodyforces[name]["acceleration"][: context.dim]
        return [f"{name}: np.outer({values}, {vector(acceleration)})"]
    if name not in context.loadcases:
        return [f"boundaries[{quote(name)}]: {values}"]
    return [
        f"boundaries[{quote(name + '/' + key)}]: {'' if sign > 0 else '-'}{values}"
        for key, sign in moving(context.loadcases[name])
    ]


def directions(context, item):
    """The ramped item of a step with the values of all directions of a Cartesian
    or cylindrical constraint (#421, #422), whose ramp is a table of its
    displacements: the values of the constrained directions and 0 of the free
    ones."""
    command = context.moved.get(item["target"])
    if command is None:
        return item
    return {
        **item,
        "start": components(command, item.get("start", 0), context.dim),
        "end": components(command, item["end"], context.dim),
    }


def increments(step):
    """The increments of the ramp of a step: its ``num``, or of a table one less than
    its rows (#684)."""
    ramp = step["ramp"]
    return Rows(table_name(step)) if "table" in ramp else ramp["num"]


def ramp_arrays(context, step):
    """The lines of the ramp of a step and the array of every ramped item: one array
    if the values of all items are the same, else an array per item, in the order of
    the items. The values of an item of a column of a table (#684) are a column of
    the array of the table."""
    r, ramp = step["ramp"], f"ramp_{step['name']}"
    values = {
        item["target"]: (
            table_value(context, step, item)
            if "column" in item
            else ramp_value(directions(context, item), increments(step))
        )
        for item in r["items"]
    }
    if len({str(v) for v in values.values()}) == 1:
        lines = [assign(ramp, values[r["items"][0]["target"]])]
        return lines, {target: ramp for target in values}
    lines = [f"{ramp} = ["]
    for item in r["items"]:
        value = values[item["target"]]
        line = f"    {value},  # {item['target']}"
        if len(line) > LINE_LENGTH and isinstance(value, Call):
            line = f"    {value.exploded(1)},  # {item['target']}"
        lines.append(line)
    lines.append("]")
    arrays = {item["target"]: f"{ramp}[{i}]" for i, item in enumerate(r["items"])}
    return lines, arrays


def step_sections(context, step):
    """The names of the sections of a step, all of them by default."""
    return step.get("sections", [s["name"] for s in context.sections])


def items(context, solids, others):
    """The items of a step or of the forces of a load: the solid bodies, of a script
    with meshes of scripts those with a volume (#429), and the other items."""
    if not context.volumes or not solids:
        return List([*solids, *others], prefix="items=")
    if not others:
        return Call("items=with_volume", solids)
    return List([Call("*with_volume", solids), *others], prefix="items=")


def bodycontact_sections(command):
    """The sections of the surfaces of a contact between bodies (#462)."""
    return {command["section"], command.get("primary", command["section"])}


def step_items(context, step):
    """The items of a step: the solid bodies of its sections, its constraints and
    its loads, all of them by default. A contact between bodies is not a default
    constraint of a step that leaves out one of its sections (#462); in a script with
    meshes of scripts, the contacts between bodies are those that the script made,
    without those of a section without volume (#429)."""
    sections = step_sections(context, step)
    constraints = [
        c["name"]
        for c in context.get(
            "mpc.add",
            "cartesian.add",
            "cylindrical.add",
            "contact.add",
            "bodycontact.add",
        )
        if c["command"] != "bodycontact.add" or bodycontact_sections(c) <= set(sections)
    ]
    # the body forces of the sections of the step (#700)
    bodyforces = [
        f["name"] for f in context.bodyforces.values() if f["section"] in sections
    ]
    others = step.get("constraints", constraints) + step.get(
        "loads",
        [*context.loads, *context.pressures, *context.surfaceloads, *bodyforces],
    )
    if context.volumes:
        contacts = {c["name"] for c in context.bodycontacts}
        made = [name for name in others if name in contacts]
        if made:
            first = others.index(made[0])
            others = [name for name in others if name not in contacts]
            others.insert(first, Call("*present", made))
    return items(context, ["solid_" + n for n in sections], others)


def switches(steps):
    """Whether a step has not all boundaries, so that steps switch boundaries on and
    off (#393)."""
    return any("boundaries" in step for step in steps)


def held_sections(context, step):
    """The sections that a step leaves out whose dual fields it holds (#428): those of
    a formulation whose fields may be mixed fields, e.g. u-p-J (``mixed_field``
    decides by the type of the cells when the script runs)."""
    if "sections" not in step:
        return []
    return [
        sec["name"]
        for sec in context.sections
        if sec["name"] not in step["sections"] and formulation_of(sec).dual
    ]


def empty_sections(context, step):
    """The sections of a step whose dual fields it holds if they have no volume when
    the script runs (#429): those of a formulation whose fields may be mixed fields,
    e.g. u-p-J, of a script with meshes of scripts."""
    if not context.volumes:
        return []
    dual = {sec["name"]: formulation_of(sec).dual for sec in context.sections}
    return [n for n in step_sections(context, step) if dual[n]]


def holds(context):
    """Whether a step leaves out a section whose dual fields it holds (#428), or holds
    them of a section without volume (#429)."""
    return any(
        held_sections(context, step) or empty_sections(context, step)
        for step in context.get("step.add")
    )


def step_boundaries(step, held=(), empty=()):
    """The boundaries of a step: all of them by default, or those of its boundaries,
    load cases and symmetry planes (#393), and those that hold the dual fields of the
    held sections (#428) and of its sections without volume (#429).

    Examples
    --------
    >>> step_boundaries({"name": "pull"})
    'boundaries=boundaries'
    >>> str(step_boundaries({"name": "release", "boundaries": ["fixed", "tension"]}))
    'boundaries=pick(boundaries, ["fixed", "tension"])'
    >>> str(step_boundaries({"name": "pull", "sections": ["hexahedrons"]}, ["tets"]))
    'boundaries={**boundaries, **hold_dual_fields(field, field_tets)}'
    >>> print(step_boundaries({"name": "pull"}, empty=["tets"]).exploded(0))
    boundaries={
        **boundaries,
        **hold_dual_fields(field, *fields_without_volume(solid_tets)),
    }
    """
    prefix = "**" if held or empty else "boundaries="
    if "boundaries" in step:
        names = List(map(quote, step["boundaries"]))
        chosen = Call(f"{prefix}pick", ["boundaries", names])
    else:
        chosen = f"{prefix}boundaries"
    if not held and not empty:
        return chosen
    fields = [f"field_{name}" for name in held]
    if empty:
        solids = [f"solid_{name}" for name in empty]
        fields.append(Call("*fields_without_volume", solids))
    hold = Call("**hold_dual_fields", ["field", *fields])
    return Dict([chosen, hold], prefix="boundaries=")


def has_time(context):
    """Whether the steps have a time (#683): a step has a duration, a material of the
    registry is time-dependent, or a material is of a file (ADR 0025), whose time
    dependence is only known when the script runs. The time column of a table is a
    duration (#684)."""
    durations = any(
        "duration" in s.get("ramp", {})
        or "time_column" in s.get("ramp", {}).get("table", {})
        for s in context.get("step.add")
    )
    materials = any(time_dependent(m) for m in context.get("material.add"))
    return durations or materials or bool(context.get("material.script"))


# the comment of the time step item (#683)
TIME_STEP = (
    "# the time of the steps (#683): the time step item gives the solid bodies the"
    "\n# time increments of the substeps, for their time-dependent materials"
)


def time_step(context):
    """The part of the time step item of the steps (#683), before the steps: one of
    the script, with all solid bodies. A solid body takes the time increment only if
    its material is time-dependent, also a material of a file (ADR 0025). The item is
    an object of the model, so it is a part of the state that a job starts from
    (#572)."""
    if not has_time(context) or not context.sections:
        return []
    items = List(context.solids, prefix="items=")
    return [f"\n{TIME_STEP}", call("time_step", "fem.TimeStep", [items])]


def step_times(step):
    """The times of the substeps of a step (#683), in the ramp of the time step item:
    over its duration, else zero.

    Examples
    --------
    >>> str(step_times({"name": "relax", "ramp": {"num": 20, "duration": 100.0}}))
    'StepTimes(time_step, duration=100.0, num=20)'
    >>> str(step_times({"name": "pull", "ramp": {"num": 5, "items": []}}))
    'StepTimes(time_step, num=5)'
    >>> str(step_times({"name": "hold"}))
    'StepTimes(time_step)'

    With a table (#684), over the rows of the table, or the times of its time column:

    >>> table = {"file": "history.csv"}
    >>> str(step_times({"name": "cycles", "ramp": {"table": table, "items": []}}))
    'StepTimes(time_step, num=len(table_cycles) - 1)'
    >>> str(step_times({"name": "cycles", "ramp": {
    ...     "table": {**table, "time_column": 1},
    ...     "items": [{"target": "move", "column": 2}]}}))
    'StepTimes(time_step, times=table_cycles[:, 1])'
    """
    ramp = step.get("ramp")
    if ramp is None:
        return Call("StepTimes", ["time_step"])
    time_column = ramp.get("table", {}).get("time_column")
    if time_column is not None:
        index = table_columns(step).index(time_column)
        return Call("StepTimes", ["time_step", f"times={table_name(step)}[:, {index}]"])
    duration = [f"duration={ramp['duration']!r}"] if "duration" in ramp else []
    return Call("StepTimes", ["time_step", *duration, f"num={increments(step)!r}"])


def step_add(context, step):
    """A step, after its ramp; of a model with a time, the time step item is a ramped
    item of every step (#683)."""
    lines, args, entries = [], [step_items(context, step)], []
    # the table of the ramp, read once (#684)
    tables = [table_read(step)] if table_columns(step) else []
    if step.get("ramp", {}).get("items"):
        lines, arrays = ramp_arrays(context, step)
        entries = [e for t, v in arrays.items() for e in ramped(context, t, v)]
    lines = tables + lines
    if has_time(context) and context.sections:
        entries.append(f"time_step: {step_times(step)}")
    if entries:
        args.append(Dict(entries, prefix="ramp="))
    held = held_sections(context, step)
    args.append(step_boundaries(step, held, empty_sections(context, step)))
    return [*lines, f"{step['name']} = fem.Step(\n{explode(args)})"]


def boundary_switch(context):
    """The plugin of the jobs that sets the values of the boundaries that a step
    switches on (#393): the steps whose values are those at the start of the job."""
    steps = [
        s["name"] for s in context.get("step.add") if s.get("switched_on") == "job"
    ]
    args = [List(steps, prefix="job_start=")] if steps else []
    return [
        "\n# the boundaries that a step switches on take the displacements of their "
        "points at\n# the start of the step, or of the job",
        call("boundary_switch", "BoundarySwitch", args),
    ]


def curve(context, name):
    """The boundary of a characteristic curve (of a load case: its first move), or a
    point load or a Cartesian or cylindrical constraint (#421, #422): the
    displacement of its first point over its total force."""
    if name in context.loads or name in context.moved:
        return name
    if name in context.loadcases:
        name = f"{name}/{moving(context.loadcases[name])[0][0]}"
    return f"boundaries[{quote(name)}]"


def cylindrical_curves(context):
    """Whether a job records the curve of a cylindrical constraint (#422), with the
    helper ``CylindricalCurve``."""
    return any(is_cylindrical(context, job) for job in context.get("job.add"))


def is_cylindrical(context, job):
    """Whether the curve of a job is of a cylindrical constraint (#422)."""
    command = context.moved.get(job.get("curve"))
    return command is not None and command["command"] == "cylindrical.add"


def job_add(context, job):
    """A job, or a characteristic curve of a boundary, a point load or a constraint
    in local coordinates; of a cylindrical constraint in its directions (#422)."""
    args = [List(job["steps"], prefix="steps=")]
    if "curve" in job:
        args.append(f"boundary={curve(context, job['curve'])}")
        if job["curve"] in context.loads or job["curve"] in context.moved:
            # the force of a load: the sum of the internal forces at its points; of
            # a constraint in local coordinates (#421, #422) the reaction force,
            # those of the other items at its points
            constraints = [
                c["name"] for c in context.constraints if c["name"] != job["curve"]
            ]
            args.append(items(context, context.solids, constraints))
    # the values of the boundaries switched on (#393) before a cutback, which
    # subdivides the substeps with them
    plugins = ["boundary_switch"] if switches(context.get("step.add")) else []
    cutback = cutback_options(job)
    if cutback is not None:
        options = ", ".join(f"{k}={v!r}" for k, v in cutback.items())
        plugins.append(f"fem.CutbackPlugin({options})")
    if plugins:
        args.append(List(plugins, prefix="plugins="))
    func = "fem.CharacteristicCurve" if "curve" in job else "fem.Job"
    if is_cylindrical(context, job):
        func = "CylindricalCurve"
    return [call(job["name"], func, args)]


def evaluation(job):
    """The evaluation of a job with the settings of the Newton-Raphson method and of
    the linear solver."""
    args = ["x0=field"]
    args += [f"{k}={v!r}" for k, v in evaluate_options(job).items()]
    solver = solver_source(job)
    if solver is not None:
        args.append(f"solver={solver}")
    return wrap(f"{job['name']}.evaluate", args)


STEPS = {"step.add": step_add}
JOBS = {"job.add": job_add}


# the comment of the steps of a script with meshes of scripts (#429)
VOLUMES = (
    "# with_volume() leaves out the solid bodies of sections without volume (V = 0),"
    "\n# e.g. of an empty part of a mesh script as one degenerate cell: off in every "
    "step"
)


def steps(context):
    """The part of the steps, with the plugin of the boundaries that they switch on
    (#393)."""
    comment = "# steps"
    if context.volumes and context.sections:
        comment += "\n" + VOLUMES
    lines = context.emit(STEPS, comment)
    if switches(context.get("step.add")):
        lines += boundary_switch(context)
    return lines


# the key of the state of the undeformed model among the states of the jobs (#572),
# not a name of a job
UNDEFORMED = "undeformed model"


class Start(NamedTuple):
    """The start of a job in the evaluation of the jobs (#572): its ``job``, the
    ``state`` to restore before it (None if it continues from the state before it:
    the first job from the undeformed model, another one from the end of the job
    before it) and whether to ``keep`` the state at its end for a later job."""

    job: dict
    state: str | None
    keep: bool


def starts(jobs):
    """Return the starts of the jobs, in the order of their evaluation (#572), and
    whether the state of the undeformed model is kept before the first job. A job
    starts from the end of its ``start``, or from the undeformed model.

    Examples
    --------
    >>> plan, undeformed = starts([
    ...     {"name": "assembly"},
    ...     {"name": "compression", "start": "assembly"},
    ...     {"name": "shear", "start": "assembly"},
    ...     {"name": "single"},
    ... ])
    >>> [(s.job["name"], s.state, s.keep) for s in plan]
    ... # doctest: +NORMALIZE_WHITESPACE
    [('assembly', None, True), ('compression', None, False),
     ('shear', 'assembly', False), ('single', 'undeformed model', False)]
    >>> undeformed
    True
    """
    states, before = [], UNDEFORMED
    for job in jobs:
        wanted = job.get("start", UNDEFORMED)
        states.append(None if wanted == before else wanted)
        before = job["name"]
    kept = set(states) - {None}
    plan = [
        Start(job, state, job["name"] in kept)
        for job, state in zip(jobs, states, strict=True)
    ]
    return plan, UNDEFORMED in kept


def with_starts(jobs, chosen):
    """Return the jobs that run for the chosen ones (#574): each with the jobs that it
    starts from (its chain of ``start``), once each and in the order of their
    creation. A name that is not a job raises a ValueError.

    Examples
    --------
    >>> jobs = [
    ...     {"name": "assembly"},
    ...     {"name": "compression", "start": "assembly"},
    ...     {"name": "shear", "start": "assembly"},
    ...     {"name": "creep", "start": "shear"},
    ... ]
    >>> [job["name"] for job in with_starts(jobs, ["creep"])]
    ['assembly', 'shear', 'creep']
    >>> [job["name"] for job in with_starts(jobs, ["compression", "assembly"])]
    ['assembly', 'compression']
    """
    named = {job["name"]: job for job in jobs}
    needed = set()
    for name in chosen:
        if name not in named:
            known = ", ".join(named) or "none"
            raise ValueError(f"No job '{name}'. Jobs: {known}.")
        while name is not None and name not in needed:
            needed.add(name)
            name = named[name].get("start")
    return [job for job in jobs if job["name"] in needed]


def restarts(jobs):
    """Whether a job does not continue from the state before it (#572): it starts
    from the end of a job other than the one before it, or it is not the first job and
    starts from the undeformed model."""
    return any(start.state is not None for start in starts(jobs)[0])


def origin(job):
    """The origin of a job in a comment (#572), e.g. ``from the end of assembly``."""
    if "start" in job:
        return f"from the end of {job['start']}"
    return "from the undeformed model"


# the comment of the states of the jobs (#572)
STATES = (
    "# the states that jobs start from (#572): copies of the objects of the model,"
    "\n# of the undeformed model or at the end of a job"
)


def jobs(context):
    """The part of the jobs, and of their evaluation: a job continues from the state
    before it, or the state that it starts from is restored, a copy of the undeformed
    model or of the end of a job (#572)."""
    lines = context.emit(JOBS, "# jobs")
    if not (lines and context.evaluate):
        return lines
    plan, undeformed = starts(context.get("job.add"))
    lines.append("")
    if restarts(context.get("job.add")):
        lines.append(STATES)
        state = f'{{"{UNDEFORMED}": state_of(globals())}}' if undeformed else "{}"
        lines.append(f"states = {state}")
    for index, start in enumerate(plan):
        name = start.job["name"]
        if index > 0:
            lines.append(f"# {name} {origin(start.job)}")
        if start.state is not None:
            # the jobs evaluated before keep their curves
            evaluated = [f'"{s.job["name"]}"' for s in plan[:index]]
            state = f'states["{start.state}"]'
            lines.append(
                wrap(
                    "globals().update",
                    [f"restored({state}, exclude={List(evaluated)})"],
                )
            )
        lines.append(evaluation(start.job))
        if start.keep:
            lines.append(f'states["{name}"] = state_of(globals())')
    return lines
