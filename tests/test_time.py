"""The time of the steps (#683): the duration of the ramp of a step, the time step
item of the script with all solid bodies, the times of the steps from their start
(``StepTimes``), and the time-dependent materials of the registry and of files."""

import contextlib
import io
import json
import xml.etree.ElementTree as ET
import zipfile

import felupe as fem
import meshio
import numpy as np
import pytest

from felupe_studio import results
from felupe_studio._helpers import StepTimes
from felupe_studio.codegen import codegen
from felupe_studio.commands import errors
from felupe_studio.runner import run as run_app
from felupe_studio.scripts import function_problems, inspect_material

# a tight tolerance, to compare the script with FElupe called directly
TOL = 1e-10

VISCOELASTIC = {"mu": 1.0, "eta": 2.0, "bulk": 50.0}


def bar(*steps, jobs=None, model="FiniteStrainViscoelastic", parameters=None):
    """A bar 3 x 1 x 1 made by a tool of a viscoelastic material, fixed at x = 0, with
    the boundary move in x, the steps and the jobs (by default one job of the steps
    with the curve of move)."""
    if jobs is None:
        jobs = [job("job_1", [s["name"] for s in steps])]
    return {
        "schema_version": 5,
        "commands": [
            {
                "command": "mesh.generate",
                "name": "bar",
                "tool": "Cube",
                "parameters": {"a": [0, 0, 0], "b": [3, 1, 1], "n": [4, 2, 2]},
            },
            {"command": "cellset.from_file", "name": "all_cells", "mesh": "bar"},
            {
                "command": "material.add",
                "name": "rubber",
                "model": model,
                "parameters": parameters or VISCOELASTIC,
            },
            {
                "command": "section.add",
                "name": "body",
                "cellset": "all_cells",
                "material": "rubber",
                "formulation": "u",
            },
            {
                "command": "pointset.add",
                "name": "left",
                "select": {"axis": "x", "value": 0},
            },
            {
                "command": "pointset.add",
                "name": "right",
                "select": {"axis": "x", "value": 3},
            },
            {
                "command": "boundary.add",
                "name": "fixed",
                "pointset": "left",
                "constrained": ["x", "y", "z"],
            },
            {
                "command": "boundary.add",
                "name": "move",
                "pointset": "right",
                "constrained": ["x"],
            },
            *steps,
            *jobs,
        ],
    }


def job(name, steps, start=None, **fields):
    """A job of the steps with the curve of move, from the end of ``start``."""
    command = {"command": "job.add", "name": name, "steps": steps, "curve": "move"}
    if start is not None:
        command["start"] = start
    return {**command, "tol": TOL, **fields}


def step(name, end=None, num=2, duration=None):
    """A step that moves to ``end`` in ``num`` increments over its ``duration``."""
    items = [] if end is None else [{"target": "move", "end": end}]
    ramp = {"num": num, "items": items}
    if duration is not None:
        ramp["duration"] = duration
    return {"command": "step.add", "name": name, "ramp": ramp}


def run(document):
    """The namespace of the script of a command list, after its jobs."""
    assert errors(document) == []
    namespace = {}
    with contextlib.redirect_stdout(io.StringIO()):
        exec(codegen(document), namespace)  # noqa: S102
    return namespace


def forces(namespace, name="job_1"):
    return np.array(namespace[name].y)[:, 0]


def reference(*ramps):
    """The forces of the bar with FElupe directly: a step per ramp of the move and
    of the (absolute) times."""
    mesh = fem.Cube(a=(0, 0, 0), b=(3, 1, 1), n=(4, 2, 2))
    region = fem.RegionHexahedron(mesh)
    field = fem.FieldContainer([fem.Field(region, dim=3)])
    umat = fem.Hyperelastic(fem.finite_strain_viscoelastic, nstatevars=6, mu=1, eta=2)
    solid = fem.SolidBody(umat & fem.Volumetric(bulk=50.0), field)
    time = fem.TimeStep(items=[solid])
    boundaries = {
        "fixed": fem.Boundary(field[0], fx=0),
        "move": fem.Boundary(field[0], fx=3, skip=(0, 1, 1)),
    }
    steps = [
        fem.Step(
            items=[solid],
            ramp={boundaries["move"]: move, time: times},
            boundaries=boundaries,
        )
        for move, times in ramps
    ]
    curve = fem.CharacteristicCurve(steps=steps, boundary=boundaries["move"])
    with contextlib.redirect_stdout(io.StringIO()):
        curve.evaluate(x0=field, tol=TOL)
    return np.array(curve.y)[:, 0]


def test_a_model_without_time_has_no_time_step():
    elastic = {"mu": 1.0, "bulk": 50.0}
    script = codegen(bar(step("pull", 0.5), model="NeoHooke", parameters=elastic))
    assert "time_step" not in script
    assert "StepTimes" not in script


