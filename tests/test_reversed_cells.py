"""Reversed and distorted cells (#594): the script reorders the points of the reversed
cells of a cell set once, when it is made (``oriented()``), with a warning that the
runner reports as an event ``warning``. Everything after it, the fields, the boundary
regions of pressures and contacts and the results, is made from the oriented cells,
so a model with reversed cells has the same results as the model without them. The
distorted cells, of negative or zero volume at some of their points, are an issue of
the model check: no reordering of their points fixes them."""

import json
import shutil
import warnings
from pathlib import Path

import felupe as fem
import meshio
import numpy as np
import pytest

from felupe_studio._helpers import oriented
from felupe_studio.checks import check, orientation_messages
from felupe_studio.meshes import cell_orientations, inspect
from felupe_studio.runner import run

GOLDEN = Path(__file__).parent / "golden"


def load(case):
    return json.loads((GOLDEN / case / "commands.json").read_text(encoding="utf-8"))


def copy(case, folder):
    """Copy the mesh files of a golden case to a folder."""
    for path in (GOLDEN / case).iterdir():
        if path.suffix in (".vtu", ".msh", ".py") and path.name != "script.py":
            shutil.copy(path, folder)


def reverse(path, mask=None):
    """Reverse the cells of a mesh file (all of them, or those of a mask) and keep its
    cell data, e.g. the tags of the sections."""
    mesh = meshio.read(path)
    blocks = []
    for block in mesh.cells:
        cells = fem.Mesh(mesh.points, block.data, block.type).flip(mask).cells
        blocks.append((block.type, cells))
    meshio.Mesh(mesh.points, blocks, cell_data=mesh.cell_data).write(path)


def every_other(path):
    """A mask of every other cell of a mesh file."""
    cells = meshio.read(path).cells[0].data
    return np.arange(len(cells)) % 2 == 0


def distort(mesh):
    """Return a copy of a mesh of hexahedrons with its first cell distorted: one point
    moved through the opposite face, a negative volume only at some of the points of
    the cell."""
    mesh = mesh.copy()
    points = mesh.points.copy()
    cell = mesh.cells[0]
    points[cell[6]] = points[cell[0]] - 0.25 * (points[cell[6]] - points[cell[0]])
    return fem.Mesh(points, mesh.cells, mesh.cell_type)


def solve(document, folder, monkeypatch):
    """Run the jobs of a command list in a folder; return the results and the events
    of the warnings."""
    events = []
    monkeypatch.chdir(folder)
    results = run(document, report=events.append)
    return results, [e["message"] for e in events if e["event"] == "warning"]


# the helper of the scripts


def test_the_reversed_cells_are_reordered():
    mesh = fem.Cube(n=3)
    mask = np.arange(len(mesh.cells)) % 3 == 0
    reversed_mesh = mesh.flip(mask)

    with pytest.warns(UserWarning, match="3 of 8 cells of the cell set 'cubes'"):
        cells = oriented(reversed_mesh, "cubes")

    np.testing.assert_array_equal(cell_orientations(cells)[0], False)
    np.testing.assert_allclose(
        fem.RegionHexahedron(cells).dV.sum(axis=0),
        fem.RegionHexahedron(mesh).dV.sum(axis=0),
    )
    # the order of the cells is kept (the tags of a file)
    np.testing.assert_array_equal(np.sort(cells.cells, axis=1), np.sort(mesh.cells, 1))


@pytest.mark.parametrize(
    "mesh",
    [
        fem.Cube(n=3),
        fem.Cube(n=3).triangulate(),
        fem.Rectangle(n=3),
        fem.Rectangle(n=3).triangulate(),
    ],
    ids=lambda mesh: mesh.cell_type,
)
def test_a_single_reversed_cell(mesh):
    mask = np.zeros(len(mesh.cells), dtype=bool)
    mask[-1] = True

    with pytest.warns(UserWarning, match=f"1 of {len(mesh.cells)} cells"):
        cells = oriented(mesh.flip(mask), "cells")
    reversed_cells, distorted = cell_orientations(cells)
    assert not reversed_cells.any() and not distorted.any()
    # the same points of the cells, in the same order of the cells
    np.testing.assert_array_equal(np.sort(cells.cells, 1), np.sort(mesh.cells, 1))


