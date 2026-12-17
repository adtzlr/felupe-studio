"""Run the jobs of a command list, e.g. in the Pyodide worker of the app.

:func:`run` generates the script of a command list (:func:`felupe_studio.codegen`),
executes it without evaluating its jobs and evaluates every job with a plugin that
reports the progress: the steps and substeps, the iterations of the Newton-Raphson
method and failed substeps. An optional :class:`felupe.CutbackPlugin` subdivides
failed substeps. The fields of every substep are recorded for the results, see
:mod:`felupe_studio.results`.

The hyperelastic models of tensortrax (e.g. Mooney-Rivlin) need the package
tensortrax, which the app loads only for these models and for the materials of files
(ADR 0025): :func:`load_tensortrax` makes it available to FElupe after FElupe was
imported without it. The contact between bodies needs felupe-contact (#461), which the
app loads only for a model with one. :func:`lazy_wheels` names the wheels that a
command list needs.
"""

import contextlib
import importlib
import json
import math
import sys
import time
import warnings
from pathlib import Path

import felupe as fem
import numpy as np

from . import kept as kept_
from . import results as results_
from ._helpers import SCRIPT_RUNS, restored, state_of
from .capabilities import capability_errors
from .cartesian import base_vectors
from .codegen import (
    analysis_of,
    codegen,
    evaluate_options,
    object_lines,
    solver_source,
    steps_and_jobs,
)
from .commands import ValidationError
from .expressions import resolve
from .jobs import UNDEFORMED, starts, with_starts
from .materials import models

# the namespace of the last run, e.g. its field for results
LAST = {}


def uses_tensortrax(document):
    """True if a command list (or its JSON text) uses a material model of
    tensortrax, or a material of a file (ADR 0025), which may use one, e.g.
    ``fem.Hyperelastic``."""
    if isinstance(document, str):
        document = json.loads(document)
    # also a stress-based material of tensortrax, e.g. MORPH (#688)
    tensortrax = {name for name, m in models().items() if m.tensortrax}
    return any(
        (c["command"] == "material.add" and c["model"] in tensortrax)
        or c["command"] == "material.script"
        for c in document["commands"]
    )


def uses_contact(document):
    """True if a command list (or its JSON text) has a contact between bodies
    (``bodycontact.add``, #462), whose script imports felupe-contact (#461)."""
    if isinstance(document, str):
        document = json.loads(document)
    return any(c["command"] == "bodycontact.add" for c in document["commands"])


# the wheels that the app loads only for a command list that needs them (`lazy` in
# config.wheels of app/package.json), by the names of their packages
LAZY_WHEELS = {"tensortrax": uses_tensortrax, "felupe-contact": uses_contact}


def lazy_wheels(document):
    """Return the names of the lazy wheels of the app (``LAZY_WHEELS``) that a command
    list (or its JSON text) needs, e.g. ``["felupe-contact"]`` for a contact between
    bodies. The worker loads them before it runs the command list."""
    if isinstance(document, str):
        document = json.loads(document)
    return [name for name, uses in LAZY_WHEELS.items() if uses(document)]


def load_tensortrax():
    """Make the models of tensortrax available in FElupe, e.g. ``fem.Hyperelastic``,
    also if FElupe was imported before tensortrax was installed."""
    if hasattr(fem, "Hyperelastic"):
        return
    importlib.import_module("tensortrax")
    importlib.reload(sys.modules["felupe.constitution.tensortrax"])
    importlib.reload(sys.modules["felupe.constitution"])
    importlib.reload(fem)


def reported(warning):
    """Whether a warning is reported as an event ``warning`` of a run: a warning of
    felupe-contact (#462), and a ``UserWarning`` of FElupe or of the script, e.g.
    of the reversed cells of a cell set whose points are reordered (#594)."""
    parts = Path(warning.filename).parts
    if "felupe_contact" in parts:
        return True
    model = warning.filename == "model.py" or "felupe" in parts
    return model and issubclass(warning.category, UserWarning)


