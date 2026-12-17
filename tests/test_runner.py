import copy
import json
import subprocess
import sys
import warnings
from pathlib import Path

import felupe as fem
import numpy as np
import pytest

from felupe_studio.commands import ValidationError
from felupe_studio.runner import (
    LAST,
    Progress,
    lazy_wheels,
    run,
    run_json,
    uses_contact,
    uses_tensortrax,
)

GOLDEN = Path(__file__).parent / "golden"


def load(case):
    return json.loads((GOLDEN / case / "commands.json").read_text(encoding="utf-8"))


def test_runs_the_jobs_with_progress(monkeypatch):
    monkeypatch.chdir(GOLDEN / "bar_single_body")
    events = []
    results = run(load("bar_single_body"), events.append)

    kinds = [e["event"] for e in events]
    assert kinds[0] == "start" and kinds[-1] == "finished"
    assert events[0] == {
        "event": "start",
        "jobs": ["job_1"],
        "substeps": {"job_1": [6]},
    }
    substeps = [e for e in events if e["event"] == "substep"]
    assert [e["substep"] for e in substeps] == [0, 1, 2, 3, 4, 5]
    assert substeps[-1] == {
        "event": "substep",
        "job": "job_1",
        "step": 0,
        "steps": 1,
        "substep": 5,
        "substeps": 6,
    }
    iterations = [e for e in events if e["event"] == "iteration"]
    assert all(e["fnorm"] is not None for e in iterations)
    converged = [e for e in events if e["event"] == "converged"]
    assert len(converged) == 6 and all(e["increments"] == 1 for e in converged)

    # the curve of the golden results, and the field for results
    expected = json.loads((GOLDEN / "bar_single_body" / "results.json").read_text())
    np.testing.assert_allclose(
        np.array(results["job_1"]["y"])[:, 0], expected["jobs"]["job_1"]["force"]
    )
    assert results["job_1"]["substeps"] == 6
    assert isinstance(LAST["field"], fem.FieldContainer)


def test_json_for_the_worker(monkeypatch):
    monkeypatch.chdir(GOLDEN / "bar_single_body")
    texts = []
    results = json.loads(run_json(json.dumps(load("bar_single_body")), texts.append))
    assert json.loads(texts[0])["event"] == "start"
    assert set(results) == {"job_1"}


def test_cutback_of_a_failing_substep(monkeypatch):
    monkeypatch.chdir(GOLDEN / "bar_two_materials")
    document = copy.deepcopy(load("bar_two_materials"))
    step = next(c for c in document["commands"] if c["command"] == "step.add")
    step["ramp"]["num"] = 1
    step["ramp"]["items"][0]["end"] = 3.0

    with pytest.raises(fem.NewtonConvergenceError):
        run(document)

    job = next(c for c in document["commands"] if c["command"] == "job.add")
    job["cutback"] = {}
    events = []
    results = run(document, events.append)
    failed = [e for e in events if e["event"] == "failed"]
    assert failed and failed[0]["message"].startswith("NewtonConvergenceError")
    last = [e for e in events if e["event"] == "converged"][-1]
    assert last["increments"] > 1
    assert results["job_1"]["y"][-1][0] > 0


def test_settings_of_the_cutback(monkeypatch):
    # a substep that one cutback by the default factor 0.5 does not recover, but one
    # by the factor 0.25 (#133), like the golden case bar_cutback
    monkeypatch.chdir(GOLDEN / "bar_two_materials")
    document = copy.deepcopy(load("bar_two_materials"))
    step = next(c for c in document["commands"] if c["command"] == "step.add")
    step["ramp"]["num"] = 1
    step["ramp"]["items"][0]["end"] = 5.0
    job = next(c for c in document["commands"] if c["command"] == "job.add")

    job["cutback"] = {"max_cutbacks": 1}
    with pytest.raises(fem.NewtonConvergenceError):
        run(document)

    job["cutback"] = {"factor": 0.25, "max_cutbacks": 1}
    events = []
    run(document, events.append)
    last = [e for e in events if e["event"] == "converged"][-1]
    assert last["increments"] == 3  # 0.25, 0.75 (growth 2) and 1
    # the progress of the recovered substep (#647): every attempt of the cutback
    # with the load factor reached so far and the attempted increment
    increments = [e for e in events if e["event"] == "increment"]
    assert [(e["load_factor"], e["increment"]) for e in increments] == [
        (0.0, 0.25),
        (0.25, 0.5),
        (0.75, 0.25),
    ]
    assert increments[0] == {
        "event": "increment",
        "step": 0,
        "substep": 1,
        "load_factor": 0.0,
        "increment": 0.25,
        "left": 0,
        "cutbacks": 1,
    }


