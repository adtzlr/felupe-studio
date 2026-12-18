"""Body forces and surface loads of axisymmetric models (#706): FElupe 12.7.1
assembles ``fem.SolidBodyForce`` with the in-plane values of an axisymmetric field,
integrated over the solid or the surface of revolution."""

import runpy

import numpy as np
import pytest

from felupe_studio.codegen import codegen
from felupe_studio.commands import errors

# a tube along the axis x, 10 long with the radii 1 and 2, held axially at x = 0
TUBE = [
    {"command": "model.settings", "name": "settings", "analysis": "axisymmetric"},
    {
        "command": "mesh.generate",
        "name": "tube",
        "tool": "Rectangle",
        "parameters": {"a": [0, 1], "b": [10, 2], "n": [11, 3]},
    },
    {"command": "cellset.from_file", "name": "all_cells", "mesh": "tube"},
    {
        "command": "material.add",
        "name": "rubber",
        "model": "NeoHookeCompressible",
        "parameters": {"mu": 1.0, "lmbda": 2.0},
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
        "select": {"axis": "x", "value": 10},
    },
    {
        "command": "boundary.add",
        "name": "support",
        "pointset": "left",
        "constrained": ["x"],
    },
]

LOADS = {
    # a traction per undeformed area of the end face, an annulus of the area 3π
    "traction": (
        {"command": "surfaceload.add", "name": "load", "faces": "end"},
        {"load": [0.01, 0, 0]},
        0.01 * 3 * np.pi,
    ),
    # a total force, divided by the area of the annulus
    "total force": (
        {"command": "surfaceload.add", "name": "load", "faces": "end"},
        {"load": [0.1, 0, 0], "total": True},
        0.1,
    ),
    # the weight of the tube of the volume 2π ∫ R dA = 30π
    "body force": (
        {"command": "bodyforce.add", "name": "load", "section": "body"},
        {"acceleration": [0.01, 0, 0], "density": 1.0},
        0.01 * 30 * np.pi,
    ),
}


@pytest.mark.parametrize("case", LOADS)
def test_the_load_of_an_axisymmetric_tube(case, tmp_path, monkeypatch):
    # the reaction force of the support is the total of the load over the
    # circumference, in every substep
    command, values, force = LOADS[case]
    document = {
        "schema_version": 5,
        "commands": [
            *TUBE,
            {**command, **values},
            {
                "command": "step.add",
                "name": "step_1",
                "ramp": {"num": 2, "items": [{"target": "load", "end": 1}]},
            },
            {
                "command": "job.add",
                "name": "job_1",
                "steps": ["step_1"],
                "curve": "support",
                "tol": 1e-8,
            },
        ],
    }
    assert errors(document) == []
    script = codegen(document)
    if case == "total force":
        area = "(2 * np.pi * field_end[0].radius * region_end.dV).sum()"
        assert f"scale=1 / {area}" in script
    path = tmp_path / "script.py"
    path.write_text(script, encoding="utf-8")
    monkeypatch.chdir(tmp_path)
    job = runpy.run_path(str(path))["job_1"]
    np.testing.assert_allclose(
        np.array(job.y)[:, 0], [0, -force / 2, -force], rtol=1e-6, atol=1e-12
    )