@contextlib.contextmanager
def model_warnings(report):
    """Report the warnings of felupe-contact (#462) and the user warnings of FElupe
    and of the script (#594) as events ``warning`` of a run, once each, e.g. that no
    contact will be detected, of self-contact in the undeformed configuration or of
    reversed cells. Other warnings are warned as before."""
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        yield
    reported_ = set()
    for warning in caught:
        if not reported(warning):
            warnings.warn_explicit(
                warning.message, warning.category, warning.filename, warning.lineno
            )
        elif str(warning.message) not in reported_:
            reported_.add(str(warning.message))
            report({"event": "warning", "message": str(warning.message)})


class Progress(fem.Plugin):
    """A plugin that reports the progress of a job as dicts.

    With a :class:`felupe.CutbackPlugin` of the job, it reports the progress of a
    substep that the cutback recovers (#647) as events ``increment``: the load factor
    ``t`` of the last converged increment and the attempted increment ``Δt``. The
    cutback subdivides the substep within its hook ``after_failed_substep``, and its
    increments trigger the hooks of the Newton-Raphson method again, like those that
    the ``DashboardWidgetPlugin`` of FElupe observes: an attempt without
    ``after_newton`` before the next ``before_newton`` has failed. So ``t`` and
    ``Δt`` follow from the attempts with the ``factor`` and the ``growth`` of the
    cutback, by its rules: a failed attempt reduces the increment, a converged one
    adds it to the load factor and increases the next one, up to the rest of the
    substep. An event ``increment`` starts every attempt of the cutback."""

    def __init__(self, report, job, substeps, cutback=None):
        self.report = report
        self.job = job
        self.substeps = substeps
        self.iterations = 0
        self.cutback = cutback
        self._recovery(None)

    def _recovery(self, state):
        "Start the attempts of a substep: its first one is the whole substep."
        self.state = state
        self.load_factor = 0.0
        self.increment = 1.0
        self.cutbacks = 0
        # an attempt that started and did not converge (yet)
        self.attempting = False

    def _left(self):
        """The cutbacks of the attempted increment that are left: down to the
        smallest increment ``factor ** max_cutbacks``."""
        factor, smallest = (
            self.cutback.factor,
            self.cutback.factor**self.cutback.max_cutbacks,
        )
        return max(
            0,
            math.floor(math.log(self.increment / smallest) / -math.log(factor) + 1e-9),
        )

    def _increment(self):
        self.report(
            {
                "event": "increment",
                "step": self.state.stepnumber,
                "substep": self.state.substepnumber,
                "load_factor": self.load_factor,
                "increment": self.increment,
                "left": self._left(),
                "cutbacks": self.cutbacks,
            }
        )

    def before_substep(self, context, state):
        self.iterations = 0
        self._recovery(state)
        self.report(
            {
                "event": "substep",
                "job": self.job,
                "step": state.stepnumber,
                "steps": len(self.substeps),
                "substep": state.substepnumber,
                "substeps": self.substeps[state.stepnumber],
            }
        )

    def before_newton(self, context, state):
        if self.cutback is None or self.state is None:
            return
        if self.attempting:
            # the attempt before failed: the cutback reduces the increment
            self.cutbacks += 1
            self.increment *= self.cutback.factor
        self.attempting = True
        if self.cutbacks:
            self._increment()

    def after_newton(self, context, state):
        if self.cutback is None or self.state is None:
            return
        self.attempting = False
        if not self.cutbacks:
            return
        # a converged increment of the cutback, the last one ends the substep
        reached = self.load_factor + self.increment
        self.load_factor = 1.0 if reached > 1.0 - 1e-12 else reached
        self.increment = min(
            self.cutback.growth * self.increment, 1.0 - self.load_factor
        )

    def after_iteration(self, context, state):
        self.iterations += 1
        self.report(
            {
                "event": "iteration",
                "iteration": state.iteration,
                "fnorm": _number(state.fnorm),
                "xnorm": _number(state.xnorm),
            }
        )

    def after_failed_substep(self, context, state):
        self.report(
            {
                "event": "failed",
                "step": state.stepnumber,
                "substep": state.substepnumber,
                "message": f"{type(state.error).__name__}: {state.error}",
            }
        )

    def after_substep(self, context, state):
        self.report(
            {
                "event": "converged",
                "step": state.stepnumber,
                "substep": state.substepnumber,
                "iterations": self.iterations,
                "increments": len(state.load_factors or [1]),
            }
        )