def test_the_cutback_and_8_iterations_by_default(monkeypatch):
    # a job without settings has the cutback and at most 8 Newton iterations per
    # attempt (#653): it recovers a substep that fails without the cutback
    monkeypatch.chdir(GOLDEN / "bar_two_materials")
    document = copy.deepcopy(load("bar_two_materials"))
    step = next(c for c in document["commands"] if c["command"] == "step.add")
    step["ramp"]["num"] = 1
    step["ramp"]["items"][0]["end"] = 5.0
    job = next(c for c in document["commands"] if c["command"] == "job.add")
    del job["cutback"], job["maxiter"]
    events = []
    results = run(document, events.append)
    assert results["job_1"]["y"][-1][0] > 0
    assert any(e["event"] == "increment" for e in events)
    iterations = [e["iteration"] for e in events if e["event"] == "iteration"]
    assert max(iterations) <= 8

    job["cutback"] = False
    with pytest.raises(fem.NewtonConvergenceError):
        run(document)


@pytest.mark.parametrize(
    "end, options",
    [
        (-0.7, {}),
        (-0.8, {"growth": 1.5}),
        (-0.8, {"growth": 1.0}),
        (-0.85, {"factor": 0.3}),
        (-0.99, {"max_cutbacks": 3}),
    ],
)
def test_the_progress_of_a_cutback(end, options):
    # the load factors and the cutbacks that the progress follows from the attempts
    # of the Newton-Raphson method (#647) are those of the cutback: of recovered
    # substeps and of one that is not recovered
    mesh = fem.Cube(n=3)
    region = fem.RegionHexahedron(mesh)
    field = fem.FieldContainer([fem.Field(region, dim=3)])
    boundaries = fem.dof.uniaxial(field, clamped=True)
    solid = fem.SolidBody(umat=fem.NeoHooke(mu=1.0, bulk=5.0), field=field)
    move = fem.math.linsteps([0, end], num=1)
    step = fem.Step(
        items=[solid], ramp={boundaries["move"]: move}, boundaries=boundaries
    )
    cutback = fem.CutbackPlugin(**options)
    job = fem.Job(steps=[step], plugins=[cutback])
    events = []
    job.dispatcher.add_plugin(Progress(events.append, "job", [2], cutback))
    with np.errstate(all="ignore"), warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            job.evaluate(verbose=0)
        except fem.NewtonConvergenceError:
            pass
    increments = [e for e in events if e["event"] == "increment"]
    assert increments and all(e["substep"] == 1 for e in increments)
    # the converged load factors: those reached by the attempts, and 1 at the end
    reached = []
    for e in increments[1:]:
        if not reached or reached[-1] != e["load_factor"]:
            reached.append(e["load_factor"])
    if any(e["event"] == "converged" and e["substep"] == 1 for e in events):
        reached.append(1.0)
    np.testing.assert_allclose(reached, cutback.load_factors[1], rtol=1e-12)
    assert increments[-1]["cutbacks"] == cutback.cutbacks[1]
    # the cutbacks left down to the smallest increment
    smallest = cutback.factor**cutback.max_cutbacks
    for e in increments:
        assert e["increment"] * cutback.factor ** e["left"] >= smallest * (1 - 1e-9)
        assert e["increment"] * cutback.factor ** (e["left"] + 1) < smallest


def test_maximum_iterations_of_a_job(monkeypatch):
    monkeypatch.chdir(GOLDEN / "bar_two_materials")
    document = copy.deepcopy(load("bar_two_materials"))
    job = next(c for c in document["commands"] if c["command"] == "job.add")
    job["maxiter"] = 2
    events = []
    with pytest.raises(fem.NewtonConvergenceError):
        run(document, events.append)
    iterations = [e["iteration"] for e in events if e["event"] == "iteration"]
    assert max(iterations) <= 2


def test_tolerance_of_a_job(monkeypatch):
    monkeypatch.chdir(GOLDEN / "bar_two_materials")
    document = copy.deepcopy(load("bar_two_materials"))

    def iterations(document):
        events = []
        run(document, events.append)
        return [e for e in events if e["event"] == "iteration"]

    strict = iterations(document)
    job = next(c for c in document["commands"] if c["command"] == "job.add")
    job["tol"] = 0.05
    loose = iterations(document)
    assert len(loose) < len(strict)
    assert loose[-1]["fnorm"] < 0.05