def test_every_step_of_a_model_with_time_updates_the_time():
    document = bar(
        step("pull", 0.5, duration=1.0),
        step("hold", 0.5),
        {"command": "step.add", "name": "plain"},
    )
    script = codegen(document)
    assert "time_step = fem.TimeStep(items=[solid_body])" in script
    assert "time_step: StepTimes(time_step, duration=1.0, num=2)," in script
    # a step without a duration takes no time, also a step without a ramp
    assert "time_step: StepTimes(time_step, num=2)}," in script
    assert "ramp={time_step: StepTimes(time_step)}," in script
    assert script.index("time_step = fem.TimeStep") < script.index("# steps")


def test_a_duration_gives_the_time_also_of_a_model_without_a_time_dependent_one():
    document = bar(
        step("pull", 0.5, duration=1.0),
        model="NeoHooke",
        parameters={"mu": 1.0, "bulk": 50.0},
    )
    namespace = run(document)
    assert namespace["time_step"].time_old == 1.0


def test_the_times_of_a_step_continue_from_its_start():
    time = fem.TimeStep(items=[fem.SolidBody(fem.NeoHooke(mu=1), _field())])
    first, second = StepTimes(time, 2.0, num=2), StepTimes(time, 4.0, num=4)
    assert len(first) == 3 and len(second) == 5
    for times in (first, second, first):
        values = [times[i] for i in range(len(times))]
        for value in values:
            time.update(value)
    assert values == [6.0, 7.0, 8.0]
    assert time.time_old == 8.0


def _field():
    mesh = fem.Cube(n=2)
    return fem.FieldContainer([fem.Field(fem.RegionHexahedron(mesh), dim=3)])


def test_relaxation_is_that_of_felupe():
    namespace = run(
        bar(step("pull", 0.5, duration=1.0), step("relax", num=4, duration=8.0))
    )
    expected = reference(
        (fem.math.linsteps([0, 0.5], num=2), fem.math.linsteps([0, 1], num=2)),
        (np.full(5, 0.5), fem.math.linsteps([1, 9], num=4)),
    )
    assert np.allclose(forces(namespace), expected)
    assert namespace["time_step"].time_old == 9.0
    # the force relaxes while the step holds the displacement
    assert np.all(np.diff(forces(namespace)[3:]) < 0)


def test_a_step_without_a_duration_responds_instantaneously():
    namespace = run(bar(step("pull", 0.5)))
    expected = reference(
        (fem.math.linsteps([0, 0.5], num=2), np.zeros(3)),
    )
    assert np.allclose(forces(namespace), expected)
    assert namespace["time_step"].time_old == 0.0


def test_a_job_that_starts_from_another_one_continues_at_its_time():
    steps = [step("pull", 0.5, duration=1.0), step("relax", num=4, duration=8.0)]
    jobs = [
        job("loading", ["pull"]),
        job("creep", ["relax"], start="loading"),
        job("again", ["relax"], start="loading"),
    ]
    namespace = run(bar(*steps, jobs=jobs))
    both = run(bar(*steps))
    assert np.allclose(forces(namespace, "creep"), forces(both)[3:])
    assert np.allclose(forces(namespace, "again"), forces(both)[3:])


def test_the_cutback_interpolates_the_times():
    # one increment of a large stretch fails with two Newton iterations
    cutback = {"cutback": {"factor": 0.5, "max_cutbacks": 6}, "maxiter": 3}
    pull = step("pull", 1.5, num=1, duration=2.0)
    namespace = run(bar(pull, jobs=[job("job_1", ["pull"], **cutback)]))
    plugins = namespace["job_1"].dispatcher.plugins
    plugin = next(p for p in plugins if isinstance(p, fem.CutbackPlugin))
    assert plugin.cutbacks[-1] > 0
    assert namespace["time_step"].time_old == 2.0
    # the same as the increments of the cutback with their times
    factors = np.array([0, *plugin.load_factors[-1]])
    expected = reference((1.5 * factors, 2.0 * factors))
    assert np.isclose(forces(namespace)[-1], expected[-1], rtol=1e-6)


def test_a_time_dependent_function_of_a_file_takes_the_time_increment():
    signature = {"arguments": [{"name": "mu"}, {"name": "eta"}, {"name": "dtime"}]}
    material = {"kind": "hyperelastic", "arguments": {"mu": 1.0, "eta": 2.0}}
    assert function_problems(material, signature) is None
    strain = {"kind": "strain", "arguments": {}}
    signature = {"arguments": [{"name": "dtime"}], "tangent": True}
    assert function_problems(strain, signature) is None


VISCO = """import felupe as fem


def strain_energy(C, statevars, mu, eta, dtime):
    return fem.finite_strain_viscoelastic(C, statevars, mu, eta, dtime)
"""


@pytest.fixture
def visco(tmp_path, monkeypatch):
    (tmp_path / "visco.py").write_text(VISCO, encoding="utf-8")
    monkeypatch.chdir(tmp_path)
    return tmp_path