class RoundOff(fem.Plugin):
    """A plugin that estimates the round-off of the forces of a model in single
    precision (ADR 0016, #297), relative to the reaction forces: the largest absolute
    tolerance of the Newton-Raphson method (FElupe's estimate of the round-off of the
    residual forces) over the largest norm of the reaction forces, of the converged
    iterations of a job. It is an upper estimate: the curves of the golden cases and
    the samples deviate from double precision by about a tenth of it, e.g. 4e-2 of the
    sandwich spring (steel bonded to rubber) with an estimate of 0.43."""

    def __init__(self):
        self.atol = 0.0
        self.reaction = 0.0

    def after_iteration(self, context, state):
        if state.success and state.atol is not None and context.dof0 is not None:
            self.atol = max(self.atol, float(state.atol))
            reaction = np.linalg.norm(np.ravel(state.fun)[context.dof0])
            self.reaction = max(self.reaction, float(reaction))

    def estimate(self):
        """The round-off relative to the reaction forces, or None without them."""
        return self.atol / self.reaction if self.reaction > 0 else None


class Live(fem.Plugin):
    """A plugin that reports the live results of a running job (#207) after every
    converged substep, after the :class:`~felupe_studio.results.Recorder`: the point
    of the curve of a characteristic curve (cheap, every substep) and, when it is due,
    the scene of a quantity of the current fields.

    A scene is due at the last substep of every step, else at most every
    ``interval`` seconds and only while the time spent on scenes is at most
    ``budget`` of the time of the job, so that live scenes slow down a job by about
    that share at most.

    Parameters
    ----------
    report : callable
        Called with the dict of an event ``live``: the ``job``, the ``substep``
        (counted from 1 over all steps), ``x`` and ``y`` of a characteristic curve
        and the ``scene`` (the label as JSON text and the surfaces, see
        :func:`felupe_studio.results.scene`).
    job : str
        The name of the job.
    substeps : list of int
        The substeps of every step of the job.
    curve : felupe.CharacteristicCurve or None
        The job, if it is a characteristic curve.
    quantity : str or None, optional
        The quantity of the scenes (none without scenes).
    method : str, optional
        The method of the values of the strains and the stresses of the scenes
        (#231), see :func:`felupe_studio.results.scene`.
    cut : dict or None, optional
        The cut of the view of the scenes (#395), see
        :func:`felupe_studio.results.scene`.
    interval : float, optional
        The least time between two scenes in seconds (default 1).
    budget : float, optional
        The largest share of the time of the job spent on scenes (default 0.1).
    clock : callable, optional
        The time in seconds (default :func:`time.perf_counter`).
    rotation : bool, optional
        The curve is of a rotation point of a 2D model (default False), see
        :func:`curve_row`.
    frame : list of list of float or None, optional
        The base vectors of the Cartesian constraint of the curve (#421), see
        :func:`curve_row`.
    """

    def __init__(
        self,
        report,
        job,
        substeps,
        curve=None,
        quantity=None,
        method="cells",
        cut=None,
        interval=1.0,
        budget=0.1,
        clock=time.perf_counter,
        rotation=False,
        frame=None,
    ):
        self.report = report
        self.job = job
        self.substeps = substeps
        self.curve = curve
        self.rotation = rotation
        self.frame = frame
        self.quantity = quantity
        self.method = method
        self.cut = cut
        self.interval = interval
        self.budget = budget
        self.clock = clock
        self.started = clock()
        self.last = None
        self.spent = 0.0

    def due(self, now, state):
        """Whether the scene of the converged substep is due."""
        if self.quantity is None:
            return False
        if state.substepnumber >= self.substeps[state.stepnumber] - 1:
            return True
        if self.last is not None and now - self.last < self.interval:
            return False
        return self.spent <= self.budget * (now - self.started)

    def after_substep(self, context, state):
        event = {
            "event": "live",
            "job": self.job,
            # the converged substep, counted from 0 over all steps (#656)
            "substep": results_.substeps(self.job) - 1,
        }
        if self.curve is not None and self.curve.x:
            event["x"] = curve_row(self.curve.x[-1], self.rotation, self.frame)
            event["y"] = curve_row(self.curve.y[-1], self.rotation, self.frame)
        points = point_curves(self.job, last=True)
        if points:
            event["points"] = points
        now = self.clock()
        if self.due(now, state):
            event["scene"] = results_.current_scene(
                self.job, event["substep"], self.quantity, self.method, self.cut
            )
            self.last = self.clock()
            self.spent += self.last - now
        if "x" in event or "points" in event or "scene" in event:
            self.report(event)


