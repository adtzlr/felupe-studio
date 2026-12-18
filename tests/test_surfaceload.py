"""Surface loads on face sets (#702): fem.SolidBodyForce on the field of the boundary
region of a face set, a traction per undeformed area, an item of the steps ramped
like a load."""

import copy
import json
import runpy
from pathlib import Path

import numpy as np

from felupe_studio.codegen import codegen
from felupe_studio.commands import errors

GOLDEN = Path(__file__).parent / "golden"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def jobs(case):
    return load(GOLDEN / case / "results.json")["jobs"]["job_1"]


def test_the_block_carries_the_traction_times_its_undeformed_area():
    # the reaction force of the symmetry plane of the block of the golden case is
    # the traction times the undeformed area of the end face (1 x 1) in every
    # substep (within the tolerance of the job, 1e-4): a dead load, unlike the
    # pressure of block_pressure, which pulls on the deformed (smaller) area
    force = jobs("block_surface_load")["force"]
    np.testing.assert_allclose(force, np.linspace(0, -0.5, 6), rtol=1e-4)
    assert jobs("block_pressure")["force"][-1] > -0.45


def test_the_script_of_a_surface_load():
    document = load(GOLDEN / "block_surface_load" / "commands.json")
    assert errors(document) == []
    script = codegen(document)
    assert "pull = fem.SolidBodyForce(field_end, values=[0.5, 0, 0])" in script
    assert "items=[solid_body, pull]" in script
    # a ramp of a step scales the traction, like the force of a point load
    assert "ramp={pull: np.outer(ramp_step_1, [0.5, 0, 0])}" in script


def test_a_total_force_is_spread_over_the_undeformed_area(tmp_path, monkeypatch):
    # the block of the golden case with an end face of 2 x 3 and a total force of
    # 3 instead of a traction: the script divides it by the undeformed area of the
    # face set, so the reaction force is the total force in every substep
    document = load(GOLDEN / "block_surface_load" / "commands.json")
    commands = {c["name"]: c for c in document["commands"]}
    commands["block"]["parameters"]["b"] = [1, 2, 3]
    commands["pull"].update(load=[3, 0, 0], total=True)
    assert errors(document) == []
    script = codegen(document)
    assert (
        "pull = fem.SolidBodyForce(field_end, values=[3, 0, 0], "
        "scale=1 / region_end.dV.sum())"
    ) in script
    # a ramp scales the total force
    assert "ramp={pull: np.outer(ramp_step_1, [3, 0, 0])}" in script
    path = tmp_path / "script.py"
    path.write_text(script, encoding="utf-8")
    monkeypatch.chdir(tmp_path)
    job = runpy.run_path(str(path))["job_1"]
    np.testing.assert_allclose(
        np.array(job.y)[:, 0], np.linspace(0, -3, 6), rtol=1e-4, atol=1e-12
    )


def test_a_plane_strain_model_carries_a_shear_traction(tmp_path, monkeypatch):
    # a rectangle 50 x 10 in plane strain, held at x = 0 and sheared at x = 50 by a
    # traction in y: the reaction force of the support is the traction times the
    # undeformed length of the edge (per unit thickness)
    document = {
        "schema_version": 5,
        "commands": [
            {"command": "model.settings", "name": "s", "analysis": "plane-strain"},
            {
                "command": "mesh.generate",
                "name": "wall",
                "tool": "Rectangle",
                "parameters": {"a": [0, 0], "b": [50, 10], "n": [11, 3]},
            },
            {"command": "cellset.from_file", "name": "all_cells", "mesh": "wall"},
            {
                "command": "material.add",
                "name": "rubber",
                "model": "NeoHookeCompressible",
                "parameters": {"mu": 1.0, "lmbda": 20.0},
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
                "command": "faceset.add",
                "name": "end",
                "section": "body",
                "select": {"axis": "x", "value": 50},
            },
            {
                "command": "boundary.add",
                "name": "support",
                "pointset": "left",
                "constrained": ["x", "y"],
            },
            {
                "command": "surfaceload.add",
                "name": "shear",
                "faces": "end",
                "load": [0, 0.002, 0],
            },
            {
                "command": "step.add",
                "name": "step_1",
                "ramp": {"num": 2, "items": [{"target": "shear", "end": 1}]},
            },
            {
                "command": "job.add",
                "name": "job_1",
                "steps": ["step_1"],
                "curve": "support",
                "tol": 1e-6,
            },
        ],
    }
    assert errors(document) == []
    script = codegen(document)
    assert "values=[0, 0.002]" in script
    path = tmp_path / "script.py"
    path.write_text(script, encoding="utf-8")
    monkeypatch.chdir(tmp_path)
    job = runpy.run_path(str(path))["job_1"]
    force = 0.002 * 10
    np.testing.assert_allclose(
        np.array(job.y)[:, 1], [0, -force / 2, -force], rtol=1e-5, atol=1e-12
    )


def test_a_surface_load_of_a_2d_model_has_no_z_and_is_not_axisymmetric():
    document = load(GOLDEN / "plate_plane_strain" / "commands.json")
    document["commands"][5:5] = [
        {
            "command": "faceset.add",
            "name": "end",
            "section": "body",
            "select": {"axis": "x", "value": 1},
        },
        {
            "command": "surfaceload.add",
            "name": "pull",
            "faces": "end",
            "load": [0, 0, 1],
        },
    ]
    assert errors(document) == [
        "commands/6: surface load 'pull' has a load in z, which a 2D model does not "
        "have."
    ]
    axisymmetric = copy.deepcopy(document)
    axisymmetric["commands"][0]["analysis"] = "axisymmetric"
    axisymmetric["commands"][6]["load"] = [1, 0, 0]
    assert errors(axisymmetric) == [
        "commands/6: surface load 'pull' is in an axisymmetric model, which FElupe "
        "does not assemble a surface load of."
    ]