def script_material(**values):
    return {
        "command": "material.script",
        "name": "rubber",
        "kind": "hyperelastic",
        "file": "visco.py",
        "arguments": {"mu": 1.0, "eta": 2.0},
        "nstatevars": 6,
        "bulk": 50.0,
        **values,
    }


def test_the_inspection_of_a_time_dependent_function(visco):
    info = inspect_material("visco.py", {}, script_material())
    assert info["type"] == "Hyperelastic(strain_energy) & Volumetric"
    assert info["statevars"] == 6
    assert info["time_dependent"] is True


def test_a_time_dependent_function_of_a_file_is_that_of_the_registry(visco):
    steps = [step("pull", 0.5, duration=1.0), step("relax", num=4, duration=8.0)]
    document = bar(*steps)
    commands = document["commands"]
    commands[2] = script_material()
    assert np.allclose(forces(run(document)), forces(run(bar(*steps))))


def xdmf_times(document, name, tmp_path):
    """The times of the XDMF time series of a job of a command list, run like in
    the app, and the time of its information."""
    with contextlib.redirect_stdout(io.StringIO()):
        run_app(document)
    with zipfile.ZipFile(io.BytesIO(results.export(name, "xdmf"))) as archive:
        archive.extractall(tmp_path)
    path = str(tmp_path / "result.xdmf")
    with meshio.xdmf.TimeSeriesReader(path) as reader:
        reader.read_points_cells()
        values = [reader.read_data(k)[0] for k in range(reader.num_steps)]
    information = ET.parse(path).getroot().find(".//Information")
    return values, json.loads(information.get("Value"))["time"]


def test_the_xdmf_results_have_the_times_of_the_time_step(tmp_path):
    # the (absolute) times of the time step item (#683), a step starts at the time
    # of the step before it, like the XDMFWriterPlugin of FElupe
    document = bar(step("pull", 0.5, duration=1.0), step("relax", num=4, duration=8.0))
    values, time = xdmf_times(document, "job_1", tmp_path)
    np.testing.assert_allclose(values, [0, 0.5, 1, 1, 3, 5, 7, 9])
    assert time == "time"
    # a job that starts from another one continues at its time
    jobs = [job("loading", ["pull"]), job("creep", ["relax"], start="loading")]
    steps = [step("pull", 0.5, duration=1.0), step("relax", num=4, duration=8.0)]
    values, _ = xdmf_times(bar(*steps, jobs=jobs), "creep", tmp_path)
    np.testing.assert_allclose(values, [1, 3, 5, 7, 9])


def test_the_xdmf_results_of_steps_without_a_duration_have_the_substeps(tmp_path):
    # no time passes: the numbers of the substeps from 0 (#656)
    values, time = xdmf_times(bar(step("pull", 0.5)), "job_1", tmp_path)
    assert values == [0.0, 1.0, 2.0] and time == "substep"


PRONY = {"E": 2.5, "nu": 0.25, "G": [3.0, 2.0], "tau": [10.0, 100.0]}


def test_the_relaxation_of_a_prony_series_is_that_of_felupe():
    # the strain-based viscoelastic model of the registry (#683), its state
    # variables by the number of its terms
    document = bar(
        step("pull", 0.5, duration=1.0),
        step("relax", num=4, duration=40.0),
        model="LinearElasticViscoelastic",
        parameters=PRONY,
    )
    assert "statevars=((2, 3, 3),)" in codegen(document)
    namespace = run(document)
    mesh = fem.Cube(a=(0, 0, 0), b=(3, 1, 1), n=(4, 2, 2))
    field = fem.FieldContainer([fem.Field(fem.RegionHexahedron(mesh), dim=3)])
    umat = fem.MaterialStrain(
        fem.linear_elastic_viscoelastic,
        λ=1.0,
        μ=1.0,
        G=[3.0, 2.0],
        τ=[10.0, 100.0],
        statevars=((2, 3, 3),),
    )
    solid = fem.SolidBody(umat, field)
    time = fem.TimeStep(items=[solid])
    boundaries = {
        "fixed": fem.Boundary(field[0], fx=0),
        "move": fem.Boundary(field[0], fx=3, skip=(0, 1, 1)),
    }
    ramps = [
        (fem.math.linsteps([0, 0.5], num=2), fem.math.linsteps([0, 1], num=2)),
        (np.full(5, 0.5), fem.math.linsteps([1, 41], num=4)),
    ]
    steps = [
        fem.Step(
            items=[solid], ramp={boundaries["move"]: m, time: t}, boundaries=boundaries
        )
        for m, t in ramps
    ]
    curve = fem.CharacteristicCurve(steps=steps, boundary=boundaries["move"])
    with contextlib.redirect_stdout(io.StringIO()):
        curve.evaluate(x0=field, tol=TOL)
    assert np.allclose(forces(namespace), np.array(curve.y)[:, 0])
    # the force relaxes towards the long-term elastic one
    assert np.all(np.diff(forces(namespace)[3:]) < 0)