def point_curves(job, last=False):
    """Return the curves of the control points of a job by their names (#472): the
    displacements ``x`` and the forces ``y`` per substep as floats for JSON; with
    ``last`` (a live event) only the point of the last substep. Empty without
    control points."""
    curves = results_.control_series(job, last)
    rows = {
        name: {key: [[_number(v) for v in row] for row in curve[key]] for key in "xy"}
        for name, curve in curves.items()
    }
    return {
        name: {
            # a live event has the point of the last substep, like ``x`` and ``y``
            **({k: r[-1] for k, r in rows[name].items()} if last else rows[name]),
            **({"rotation": True} if curve.get("rotation") else {}),
            **({"body": True} if curve.get("body") else {}),
        }
        for name, curve in curves.items()
        if not last or rows[name]["x"]
    }


def curve_row(values, rotation=False, frame=None):
    """Return the values of a curve at a substep as floats for JSON. Of a rotation
    point of a 2D model (#175), whose first component is the rotation (or the moment)
    about z, the three components with the rotation about z. Of a Cartesian
    constraint (#421), the components in the directions of its base vectors
    ``frame``.

    Examples
    --------
    >>> curve_row([1.0, 2.0], frame=[[0.0, 1.0], [-1.0, 0.0]])
    [2.0, -1.0]
    """
    if rotation:
        return [0.0, 0.0, _number(values[0])]
    if frame is not None:
        values = [
            sum(v * e for v, e in zip(values, base, strict=True)) for base in frame
        ]
    return [_number(v) for v in values]


def frames(commands):
    """Return the base vectors of the Cartesian constraints of the curves of jobs
    (#421), by the names of the jobs: their curves are in the directions 1, 2 and 3
    of the constraint.

    Examples
    --------
    >>> frames([
    ...     {"command": "cartesian.add", "name": "c", "e1": [0, 0, 1],
    ...      "e2": [1, 0, 0], "constrained": ["1"]},
    ...     {"command": "job.add", "name": "job_1", "curve": "c"},
    ... ])
    {'job_1': [[0.0, 0.0, 1.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]]}
    """
    dim = 3 if analysis_of(commands) == "3d" else 2
    cartesians = {c["name"]: c for c in commands if c["command"] == "cartesian.add"}
    return {
        c["name"]: base_vectors(cartesians[c["curve"]], dim)
        for c in commands
        if c["command"] == "job.add" and c.get("curve") in cartesians
    }


def rotation_curves(commands):
    """Return the names of the jobs whose curve is of a rotation point of a 2D model
    (#175): a boundary or a point load of the rotation point of a constraint.

    Examples
    --------
    >>> rotation_curves([
    ...     {"command": "model.settings", "name": "s", "analysis": "plane-strain"},
    ...     {"command": "mpc.add", "name": "c", "rotation": "r"},
    ...     {"command": "boundary.add", "name": "turn", "pointset": "r"},
    ...     {"command": "job.add", "name": "job_1", "curve": "turn"},
    ... ])
    {'job_1'}
    """
    if analysis_of(commands) == "3d":
        return set()
    rotations = {
        c["rotation"] for c in commands if c["command"] == "mpc.add" and "rotation" in c
    }
    points = {
        c["name"]: c.get("pointset", c.get("points"))
        for c in commands
        if c["command"] in ("boundary.add", "load.add")
    }
    return {
        c["name"]
        for c in commands
        if c["command"] == "job.add" and points.get(c.get("curve")) in rotations
    }


def _number(value):
    """A float for JSON (None for missing or non-finite values)."""
    try:
        value = float(value)
    except (TypeError, ValueError):
        return None
    return value if value == value and abs(value) != float("inf") else None