def test_cells_without_reversed_ones_are_not_changed():
    mesh = fem.Cube(n=3)
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        cells = oriented(mesh, "cubes")
    np.testing.assert_array_equal(cells.cells, mesh.cells)


def test_a_distorted_cell_is_an_error():
    with pytest.raises(fem.NegativeVolumeError, match="Cell set 'cubes'"):
        oriented(distort(fem.Cube(n=3)), "cubes")


def test_a_section_without_volume_is_not_changed():
    # one degenerate cell, all its points one point (#429)
    mesh = fem.Mesh(np.full((1, 3), 0.5), np.zeros((1, 8), dtype=int), "hexahedron")
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        assert oriented(mesh, "metal") is mesh


# the summaries of the meshes and the model check


def test_the_orientations_of_the_cells():
    mesh = fem.Cube(n=3)
    mask = np.arange(len(mesh.cells)) < 3
    reversed_cells, distorted = cell_orientations(mesh.flip(mask))
    np.testing.assert_array_equal(reversed_cells, mask)
    assert not distorted.any()

    reversed_cells, distorted = cell_orientations(distort(mesh))
    assert distorted[0] and not distorted[1:].any()
    assert not reversed_cells.any()


def test_the_summary_counts_the_reversed_and_distorted_cells(tmp_path):
    mesh = distort(fem.Cube(n=3))
    mask = np.arange(len(mesh.cells)) >= 6
    meshio.Mesh(
        mesh.points,
        [("hexahedron", mesh.flip(mask).cells)],
        cell_data={"tag": [mask.astype(int)]},
    ).write(tmp_path / "cube.vtu")

    (solid,) = inspect(tmp_path / "cube.vtu")["solids"]
    assert (solid["reversed"], solid["distorted"]) == (2, 1)
    (tag,) = solid["tags"]
    values = {v["value"]: v for v in tag["values"]}
    assert (values[0]["reversed"], values[0]["distorted"]) == (0, 1)
    assert (values[1]["reversed"], values[1]["distorted"]) == (2, 0)


def test_the_messages_of_the_check():
    assert orientation_messages("body", 0, 0, 8) == []
    (note,) = orientation_messages("body", 2, 0, 8)
    assert note.startswith("2 of 8 cells of 'body' are reversed")
    (issue,) = orientation_messages("body", 0, 1, 8)
    assert "Correct the mesh" in issue


def test_the_check_notes_reversed_cells(tmp_path):
    copy("block_pressure", tmp_path)
    reverse(tmp_path / "block.vtu")
    report = check(load("block_pressure"), tmp_path)
    cells = len(meshio.read(tmp_path / "block.vtu").cells[0].data)

    assert report["ok"]
    (orientation,) = report["orientations"]
    assert orientation == {"section": "body", "reversed": cells, "distorted": 0}
    assert any("are reversed" in message for message in report["messages"])


def test_the_check_has_an_issue_of_distorted_cells(tmp_path):
    copy("block_pressure", tmp_path)
    mesh = meshio.read(tmp_path / "block.vtu")
    block = fem.Mesh(mesh.points, mesh.cells[0].data, "hexahedron")
    meshio.Mesh(distort(block).points, [("hexahedron", block.cells)]).write(
        tmp_path / "block.vtu"
    )
    report = check(load("block_pressure"), tmp_path)

    assert not report["ok"]
    assert report["orientations"][0]["distorted"] == 1
    assert any("are distorted" in message for message in report["messages"])


# the same results of a model with reversed cells


def assert_same_curves(results, reference):
    """The same forces of the curves of the jobs of two runs."""
    assert results.keys() == reference.keys()
    for name, curve in results.items():
        force = np.array(reference[name]["y"])
        np.testing.assert_allclose(
            curve["y"], force, rtol=1e-8, atol=1e-8 * np.abs(force).max()
        )


def reversed_run(document, files, tmp_path, monkeypatch):
    """Run a command list with its mesh files (a dict of the names and the meshes) as
    they are, and with every other cell of them reversed; return the results of both
    runs and the warnings of the second one."""
    runs = []
    for folder, flip in ((tmp_path / "as-is", False), (tmp_path / "reversed", True)):
        folder.mkdir()
        for name, mesh in files.items():
            mask = np.arange(len(mesh.cells)) % 2 == 0
            cells = mesh.flip(mask).cells if flip else mesh.cells
            meshio.Mesh(mesh.points, [(mesh.cell_type, cells)]).write(folder / name)
        runs.append(solve(document, folder, monkeypatch))
    (results, warned), (reversed_results, messages) = runs
    assert not warned
    return results, reversed_results, messages


