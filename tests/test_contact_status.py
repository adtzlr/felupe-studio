"""The contact status of the points (#669): 1 at a point with a contact force of any
contact (between bodies or with a rigid surface), else 0, merged over all contacts;
in the scenes, the ranges and the exports of a model with contacts."""

import json
import shutil
import types
from pathlib import Path

import felupe as fem
import meshio
import numpy as np
import pytest
from scipy.sparse import csr_matrix

from felupe_studio import results
from felupe_studio.runner import run

GOLDEN = Path(__file__).parent / "golden"


def solve(case, monkeypatch, tmp_path=None):
    """Run the jobs of a golden case, in a copy of its folder with ``tmp_path``."""
    folder = GOLDEN / case
    if tmp_path is not None:
        shutil.copytree(folder, tmp_path, dirs_exist_ok=True)
        folder = tmp_path
    monkeypatch.chdir(folder)
    return run(json.loads((folder / "commands.json").read_text(encoding="utf-8")))


def status(job="job_1"):
    return [data and data["contact"] for data in results._state["contactdata"][job]]


def sections_of(points):
    """The sections whose cells have a point of points."""
    namespace = results._state["namespace"]
    return {
        section
        for section in results._state["sections"]
        if np.isin(points, namespace[f"field_{section}"][0].region.mesh.cells).any()
    }


def test_the_contact_status_of_a_contact_between_bodies(monkeypatch):
    # the rubber block is pressed on the plate after the gap of 0.02 is closed
    solve("blocks_contact_bodies", monkeypatch)
    assert results.has_contact()
    first, *others = status()
    assert first.dtype == np.uint8 and not first.any()
    assert all(set(np.unique(s)) == {0, 1} for s in others)
    # the points of the faces in contact of both bodies
    assert sections_of(np.flatnonzero(others[-1])) == {"rubber_block", "plate"}

    # the scene of a substep: at the points, without a method
    meta, surfaces = results.scene("job_1", 0, "contact_status", "project")
    meta = json.loads(meta)
    assert meta["label"] == "Contact status" and meta["at"] == "point"
    assert "method" not in meta and meta["range"] == [0, 0]
    meta, surfaces = results.scene("job_1", len(others), "contact_status")
    assert json.loads(meta)["range"] == [0, 1]
    values = np.concatenate([np.frombuffer(s["values"], "<f4") for s in surfaces])
    assert set(np.unique(values)) <= {0, 1} and values.max() == 1
    ranges = json.loads(results.ranges("job_1", "contact_status", "mean"))
    assert ranges["range"] == [[0, 0]] + [[0, 1]] * len(others)


def test_the_contact_status_of_a_contact_with_a_rigid_plane(monkeypatch, tmp_path):
    solve("block_contact_plane", monkeypatch, tmp_path)
    assert results.has_contact()
    final = status()[-1]
    # the points of the top face of the block under the plane (of the cells, without
    # the reference point of the plane)
    mesh = results._state["namespace"]["field_body"][0].region.mesh
    pressed = np.intersect1d(np.flatnonzero(final), mesh.cells)
    assert pressed.size == 25
    np.testing.assert_allclose(mesh.points[pressed, 2], 1)


def test_no_contact_status_without_contacts(monkeypatch, tmp_path):
    solve("bar_two_materials", monkeypatch)
    assert not results.has_contact()
    assert all(s is None for s in status())
    with pytest.raises(KeyError, match="no contacts"):
        results.scene("job_1", 1, "contact_status")
    files = results.export_files("job_1", "vtu", name="result")
    assert "Contact Status" not in vtu(files, tmp_path).point_data


def vtu(files, tmp_path):
    """Read the VTU file of an export."""
    path = tmp_path / "result.vtu"
    path.write_bytes(files["result.vtu"])
    return meshio.read(path)


def contact(force):
    """A contact whose result is a force vector."""
    return types.SimpleNamespace(results=types.SimpleNamespace(force=force))