def kept_starts(jobs, chosen, keys):
    """Return the jobs that run for the chosen ones and the kept states that they start
    from (#576), by the names of their jobs: a job that a chosen job starts from, but
    which is not chosen itself, runs only if no state of its key is kept, and so do
    the jobs that it starts from."""
    named = {job["name"]: job for job in jobs}
    needed, hits = set(), {}
    for name in chosen:
        while name is not None and name not in needed:
            needed.add(name)
            name = named[name].get("start")
            if name in hits:
                break
            if name is not None and name not in chosen and name not in needed:
                hit = kept_.kept(keys.get(name))
                if hit is not None:
                    hits[name] = hit
                    break
    return needed, hits


def kept_plan(commands, chosen, jobs):
    """Return the jobs that run (#576): the chosen ones and the jobs that they start
    from without a kept state; the keys of the jobs that other jobs start from and the
    kept states that the jobs start from, by their names (:func:`kept_starts`)."""
    every = [c for c in commands if c["command"] == "job.add"]
    starters = {c["start"] for c in every if "start" in c}
    names = [c["name"] for c in chosen if c["name"] in starters]
    keys = kept_.keys_of(commands, names)
    if jobs is None:
        return chosen, keys, {}
    needed, hits = kept_starts(every, jobs, keys)
    return [c for c in chosen if c["name"] in needed], keys, hits


def from_kept(namespace, kept, tail, evaluated):
    """Restore a kept state of a run before (#576): its objects, then the steps and
    the jobs of this run with them (the ``tail`` of the script). The jobs evaluated
    before keep their objects."""
    jobs = {name: namespace[name] for name in evaluated}
    namespace.update(restored(kept.state))
    exec(compile(tail, "model.py", "exec"), namespace)  # noqa: S102
    namespace.update(jobs)
    if kept.last is not None and "boundary_switch" in namespace:
        namespace["boundary_switch"].last = set(kept.last)


def keep(key, name, namespace, redefined, report):
    """Keep the state at the end of a job for later runs (#576): without the steps
    and the jobs (the ``redefined`` names), which a later run makes again, and with
    the boundaries of the last step of the plugin of the boundaries that steps switch
    on (#393). A state larger than the budget is not kept, with a warning. No state
    is kept without a key, e.g. of a job that no job starts from."""
    if key is None:
        return
    state = state_of(namespace, exclude=redefined)
    last = getattr(namespace.get("boundary_switch"), "last", None)
    size, kept = kept_.keep(key, state, last)
    if not kept:
        report(
            {
                "event": "warning",
                "message": (
                    f"The end state of {name} needs {size / 2**20:.0f} MB, more than "
                    f"the {kept_.BUDGET / 2**20:.0f} MB for kept states: a later run "
                    f"of a job that starts from it runs {name} again."
                ),
            }
        )