@pytest.mark.parametrize(
    "case, file",
    [
        # a pressure on the faces of the cells (a boundary region of the cells)
        ("block_pressure", "block.vtu"),
        # a contact with a rigid surface
        ("block_contact_plane", "block.vtu"),
        # 2D cells, a contact with a rigid surface
        ("plate_contact_plane_strain", "plate.vtu"),
        # an axisymmetric model with a contact with a rigid surface
        ("cylinder_contact_axisymmetric", "plate.vtu"),
    ],
)
def test_the_same_curves_with_reversed_cells(case, file, tmp_path, monkeypatch):
    m = meshio.read(GOLDEN / case / file)
    cell_type = m.cells[0].type
    dim = 2 if cell_type in ("quad", "triangle") else 3
    mesh = fem.Mesh(m.points[:, :dim], m.cells[0].data, cell_type)

    results, reversed_results, messages = reversed_run(
        load(case), {file: mesh}, tmp_path, monkeypatch
    )
    assert_same_curves(reversed_results, results)
    (message,) = messages
    assert f"of {len(mesh.cells)} cells of the cell set 'all_cells'" in message


def test_the_tags_of_reversed_cells_are_kept(tmp_path, monkeypatch):
    # two sections of the tags of one file: the cells of the tags are not reordered
    copy("bar_sections_tag", tmp_path)
    reverse(tmp_path / "bar.vtu", every_other(tmp_path / "bar.vtu"))
    results, messages = solve(load("bar_sections_tag"), tmp_path, monkeypatch)

    reference = json.loads((GOLDEN / "bar_sections_tag" / "results.json").read_text())
    force = np.array(reference["jobs"]["job_1"]["force"])
    np.testing.assert_allclose(
        np.array(results["job_1"]["y"])[:, 0], force, rtol=1e-8, atol=1e-12
    )
    assert len(messages) == 2


def test_the_same_curve_of_a_contact_of_bodies_with_reversed_cells(
    tmp_path, monkeypatch
):
    # the contact surfaces of the boundary regions of the oriented cells (#462)
    document = load("blocks_contact_bodies")
    files = {}
    for cmd in document["commands"]:
        if cmd["command"] == "mesh.generate":
            files[f"{cmd['name']}.vtu"] = fem.Cube(**cmd["parameters"])
            name = cmd["name"]
            cmd.clear()
            cmd.update(command="mesh.import", name=name, file=f"{name}.vtu")

    results, reversed_results, messages = reversed_run(
        document, files, tmp_path, monkeypatch
    )
    assert_same_curves(reversed_results, results)
    assert len(messages) == 2


def test_the_same_curve_of_mixed_tetrahedrons_with_reversed_cells(
    tmp_path, monkeypatch
):
    # the MINI element of u-p-J-mixed: the bubble of the oriented cells
    document = load("cube_yeoh_mixed")
    for cmd in document["commands"]:
        if cmd["command"] == "mesh.generate":
            cmd.clear()
            cmd.update(command="mesh.import", name="cube", file="cube.vtu")
    files = {"cube.vtu": fem.Cube(n=3).triangulate()}

    results, reversed_results, messages = reversed_run(
        document, files, tmp_path, monkeypatch
    )
    assert_same_curves(reversed_results, results)
    assert len(messages) == 1


def test_a_distorted_cell_fails_the_job(tmp_path, monkeypatch):
    copy("block_pressure", tmp_path)
    mesh = meshio.read(tmp_path / "block.vtu")
    block = fem.Mesh(mesh.points, mesh.cells[0].data, "hexahedron")
    meshio.Mesh(distort(block).points, [("hexahedron", block.cells)]).write(
        tmp_path / "block.vtu"
    )
    monkeypatch.chdir(tmp_path)
    with pytest.raises(fem.NegativeVolumeError, match="Cell set 'all_cells'"):
        run(load("block_pressure"))