def test_invalid_models_are_not_run():
    document = load("bar_single_body")
    document["commands"].append(document["commands"][0])
    with pytest.raises(ValidationError):
        run(document)


def test_uses_tensortrax():
    assert not uses_tensortrax(load("bar_single_body"))
    assert uses_tensortrax(load("bar_mooney_rivlin"))
    # a stress-based material of tensortrax (#688)
    assert uses_tensortrax(load("cube_morph"))


def with_contact(document):
    """A command list with a contact between bodies (#462), which the schema does not
    have yet: only its command is read."""
    document = copy.deepcopy(document)
    document["commands"].append({"command": "bodycontact.add", "name": "contact"})
    return document


def test_uses_contact():
    "A contact between bodies needs felupe-contact (#461)."
    assert not uses_contact(load("block_contact_plane"))
    assert uses_contact(with_contact(load("bar_single_body")))
    assert uses_contact(json.dumps(with_contact(load("bar_single_body"))))


def test_lazy_wheels():
    "The worker loads the lazy wheels that a command list needs (#461)."
    assert lazy_wheels(load("bar_single_body")) == []
    assert lazy_wheels(load("bar_mooney_rivlin")) == ["tensortrax"]
    assert lazy_wheels(with_contact(load("bar_single_body"))) == ["felupe-contact"]
    assert lazy_wheels(json.dumps(with_contact(load("bar_mooney_rivlin")))) == [
        "tensortrax",
        "felupe-contact",
    ]


def test_load_tensortrax_after_felupe():
    # FElupe was imported before tensortrax was installed, like in the worker
    code = """
import sys
sys.modules["tensortrax"] = None
import felupe as fem
assert not hasattr(fem, "Hyperelastic")
del sys.modules["tensortrax"]
from felupe_studio.runner import load_tensortrax
load_tensortrax()
assert hasattr(fem, "Hyperelastic") and hasattr(fem, "mooney_rivlin")
"""
    subprocess.run([sys.executable, "-c", code], check=True)


def test_runs_with_the_packages_of_the_worker():
    # the worker has FElupe, NumPy, SciPy and meshio, but no jsonschema or tensortrax
    code = f"""
import json, os, sys
sys.modules["jsonschema"] = None
sys.modules["tensortrax"] = None
from felupe_studio.commands import ValidationError
from felupe_studio.runner import run_json, script, script_view
os.chdir({str(GOLDEN / "bar_single_body")!r})
with open("commands.json") as file:
    text = file.read()
results = json.loads(run_json(text, lambda event: None))
assert results["job_1"]["substeps"] == 6
assert "fem.CharacteristicCurve(" in script(text)
view = json.loads(script_view(text))
assert view["script"] == script(text)
assert view["lines"]["job_1"][-1][1] == len(view["script"].splitlines())
document = json.loads(text)
document["commands"].append(document["commands"][0])
try:
    run_json(json.dumps(document), lambda event: None)
except ValidationError as error:
    assert "already used" in str(error)
else:
    raise AssertionError("not validated")
"""
    subprocess.run([sys.executable, "-c", code], check=True)


def test_mooney_rivlin(monkeypatch):
    monkeypatch.chdir(GOLDEN / "bar_mooney_rivlin")
    results = run(load("bar_mooney_rivlin"))
    expected = json.loads((GOLDEN / "bar_mooney_rivlin" / "results.json").read_text())
    np.testing.assert_allclose(
        np.array(results["job_1"]["y"])[:, 0], expected["jobs"]["job_1"]["force"]
    )


def test_round_off_of_a_model_in_single_precision(monkeypatch):
    # the estimate of the round-off of the forces relative to the reaction forces
    # (#297): only of a model in single precision; the curve of double precision
    monkeypatch.chdir(GOLDEN / "bar_single_body")
    document = load("bar_single_body")
    double = run(document)["job_1"]
    assert "roundoff" not in double
    document["commands"].insert(
        0, {"command": "model.settings", "name": "settings", "precision": "single"}
    )
    single = run(document)["job_1"]
    assert 0 < single["roundoff"] < 1e-3
    np.testing.assert_allclose(single["y"], double["y"], rtol=1e-4, atol=1e-6)
    assert LAST["field"][0].values.dtype == np.float32