def run(
    document,
    report=lambda event: None,
    live=None,
    clock=time.perf_counter,
    jobs=None,
):
    """Run the jobs of a command list.

    Parameters
    ----------
    document : dict or str
        The command list (or its JSON text).
    report : callable, optional
        Called with a dict for every event: ``start`` (with the substeps of the steps
        of every job), ``substep``, ``iteration``, ``failed``, ``converged``,
        ``live`` (see :class:`Live`) and ``finished``.
    live : dict or None, optional
        The settings of the live scenes of the running jobs (#207): the
        ``quantity`` and optionally the ``method`` (#231), the ``cut`` (#395), the
        ``interval`` and the ``budget`` of :class:`Live`. Without them, the live
        events have only the points of the curves of characteristic curves.
    clock : callable, optional
        The time in seconds, e.g. a fake clock for tests of the live scenes.
    jobs : list of str or None, optional
        The jobs to run (#574), each with the jobs that it starts from (#572); all
        jobs of the command list by default. A job that another one starts from
        keeps its end state for later runs (#576, :mod:`felupe_studio.kept`): a
        chosen job starts from a kept state of the same model instead of running the
        jobs that it starts from again, and the ``start`` event names these jobs
        (``kept``). The results have the jobs that ran.

    Returns
    -------
    dict
        The results by job: the number of substeps, the time and, for a
        characteristic curve, the displacements ``x`` and forces ``y`` of its
        boundary (three components per substep). A model in single precision has
        ``roundoff``, the estimate of :class:`RoundOff` (None without reaction
        forces).
    """
    if isinstance(document, str):
        document = json.loads(document)
    # the chosen jobs with their starts (#574), before the results of the last run
    # are replaced
    every = [c for c in document["commands"] if c["command"] == "job.add"]
    chosen = every
    if jobs is not None:
        try:
            chosen = with_starts(every, jobs)
        except ValueError as error:
            raise ValidationError([str(error)]) from error
    source = document
    if uses_tensortrax(document):
        load_tensortrax()

    # the app validated the command list against the schema with Ajv: no jsonschema
    # in the worker, the references are checked here
    script = codegen(document, evaluate=False, check_schema=False)
    # the values of the expressions of the parameters (#242), which the script shows
    # as written
    document = resolve(document)[0]
    # the jobs that other jobs start from keep their end states for later runs (#576)
    chosen, keys, hits = kept_plan(document["commands"], chosen, jobs)
    # the end of the script, which a kept state runs again for its steps and jobs
    tail = steps_and_jobs(source)
    redefined = kept_.defined(tail)
    # the linear solvers of the jobs that this runtime has (#308), e.g. PARDISO or faer
    unavailable = capability_errors(document["commands"])
    if unavailable:
        raise ValidationError(unavailable)
    # the runs of the scripts of meshes that the view made are the meshes of the model
    # (#492); the exported script has a run of its own
    namespace = {"__name__": "felupe_studio_model", "SCRIPT_RUNS": SCRIPT_RUNS}
    # the contacts between bodies warn when they are made (#462), and the cell sets
    # of reversed cells (#594)
    with model_warnings(report):
        exec(compile(script, "model.py", "exec"), namespace)
    LAST.clear()
    LAST.update(namespace)
    sections = [
        c["name"] for c in document["commands"] if c["command"] == "section.add"
    ]
    # the sections whose material has the Mullins effect (#346): of the registry,
    # or a strain energy function of a file (#424)
    softened = {
        c["name"]
        for c in document["commands"]
        if c["command"] in ("material.add", "material.script") and "mullins" in c
    }
    mullins = [
        c["name"]
        for c in document["commands"]
        if c["command"] == "section.add" and c["material"] in softened
    ]
    # the control points and the reference points of the rigid surfaces (#219)
    points = [
        c["name"]
        for c in document["commands"]
        if c["command"] in ("point.add", "rigid.add")
    ]
    settings = [c for c in document["commands"] if c["command"] == "model.settings"]
    units = settings[0].get("units") if settings else None
    single = bool(settings) and settings[0].get("precision") == "single"
    # the contacts between bodies, whose bodies have curves (#494)
    contacts = [
        (c["name"], c["section"], c.get("primary", c["section"]))
        for c in document["commands"]
        if c["command"] == "bodycontact.add"
    ]
    results_.reset(namespace, sections, points, units, mullins, contacts)

    commands = {c["name"]: c for c in chosen}
    jobs = list(commands)
    substeps = {
        name: [step.nsubsteps for step in namespace[name].steps] for name in jobs
    }
    rotations = rotation_curves(document["commands"])
    local = frames(document["commands"])
    begin = {"event": "start", "jobs": jobs, "substeps": substeps}
    report({**begin, "kept": list(hits)} if hits else begin)
    results = {}
    # the states that jobs start from (#572), like those of the script: of the
    # undeformed model and at the end of jobs, without the jobs evaluated before
    plan, undeformed = starts(list(commands.values()))
    states = {UNDEFORMED: state_of(namespace)} if undeformed else {}
    last = {s.state: i for i, s in enumerate(plan) if s.state is not None}
    # the kept states with the meshes and the regions of this run
    hits = {n: kept_.renewed(keys[n], hit, namespace) for n, hit in hits.items()}
    for index, start in enumerate(plan):
        name = start.job["name"]
        if start.state in hits:
            # a state of a run before (#576), with the steps and the jobs of this run
            from_kept(namespace, hits[start.state], tail, evaluated=jobs[:index])
        elif start.state is not None:
            # the last job from a state: no copy of it is kept
            final = last[start.state] == index
            state = states.pop(start.state) if final else states[start.state]
            namespace.update(restored(state, exclude=jobs[:index]))
        job = namespace[name]
        # the cutback of the job, for the progress of a recovered substep (#647)
        cutback = next(
            (p for p in job.dispatcher.plugins if isinstance(p, fem.CutbackPlugin)),
            None,
        )
        job.dispatcher.add_plugin(Progress(report, name, substeps[name], cutback))
        job.dispatcher.add_plugin(results_.Recorder(name, namespace["field"]))
        roundoff = RoundOff() if single else None
        if roundoff:
            job.dispatcher.add_plugin(roundoff)
        curve = job if isinstance(job, fem.CharacteristicCurve) else None
        rotation, frame = name in rotations, local.get(name)
        job.dispatcher.add_plugin(
            Live(
                report,
                name,
                substeps[name],
                curve,
                clock=clock,
                rotation=rotation,
                frame=frame,
                **(live or {}),
            )
        )
        started = time.perf_counter()
        options = evaluate_options(commands[name])
        # the linear solver of the script (#203): the same source, in its namespace
        solver = solver_source(commands[name])
        if solver is not None:
            options["solver"] = eval(solver, namespace)  # noqa: S307
        with model_warnings(report):
            job.evaluate(x0=namespace["field"], verbose=False, **options)
        result = {
            "substeps": sum(substeps[name]),
            "time": time.perf_counter() - started,
        }
        if isinstance(job, fem.CharacteristicCurve):
            result["x"] = [curve_row(x, rotation, frame) for x in job.x]
            result["y"] = [curve_row(y, rotation, frame) for y in job.y]
        points = point_curves(name)
        if points:
            result["points"] = points
        if roundoff:
            result["roundoff"] = _number(roundoff.estimate())
        results[name] = result
        if start.keep:
            states[name] = state_of(namespace, exclude=jobs[: index + 1])
        keep(keys.get(name), name, namespace, redefined, report)
        report({"event": "finished", "job": name, "time": result["time"]})
    return results


