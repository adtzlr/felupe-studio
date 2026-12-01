"""The curves of the bodies of the contacts between bodies (#494): the mean
displacement and the resultant contact force of every body, like the curves of the
control points."""

import json
import shutil
from pathlib import Path

import numpy as np
import pytest

from felupe_studio import results as results_
from felupe_studio import runner
from felupe_studio.runner import point_curves

GOLDEN = Path(__file__).parent / "golden"


def solve(case, tmp_path, monkeypatch):
    """Run a golden case in a folder, and return its results."""
    for path in (GOLDEN / case).iterdir():
        if path.name not in ("script.py", "results.json"):
            shutil.copy(path, tmp_path)
    monkeypatch.chdir(tmp_path)
    document = json.loads((tmp_path / "commands.json").read_text(encoding="utf-8"))
    return runner.run(document)


def test_the_bodies_of_a_contact_have_curves(tmp_path, monkeypatch):
    result = solve("blocks_contact_bodies", tmp_path, monkeypatch)["job_1"]
    curves = result["points"]
    assert list(curves) == ["rubber_block", "plate"]
    assert all(curve["body"] for curve in curves.values())
    # one row of three components per substep, like the curve boundary
    assert np.shape(curves["plate"]["x"]) == np.shape(result["x"])
    assert np.shape(curves["plate"]["y"]) == np.shape(result["y"])

    block, plate = (np.array(curves[name]["y"]) for name in ("rubber_block", "plate"))
    # the forces of the two bodies of a contact are equal and opposite
    np.testing.assert_allclose(block + plate, 0, atol=1e-8)
    # the block is pressed down like its boundary, and the contact force on it carries
    # the reaction force of the boundary
    np.testing.assert_allclose(block, np.array(result["y"]), atol=1e-6)
    assert block[-1, 0] < 0 and plate[-1, 0] > 0
    # the mean displacement of the pressed block follows its boundary, the plate
    # (a stiff body) hardly moves
    block_x = np.array(curves["rubber_block"]["x"])
    assert -0.32 < block_x[-1, 0] < 0
    assert abs(np.array(curves["plate"]["x"])[-1, 0]) < 1e-4
    # nothing before the first substep
    assert not np.any(np.array(curves["plate"]["y"])[0])


def test_the_curve_of_a_live_event_is_its_last_point(tmp_path, monkeypatch):
    solve("blocks_contact_bodies", tmp_path, monkeypatch)
    last = point_curves("job_1", last=True)
    assert set(last) == {"rubber_block", "plate"}
    assert last["plate"]["body"] is True
    assert np.shape(last["plate"]["x"]) == (3,)


def test_a_self_contact_has_no_body(tmp_path, monkeypatch):
    # one body touching itself has no resultant contact force
    result = solve("slit_self_contact_plane_strain", tmp_path, monkeypatch)["job_1"]
    assert "points" not in result
    assert results_._state["bodies"] == []


def test_a_model_without_a_contact_has_no_bodies(tmp_path, monkeypatch):
    result = solve("bar_single_body", tmp_path, monkeypatch)["job_1"]
    assert "points" not in result


def test_the_curve_of_a_body_is_exported_like_a_point(tmp_path, monkeypatch):
    pytest.importorskip("felupe_contact")
    result = solve("blocks_contact_bodies", tmp_path, monkeypatch)["job_1"]
    series = results_.control_series("job_1")
    assert series["rubber_block"]["body"] is True
    assert len(series["rubber_block"]["x"]) == result["substeps"]
    # the table and the CSV of the control points have no bodies
    assert "rubber_block" not in results_.control_csv("job_1")


@pytest.mark.parametrize(
    "case",
    [
        "blocks_contact_bodies",
        "plate_contact_bodies_plane_strain",
        "cylinder_contact_bodies_axisymmetric",
        "block_sliding_bodies",
    ],
)
def test_the_forces_of_the_two_bodies_are_equal_and_opposite(
    case, tmp_path, monkeypatch
):
    # in 3D, plane strain, axisymmetric and with the friction of a sliding body
    curves = solve(case, tmp_path, monkeypatch)["job_1"]["points"]
    first, second = (np.array(curve["y"]) for curve in curves.values())
    assert first.shape[1] == 3
    assert len(curves) == 2 and all(c["body"] for c in curves.values())
    scale = max(np.abs(first).max(), 1e-12)
    np.testing.assert_allclose(first + second, 0, atol=1e-6 * scale)
    assert scale > 1e-6
