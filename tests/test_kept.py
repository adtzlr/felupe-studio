"""The end states of jobs that other jobs start from, kept across the runs of a model
(#576): a chosen job starts from a kept state of the same model instead of running
the jobs that it starts from again, with the same results."""

import contextlib
import io

import numpy as np
import pytest

from felupe_studio import kept, runner
from felupe_studio.codegen import codegen, steps_and_jobs
from test_steps import bar, job, step

# the ways of a material and a section of the bar: with a state variable (Mullins
# effect) and nearly incompressible (u-p-J), whose state shares objects with the
# results that a state leaves out
VARIANTS = {
    "plain": ({}, {}),
    "mullins": (
        {
            "model": "NeoHooke",
            "parameters": {"mu": 1.0, "bulk": 5.0},
            "mullins": {"r": 3, "m": 0.2, "beta": 0.1},
        },
        {},
    ),
    "u-p-J": (
        {"model": "NeoHooke", "parameters": {"mu": 1.0}},
        {"formulation": "u-p-J", "bulk": 5000},
    ),
}


def cycle(variant="plain", further=0.6, mu=None):
    """The bar pushed by the load with the boundary move off (``cycle``), and pulled
    on from the end of ``cycle`` (``twist``): move is switched on with the
    displacements at the start of the job (#393), as ``cycle`` ended without it.
    Another job is pushed from the undeformed model (``alone``)."""
    document = bar(
        step("load", ("push", 0, 1), boundaries=["fixed"]),
        step("on", ("move", 0, further), switched_on="job"),
        jobs=[
            job("cycle", ["load"], curve="push"),
            job("twist", ["on"], start="cycle"),
            job("alone", ["load"], curve="push"),
        ],
        push=True,
    )
    material, section = VARIANTS[variant]
    commands = document["commands"]
    commands[2].update(material)
    commands[3].update(section)
    if mu is not None:
        commands[2]["parameters"]["mu"] = mu
    return document


def solve(document, jobs=None):
    """The results and the events of a run of the chosen jobs."""
    events = []
    with contextlib.redirect_stdout(io.StringIO()):
        results = runner.run(document, events.append, jobs=jobs)
    return results, events


def started(events):
    """The start event of a run."""
    return next(e for e in events if e["event"] == "start")


def same(results, expected, name="twist"):
    for key in ("x", "y"):
        np.testing.assert_allclose(
            results[name][key], expected[name][key], rtol=1e-10, atol=1e-12
        )


@pytest.mark.parametrize("variant", VARIANTS)
def test_a_job_from_a_kept_state_has_the_same_results(variant):
    document = cycle(variant)
    everything, events = solve(document)
    assert "kept" not in started(events)
    assert len(kept.KEPT) == 1
    # Solve twist: cycle is not run again
    results, events = solve(document, ["twist"])
    assert list(results) == ["twist"]
    assert started(events)["jobs"] == ["twist"]
    assert started(events)["kept"] == ["cycle"]
    same(results, everything)
    assert np.ptp(np.array(results["twist"]["y"])[:, 0]) > 0.01
    # and again, from the same kept state
    results, _ = solve(document, ["twist"])
    same(results, everything)


def test_the_first_run_of_a_chosen_job_keeps_its_starts():
    document = cycle()
    first, events = solve(document, ["twist"])
    assert list(first) == ["cycle", "twist"]
    assert "kept" not in started(events)
    second, events = solve(document, ["twist"])
    assert list(second) == ["twist"] and started(events)["kept"] == ["cycle"]
    same(second, first)


def test_a_changed_later_step_keeps_the_state():
    solve(cycle(), ["twist"])
    changed = cycle(further=0.3)
    results, events = solve(changed, ["twist"])
    assert started(events)["kept"] == ["cycle"]
    kept.forget()
    expected, _ = solve(changed, ["twist"])
    same(results, expected)
    assert not np.allclose(
        results["twist"]["x"][-1], solve(cycle())[0]["twist"]["x"][-1]
    )


def test_a_changed_model_drops_the_state():
    solve(cycle(), ["twist"])
    results, events = solve(cycle(mu=2.0), ["twist"])
    assert list(results) == ["cycle", "twist"]
    assert "kept" not in started(events)
    # both states are kept, the one of each model
    assert len(kept.KEPT) == 2


def test_chosen_jobs_and_all_jobs_run_again():
    document = cycle()
    solve(document)
    results, events = solve(document, ["cycle", "twist"])
    assert list(results) == ["cycle", "twist"] and "kept" not in started(events)
    results, events = solve(document)
    assert list(results) == ["cycle", "twist", "alone"]
    assert "kept" not in started(events)
    # a job that starts from no job takes no kept state
    results, events = solve(document, ["alone"])
    assert list(results) == ["alone"] and "kept" not in started(events)


