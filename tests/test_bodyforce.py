"""Body forces on sections (#700): fem.SolidBodyForce, the density times an
acceleration per undeformed volume, an item of the steps ramped like a load."""

import copy
import json
import runpy
from pathlib import Path

import numpy as np

from felupe_studio.codegen import codegen
from felupe_studio.commands import errors

HERE = Path(__file__).parent
GOLDEN = HERE / "golden" / "column_gravity"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def gravity(section="section_soft", acceleration=(0, 0, -9810), density=1.2e-9):
    return {
        "command": "bodyforce.add",
        "name": "gravity",
        "section": section,
        "acceleration": list(acceleration),
        "density": density,
    }


def two_sections(*commands, **step):
    """The model of two sections with commands before its step, and a step."""
    document = load(HERE / "data" / "two_sections.json")
    document["commands"][11:11] = list(commands)
    document["commands"][-2].update(step)
    return document


def test_the_column_carries_its_weight():
    # the reaction force of the support of the column of the golden case is its
    # weight rho g V, here of 1000 g, linear in the ramp (within the tolerance of the
    # job, 1e-4): the body force is per undeformed volume, whatever the deformation
    # of the rubber (u-p-J)
    document = load(GOLDEN / "commands.json")
    force = load(GOLDEN / "results.json")["jobs"]["job_1"]["force"]
    weight = 1.2e-9 * 9810 * (100 * 10 * 10) * 1000
    assert errors(document) == []
    np.testing.assert_allclose(force, np.linspace(0, weight, 6), rtol=1e-5)


def test_the_script_of_a_body_force():
    script = codegen(two_sections(gravity()))
    assert (
        "gravity = fem.SolidBodyForce(field_section_soft, values=[0, 0, -9810], "
        "scale=1.2e-09)"
    ) in script
    assert "items=[solid_section_hard, solid_section_soft, gravity]" in script
    # a ramp of a step scales the acceleration, like the force of a point load
    ramped = two_sections(
        gravity(),
        ramp={"num": 2, "items": [{"target": "gravity", "end": 2}]},
    )
    assert "ramp={gravity: np.outer(ramp_step_1, [0, 0, -9810])}" in codegen(ramped)


def test_a_step_without_the_section_leaves_out_its_body_force():
    # like a contact between bodies of the section, not a default load of the step
    script = codegen(two_sections(gravity(), sections=["section_hard"]))
    assert "items=[solid_section_hard]" in script
    script = codegen(
        two_sections(gravity(section="section_hard"), sections=["section_hard"])
    )
    assert "items=[solid_section_hard, gravity]" in script


def test_a_plane_strain_model_carries_its_weight(tmp_path, monkeypatch):
    # a rectangle 10 x 50 of rubber in plane strain under 100 g, on a support at
    # y = 0: the reaction force of the support is rho g A per unit thickness
    commands = [
        {"command": "model.settings", "name": "settings", "analysis": "plane-strain"},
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
        {"command": "pointset.add", "name": "low", "select": {"axis": "y", "value": 0}},
        {
            "command": "boundary.add",
            "name": "support",
            "pointset": "left",
            "constrained": ["x"],
        },
        {
            "command": "boundary.add",
            "name": "slide",
            "pointset": "low",
            "constrained": ["y"],
        },
        gravity("body", (-9810, 0, 0)),
        {
            "command": "step.add",
            "name": "step_1",
            "ramp": {"num": 2, "items": [{"target": "gravity", "end": 100}]},
        },
        {
            "command": "job.add",
            "name": "job_1",
            "steps": ["step_1"],
            "curve": "support",
            "tol": 1e-6,
        },
    ]
    document = {"schema_version": 5, "commands": commands}
    assert errors(document) == []
    script = codegen(document)
    assert "values=[-9810, 0]" in script
    path = tmp_path / "script.py"
    path.write_text(script, encoding="utf-8")
    monkeypatch.chdir(tmp_path)
    job = runpy.run_path(str(path))["job_1"]
    weight = 1.2e-9 * 9810 * (50 * 10) * 100
    np.testing.assert_allclose(
        np.array(job.y)[:, 0], [0, weight / 2, weight], rtol=1e-5, atol=1e-12
    )


def test_a_body_force_of_a_2d_model_has_no_z_and_is_not_axisymmetric():
    document = load(HERE / "golden" / "plate_plane_strain" / "commands.json")
    document["commands"].insert(5, gravity("body"))
    assert errors(document) == [
        "commands/5: body force 'gravity' has an acceleration in z, which a 2D model "
        "does not have."
    ]
    axisymmetric = copy.deepcopy(document)
    axisymmetric["commands"][0]["analysis"] = "axisymmetric"
    axisymmetric["commands"][5]["acceleration"] = [-9810, 0, 0]
    assert errors(axisymmetric) == [
        "commands/5: body force 'gravity' is in an axisymmetric model, which FElupe "
        "does not assemble a body force of."
    ]