def script(text):
    """Return the FElupe script of a command list (JSON text) for the export of the
    app. The app validated the command list against the schema with Ajv (see
    :func:`run`)."""
    return codegen(json.loads(text), check_schema=False)


def script_view(text):
    """Return the FElupe script of a command list (JSON text) and the lines of its
    objects (:func:`felupe_studio.codegen.object_lines`) as JSON text, for the script
    view of the app (#130)."""
    document = json.loads(text)
    source = codegen(document, check_schema=False)
    return json.dumps({"script": source, "lines": object_lines(source, document)})


def kept_jobs(document):
    """Return the jobs of a command list (or its JSON text) whose end state is kept
    from a run before (#576), in the order of their creation: a chosen job that
    starts from one of them does not run it again (the hints of the menu of *Solve*
    of the app)."""
    if isinstance(document, str):
        document = json.loads(document)
    commands = resolve(document)[0]["commands"]
    every = [c for c in commands if c["command"] == "job.add"]
    starters = [
        c["name"] for c in every if c["name"] in {j.get("start") for j in every}
    ]
    keys = kept_.keys_of(commands, starters)
    return [name for name in starters if keys[name] in kept_.KEPT]


def run_json(text, report, live=None, report_scene=None, jobs=None):
    """:func:`run` with JSON texts for the worker: the command list, the events (given
    to ``report``), the settings of the live scenes (#207), the jobs to run (#574)
    and the results. A live event with a scene is given to ``report_scene`` instead:
    the event without the scene as JSON text, the label of the scene as JSON text
    and its surfaces (the worker transfers their bytes)."""

    def send(event):
        scene = event.pop("scene", None)
        if scene is not None and report_scene is not None:
            report_scene(json.dumps(event), *scene)
        else:
            report(json.dumps(event))

    settings = json.loads(live) if live else None
    chosen = json.loads(jobs) if jobs else None
    results = run(text, send, settings, jobs=chosen)
    return json.dumps(results)
