"""Contacts of points with rigid surfaces (#220)."""

import json
import shutil
from pathlib import Path

import numpy as np
import pytest

from felupe_studio import results
from felupe_studio.codegen import codegen, object_lines
from felupe_studio.commands import errors
from felupe_studio.runner import run

GOLDEN = Path(__file__).parent / "golden"


def document(case="block_contact_plane"):
    text = (GOLDEN / case / "commands.json").read_text(encoding="utf-8")
    return json.loads(text)


def test_script_of_a_contact_with_a_plane():
    doc = document()
    assert errors(doc) == []
    script = codegen(doc)
    # FElupe 12.2 assembles the solid bodies for the penalties with their own fields
    assert "solid.assemble.matrix()" not in script
    assert (
        "touch = fem.ContactRigidPlane(\n"
        "    field,\n"
        "    points=np.intersect1d(np.flatnonzero(top), solid_points),\n"
        '    centerpoint=single_point(plate, "plate"),\n'
        "    normal=[0.0, 0.0, -1.0],\n"
        "    multiplier=1000,\n"
        "    items=[solid_body],\n"
        ")"
    ) in script
    # the points of the cells of the sections, not the vertices
    assert "solid_points = np.unique(region_body.mesh.cells)" in script
    # an item of the steps, like the constraints
    assert "items=[solid_body, touch]" in script
    assert object_lines(script, doc)["touch"]


def test_script_of_a_contact_with_a_cylinder_and_a_face_set():
    doc = document("block_contact_cylinder")
    commands = doc["commands"]
    at = next(i for i, c in enumerate(commands) if c["command"] == "contact.add")
    commands[at : at + 1] = [
        {
            "command": "faceset.add",
            "name": "lid",
            "section": "body",
            "select": {"axis": "z", "value": 1},
        },
        {
            "command": "contact.add",
            "name": "touch",
            "points": "lid",
            "surface": "roller",
            "friction": 0.5,
            "elastic_slip": 0.002,
        },
    ]
    for cmd in commands:
        if cmd["command"] == "rigid.add":
            cmd["shape"]["inside"] = True
    assert errors(doc) == []
    script = codegen(doc)
    assert (
        "touch = fem.ContactRigidCylinder(\n"
        "    field,\n"
        "    points=np.unique(region_lid.mesh.cells_faces),\n"
        '    centerpoint=single_point(roller, "roller"),\n'
        "    radius=2,\n"
        "    axis=[0.0, 1.0, 0.0],\n"
        "    inside=True,\n"
        "    friction=0.5,\n"
        "    elastic_slip=0.002,\n"
        "    items=[solid_body],\n"
        ")"
    ) in script


def test_steps_take_the_contacts():
    # all contacts by default, or the chosen ones
    doc = document()
    commands = doc["commands"]
    at = next(i for i, c in enumerate(commands) if c["command"] == "contact.add")
    second = {**commands[at], "name": "again"}
    commands.insert(at + 1, second)
    assert "items=[solid_body, touch, again]" in codegen(doc)
    for cmd in commands:
        if cmd["command"] == "step.add":
            cmd["constraints"] = ["again"]
    assert "items=[solid_body, again]" in codegen(doc)


def test_contact_force_at_the_reference_point(tmp_path, monkeypatch):
    # the results of the reference point: its displacement and the force of the
    # contact, like the reaction force of the curve
    shutil.copy(GOLDEN / "block_contact_plane" / "block.vtu", tmp_path)
    monkeypatch.chdir(tmp_path)
    result = run(document())["job_1"]
    meta = json.loads(results.scene("job_1", 5, "displacement")[0])
    (plate,) = meta["points"]
    np.testing.assert_allclose(plate["displacement"], [0, 0, -0.2], atol=1e-12)
    assert plate["force"][2] == np.float64(result["y"][-1][2]) != 0


def test_script_of_contacts_in_2d_models():
    # a line of a 2D model has a normal in the xy-plane, a circle has no axis (#221)
    line = codegen(document("plate_contact_plane_strain"))
    assert "    normal=[-1.0, 0.0],\n" in line
    assert '    centerpoint=single_point(wall, "wall"),' in line
    circle = codegen(document("plate_contact_roller"))
    assert "    radius=2,\n    multiplier=100,\n" in circle
    assert "axis=" not in circle.split("touch = ")[1].split(")")[0]


