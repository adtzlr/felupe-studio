"""The stress-based contact between bodies (Nitsche's method of felupe-contact,
``SolidBodyContactNitsche``, #670): the script of ``method: "nitsche"`` and of the
options of each method, the forces and the penetration against the penalty contact,
the friction at the Coulomb limit and the sections of mixed fields that it does not
take."""

import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from felupe_studio import checks, runner
from felupe_studio.codegen import codegen
from felupe_studio.commands import errors
from felupe_studio.rules import problems

GOLDEN = Path(__file__).parent / "golden"


def document(case):
    return json.loads((GOLDEN / case / "commands.json").read_text(encoding="utf-8"))


def command(doc, name):
    return next(c for c in doc["commands"] if c["name"] == name)


def stress_based(doc, name="contact"):
    """A command list with its contact stress-based, with the default penalty."""
    contact = command(doc, name)
    contact.pop("penalty_scale", None)
    contact["method"] = "nitsche"
    return doc


def penetration(name="contact"):
    """The largest penetration of the integration points of a contact of the last
    run (the most negative gap)."""
    gaps = [g for g in runner.LAST[name].results.gap if g is not None]
    return -min(float(np.min(g)) for g in gaps)


def test_script_of_a_stress_based_contact():
    doc = stress_based(document("blocks_contact_bodies"))
    assert errors(doc) == []
    script = codegen(doc)
    assert "\nfrom felupe_contact import SolidBodyContactNitsche\n" in script
    assert "contact = SolidBodyContactNitsche(solid_rubber_block, solid_plate)" in (
        script
    )
    assert "items=[solid_plate, solid_rubber_block, contact]" in script


def test_script_of_both_methods_imports_both():
    doc = document("blocks_contact_bodies")
    other = {**command(doc, "contact"), "name": "other", "method": "nitsche"}
    doc["commands"].insert(doc["commands"].index(command(doc, "contact")) + 1, other)
    assert (
        "\nfrom felupe_contact import SolidBodyContact, SolidBodyContactNitsche\n"
        in codegen(doc)
    )


def test_script_of_the_options_of_each_method_passes_ruff(tmp_path):
    # the options of the other method have no effect, and the script leaves them out
    doc = stress_based(document("blocks_contact_bodies"))
    options = dict(
        penalty=5000,
        smoothing=0.001,
        two_pass=False,
        max_distance=0.2,
        max_gap=0.05,
        candidates=10,
        friction=0.3,
        elastic_slip=0.01,
        penalty_tangential=100,
        symmetric=True,
    )
    command(doc, "contact").update(options)
    assert errors(doc) == []
    script = codegen(doc)
    # in the order of the signature of SolidBodyContactNitsche
    assert (
        "    penalty=5000,\n    smoothing=0.001,\n    two_pass=False,\n"
        "    max_distance=0.2,\n    max_gap=0.05,\n    candidates=10,\n"
        "    friction=0.3,\n    penalty_tangential=100,\n)"
    ) in script
    assert "elastic_slip" not in script and "symmetric=" not in script
    # the penalty method has no maximum gap; its tangential penalty replaces the
    # elastic slip, so they are not both given
    command(doc, "contact")["method"] = "penalty"
    del command(doc, "contact")["penalty_tangential"]
    script = codegen(doc)
    assert "max_gap" not in script
    assert "elastic_slip=0.01" in script and "symmetric=True" in script
    ruff = shutil.which("ruff")
    if ruff is None:
        pytest.skip("ruff is not installed")
    path = tmp_path / "script.py"
    command(doc, "contact")["penalty_tangential"] = 100
    path.write_text(codegen(stress_based(doc)), encoding="utf-8")
    for check in (
        [ruff, "check", "--isolated", "--select", "E,F,W,I", str(path)],
        [ruff, "format", "--isolated", "--check", str(path)],
    ):
        assert subprocess.run(check, capture_output=True).returncode == 0


@pytest.mark.parametrize(
    "case",
    [
        "blocks_contact_bodies",
        "plate_contact_bodies_plane_strain",
        "cylinder_contact_bodies_axisymmetric",
    ],
)
@pytest.mark.filterwarnings("ignore:divide by zero encountered:RuntimeWarning")
@pytest.mark.filterwarnings("ignore:invalid value encountered:RuntimeWarning")
def test_forces_like_the_penalty_contact_with_less_penetration(case, monkeypatch):
    # the same forces as the penalty contact (of a penalty scale of 100) within
    # 0.5 %, with the default scale of 10, and less penetration: the gap of the
    # stress-based contact does not grow with the contact pressure
    monkeypatch.chdir(GOLDEN / case)
    doc = document(case)
    if case.startswith("cylinder"):
        # the stress-based contact needs the stresses from the displacements only
        command(doc, "cylinder")["formulation"] = "u-p-J-condensed"
    penalty = np.array(runner.run(doc)["job_1"]["y"])
    springs = penetration()
    nitsche = np.array(runner.run(stress_based(doc))["job_1"]["y"])
    np.testing.assert_allclose(nitsche[-1], penalty[-1], rtol=5e-3, atol=1e-3)
    assert penetration() < springs


def test_sliding_block_at_the_coulomb_limit():
    # the friction of the stress-based contact: the tangential traction of the
    # stress of the body, projected on the Coulomb limit of the contact pressure
    doc = stress_based(document("block_sliding_bodies"))
    assert errors(doc) == []
    result = runner.run(doc)["job_1"]
    x, force = np.array(result["x"])[:, 0], np.array(result["y"])
    moved = x > 0
    ratio = force[moved, 0] / -force[moved, 2]
    assert np.all(ratio < 0.3 * (1 + 1e-3))
    np.testing.assert_allclose(ratio[x[moved] >= 0.25], 0.3, rtol=1e-2)


def test_sections_of_mixed_fields():
    # the stress of mixed fields depends on the pressure and the volume ratio of
    # their own fields: a problem of the rules for the formulations of mixed fields
    doc = stress_based(document("blocks_contact_bodies"))
    command(doc, "rubber_block")["formulation"] = "u-p-J-three-field"
    found = problems(doc["commands"])
    assert any("has mixed fields (u-p-J-three-field)" in p for p in found)
    command(doc, "contact")["method"] = "penalty"
    assert problems(doc["commands"]) == []


def triangulated(doc):
    """The plate case with the pad of triangles."""
    doc["commands"].insert(
        3,
        {
            "command": "mesh.generate",
            "name": "pad_triangles",
            "tool": "triangulate",
            "inputs": ["pad_mesh"],
            "parameters": {},
        },
    )
    command(doc, "pad_cells")["mesh"] = "pad_triangles"
    return doc


def test_the_automatic_formulation_by_its_cells():
    # u-p-J has the displacements only of linear hexahedrons and quads, which the
    # stress-based contact takes, else mixed fields: a problem of the checks
    doc = stress_based(document("plate_contact_bodies_plane_strain"))
    command(doc, "pad")["formulation"] = "u-p-J"
    assert errors(doc) == []
    assert checks.check(doc, GOLDEN / "plate_contact_bodies_plane_strain")["ok"]
    doc = triangulated(doc)
    report = checks.check(doc, GOLDEN / "plate_contact_bodies_plane_strain")
    assert not report["ok"]
    assert report["contacts"] == [
        {"contact": "contact", "section": "pad", "cell_type": "triangle"}
    ]
    assert any("have mixed fields" in m for m in report["messages"])
    command(doc, "contact")["method"] = "penalty"
    assert checks.check(doc, GOLDEN / "plate_contact_bodies_plane_strain")["ok"]