def test_the_contacts_are_merged(monkeypatch):
    # a point is in contact in one of the contacts or more; a force of round-off is
    # no contact, and a contact without a force (not evaluated) is left out
    mesh = fem.Cube(n=2)
    field = fem.FieldContainer([fem.Field(fem.RegionHexahedron(mesh), dim=3)])
    size = field.fields[0].values.size
    first, second = np.zeros(size), np.zeros(size)
    first[[0, 4]] = [1.0, -2.0]  # points 0 and 1
    first[8] = 1e-12  # point 2: round-off
    second[[4, 9]] = [3.0, 1.0]  # points 1 and 3
    namespace = {
        "field_body": field,
        "first": contact(first[:, None]),
        # a sparse vector, like the force of felupe-contact
        "second": contact(csr_matrix(second[:, None])),
        "unused": contact(None),
    }
    monkeypatch.setitem(results._state, "namespace", namespace)
    monkeypatch.setitem(results._state, "sections", ["body"])
    monkeypatch.setitem(results._state, "outlines", None)
    monkeypatch.setitem(results._state, "bodycontacts", ["first", "second", "unused"])
    assert results.has_contact()
    np.testing.assert_array_equal(
        np.flatnonzero(results._contact_data(field)["contact"]), [0, 1, 3]
    )
    # no contact force at all: no point in contact
    namespace["first"] = namespace["second"] = contact(np.zeros((size, 1)))
    assert not results._contact_data(field)["contact"].any()


@pytest.mark.parametrize("method", ["cells", "mean"])
def test_the_export_and_the_import_of_the_contact_status(method, monkeypatch, tmp_path):
    from felupe_studio import resultfile

    solve("blocks_contact_bodies", monkeypatch)
    expected = [
        results.scene("job_1", substep, "contact_status")
        for substep in range(results.substeps("job_1"))
    ]
    ranges = results.ranges("job_1", "contact_status")
    files = results.export_files("job_1", "vtu", name="result", method=method)
    values = vtu(files, tmp_path).point_data["Contact Status"]
    assert values.dtype == np.uint8 and set(np.unique(values)) == {0, 1}

    files = results.export_files("job_1", "xdmf", name="result", method=method)
    description = json.loads(
        resultfile.load(
            "model-job_1.xdmf", files["result.xdmf"], {"result.h5": files["result.h5"]}
        )
    )
    assert "contact_status" in description["quantities"]
    job = description["job"]
    shown = [
        results.scene(job, substep, "contact_status")
        for substep in range(len(expected))
    ]
    for (meta, surfaces), (meta_run, surfaces_run) in zip(shown, expected, strict=True):
        meta, meta_run = json.loads(meta), json.loads(meta_run)
        for key in ("label", "at", "range", "extremes", "sections"):
            assert meta[key] == meta_run[key]
        for surface, surface_run in zip(surfaces, surfaces_run, strict=True):
            assert surface["values"] == surface_run["values"]
    assert results.ranges(job, "contact_status") == ranges


def test_the_live_scenes_of_the_contact_status(monkeypatch):
    # the live scenes of a running job (#207) have the status of their substep
    events = []
    live = {"quantity": "contact_status", "budget": 1e9, "method": "cells"}
    solve("blocks_contact_bodies", monkeypatch)
    document = json.loads(Path("commands.json").read_text(encoding="utf-8"))
    run(document, events.append, live)
    scenes = [e for e in events if e["event"] == "live" and "scene" in e]
    # (the first and the last substep at least, throttled)
    assert [scenes[0]["substep"], scenes[-1]["substep"]] == [0, 8]
    for event in scenes:
        meta, surfaces = event["scene"]
        expected = results.scene("job_1", event["substep"], "contact_status")
        assert json.loads(meta) == json.loads(expected[0])
        for shown, recorded in zip(surfaces, expected[1], strict=True):
            assert shown["values"] == recorded["values"]