def rolling():
    """The plate with a cylinder that is pressed onto it, then rolls over it."""
    return document("plate_rolling_cylinder")


def find(doc, name):
    return next(c for c in doc["commands"] if c["name"] == name)


def test_a_cylinder_with_friction_rolls(tmp_path, monkeypatch):
    # its free rotation is the displacement over the radius, without a moment
    shutil.copy(GOLDEN / "plate_rolling_cylinder" / "plate.vtu", tmp_path)
    monkeypatch.chdir(tmp_path)
    turn = run(rolling())["job_1"]["points"]["turn"]
    assert turn["rotation"]
    np.testing.assert_allclose(turn["x"][-1], [0, 0, -0.6 / 2], atol=5e-3)
    np.testing.assert_allclose(turn["y"][-1], 0, atol=1e-6)


def test_a_moment_turns_a_cylinder(tmp_path, monkeypatch):
    # the friction carries the moment: the horizontal force on the guided cylinder
    # times its radius
    shutil.copy(GOLDEN / "plate_rolling_cylinder" / "plate.vtu", tmp_path)
    monkeypatch.chdir(tmp_path)
    doc = rolling()
    at = doc["commands"].index(find(doc, "pressing"))
    doc["commands"].insert(
        at,
        {"command": "load.add", "name": "drive", "points": "turn", "force": [0, 0, 1]},
    )
    find(doc, "pressing")["loads"] = []
    find(doc, "rolling")["ramp"]["items"] = [{"target": "drive", "end": 0.3}]
    find(doc, "job_1")["curve"] = "drive"
    result = run(doc)["job_1"]
    turn, roller = result["points"]["turn"], result["points"]["roller"]
    assert turn["x"][-1][2] > 0
    assert turn["y"][-1][2] == pytest.approx(0.3)
    assert roller["y"][-1][0] * 2 == pytest.approx(0.3, rel=0.1)


def test_the_orientation_of_a_plate_that_turns_about_two_axes(tmp_path, monkeypatch):
    # the rotations of a rotation point are sums of increments: the orientation of the
    # plate is not their vector if the axis varies
    from scipy.spatial.transform import Rotation

    shutil.copy(GOLDEN / "block_contact_plane" / "block.vtu", tmp_path)
    monkeypatch.chdir(tmp_path)
    doc = document()
    plate = find(doc, "plate")
    at = doc["commands"].index(plate)
    plate.update(coordinates=[0.5, 0.5, 1], rotation="turn")
    doc["commands"].insert(
        at, {"command": "point.add", "name": "turn", "coordinates": [2, 2, 2]}
    )
    find(doc, "touch")["multiplier"] = 10
    step = find(doc, "step_1")
    at = doc["commands"].index(step)
    doc["commands"][at : at + 1] = [
        *(
            {
                "command": "boundary.add",
                "name": f"tilt_{a}",
                "pointset": "turn",
                "constrained": [a],
            }
            for a in "xyz"
        ),
        *(
            {
                "command": "step.add",
                "name": f"step_{a}",
                "ramp": {"num": 3, "items": [{"target": f"tilt_{a}", "end": 0.3}]},
            }
            for a in "xy"
        ),
    ]
    find(doc, "job_1")["steps"] = ["step_x", "step_y"]
    assert errors(doc) == []
    substeps = run(doc)["job_1"]["substeps"]
    meta = json.loads(results.scene("job_1", substeps - 1, "displacement")[0])
    turn = next(p for p in meta["points"] if p["name"] == "turn")
    np.testing.assert_allclose(turn["displacement"], [0.3, 0.3, 0], atol=1e-12)
    expected = Rotation.from_euler("xy", [0.3, 0.3]).as_rotvec()
    np.testing.assert_allclose(turn["orientation"], expected, atol=1e-10)
    assert abs(expected[2]) > 0.01


def test_script_of_a_rotation_point():
    script = codegen(rolling())
    assert '    rotationpoint=single_point(turn, "turn"),' in script
    assert '"hold": fem.Boundary(field[0], mask=turn, skip=(0, 1))' in script
    assert "its first component is the rotation about z" in script