def test_a_chain_of_kept_states():
    # creep from the end of hold from the end of pull: only the nearest kept state
    document = bar(
        step("pull", ("move", 0, 0.5)),
        step("hold", ("move", 0.5, 0.5)),
        step("further", ("move", 0.5, 0.8)),
        jobs=[
            job("pull_job", ["pull"]),
            job("hold_job", ["hold"], start="pull_job"),
            job("creep", ["further"], start="hold_job"),
        ],
    )
    everything, _ = solve(document)
    assert len(kept.KEPT) == 2
    results, events = solve(document, ["creep"])
    assert list(results) == ["creep"] and started(events)["kept"] == ["hold_job"]
    same(results, everything, "creep")
    results, events = solve(document, ["hold_job"])
    assert list(results) == ["hold_job"] and started(events)["kept"] == ["pull_job"]
    same(results, everything, "hold_job")


def test_two_chosen_jobs_from_the_same_kept_state():
    document = bar(
        step("pull", ("move", 0, 0.5)),
        step("further", ("move", 0.5, 1.0)),
        jobs=[
            job("pull_job", ["pull"]),
            job("on", ["further"], start="pull_job"),
            job("again", ["further"], start="pull_job"),
        ],
    )
    everything, _ = solve(document)
    results, events = solve(document, ["on", "again"])
    assert list(results) == ["on", "again"]
    assert started(events)["kept"] == ["pull_job"]
    for name in ("on", "again"):
        same(results, everything, name)


def test_a_kept_state_shares_the_meshes_and_the_regions_of_the_last_run():
    document = cycle()
    solve(document)
    solve(document, ["twist"])
    (state,) = kept.KEPT.values()
    shared = state.state[1].values()
    assert any(value is runner.LAST["region_body"] for value in shared)


def test_a_state_larger_than_the_budget_is_not_kept(monkeypatch):
    monkeypatch.setattr(kept, "BUDGET", 1000)
    document = cycle()
    _, events = solve(document)
    warnings = [e["message"] for e in events if e["event"] == "warning"]
    assert len(warnings) == 1 and "The end state of cycle needs" in warnings[0]
    assert not kept.KEPT
    results, events = solve(document, ["twist"])
    assert list(results) == ["cycle", "twist"] and "kept" not in started(events)


def test_the_least_recently_used_state_is_dropped(monkeypatch):
    monkeypatch.setattr(kept, "BUDGET", 2500)
    state = ({"values": np.zeros(100)}, {})  # 800 bytes
    for key in "abc":
        assert kept.keep(key, state) == (800, True)
    assert kept.kept("a") is not None  # a is used, b is the least recently used
    assert kept.keep("d", state) == (800, True)
    assert list(kept.KEPT) == ["c", "a", "d"]
    assert kept.kept("b") is None and kept.kept(None) is None


def test_the_size_of_a_state():
    values = np.zeros(100)
    shared = np.zeros(1000)
    state = ({"a": values, "b": values[:10], "c": [values, shared]}, {id(shared): 0})
    assert kept.size_of(state) == 800


def test_the_keys_of_the_files_of_a_model(tmp_path):
    commands = [
        {"command": "mesh.import", "name": "bar", "file": "bar.vtu"},
        {"command": "job.add", "name": "cycle", "steps": []},
    ]
    assert kept.keys_of(commands, ["cycle"], tmp_path) == {"cycle": None}
    path = tmp_path / "bar.vtu"
    path.write_text("one")
    first = kept.keys_of(commands, ["cycle"], tmp_path)["cycle"]
    assert first == kept.keys_of(commands, ["cycle"], tmp_path)["cycle"]
    path.write_text("two")
    assert first != kept.keys_of(commands, ["cycle"], tmp_path)["cycle"]


def test_the_steps_and_the_jobs_are_the_end_of_the_script():
    document = cycle()
    tail = steps_and_jobs(document)
    assert tail.startswith("# steps\n")
    assert codegen(document, evaluate=False).endswith("\n" + tail)
    names = kept.defined(tail)
    assert {"load", "on", "twist", "boundary_switch"} <= names
    assert "field" not in names and "boundaries" not in names


def test_the_jobs_whose_end_states_are_kept():
    # for the hints of the menu of Solve of the app, by the request kept
    import json

    from felupe_studio.requests import handle

    document = cycle()
    assert runner.kept_jobs(document) == []
    solve(document)
    assert runner.kept_jobs(document) == ["cycle"]
    assert runner.kept_jobs(json.dumps(cycle(further=0.3))) == ["cycle"]
    assert runner.kept_jobs(cycle(mu=2.0)) == []
    sent = []
    handle({"type": "kept", "id": 7, "document": json.dumps(document)}, sent.append)
    assert sent == [{"type": "text", "id": 7, "text": '["cycle"]'}]
