"""The results of a file (#414): the XDMF export of the results of a job, read back
and shown like the results of its run."""

import io
import json
import os
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

import meshio
import numpy as np
import pytest

from felupe_studio import resultfile, results
from felupe_studio.runner import run

GOLDEN = Path(__file__).parent / "golden"


def solve(case, monkeypatch):
    """Run the jobs of a golden case."""
    monkeypatch.chdir(GOLDEN / case)
    run(json.loads((GOLDEN / case / "commands.json").read_text(encoding="utf-8")))


def scenes(job, quantities, method="cells", cut=None):
    """The scenes of quantities of all substeps of a job: their meta data, without
    ``shift`` (no method of a file is projected instead, see below), and their
    surfaces."""
    shown = []
    for quantity in quantities:
        for substep in range(results._source().substeps(job)):
            meta, surfaces = results.scene(job, substep, quantity, method, cut)
            meta = json.loads(meta)
            meta.pop("shift")
            shown.append((meta, surfaces))
    return shown


def middle():
    """A cut of the view (#395) through the middle of the first section in x."""
    points = results._source().mesh(results._state["sections"][0])[0]
    return {"axis": "x", "value": float(points[:, 0].mean()), "half": "+"}


def imported(job, data, name=None, files=None):
    """Show the results of an export of a job, and return their description."""
    return json.loads(resultfile.load(name or f"model-{job}.xdmf", data, files))


def exported(job, **kwargs):
    """The XDMF file of the export of a job and the HDF5 file of its data (#659)."""
    files = results.export_files(job, "xdmf", name="result", **kwargs)
    return files["result.xdmf"], {"result.h5": files["result.h5"]}


def information(data):
    """The information of the export of an XDMF file."""
    domain = ET.fromstring(data).find("Domain")
    return domain.find(f"Information[@Name='{results.INFORMATION}']")


@pytest.mark.parametrize(
    "case, quantities",
    [
        # two sections of the same cell type, one block of cells of meshio
        ("bar_two_materials", ["displacement", "strain_min", "stress_mises"]),
        # two sections of two cell types
        ("bar_cell_types", ["displacement_y", "stress_max"]),
        # the equivalent plastic strain of an elastic-plastic material (#191)
        ("plasticity_cube", ["stress_mises", "plastic_strain"]),
        # the maximum strain energy density of the Mullins effect (#346)
        ("cube_mullins_neo_hooke", ["mullins_energy"]),
        # a 2D model (#175)
        ("plate_plane_strain", ["displacement", "stress_mises"]),
    ],
)
def test_a_file_shows_the_results_of_its_run(case, quantities, monkeypatch):
    solve(case, monkeypatch)
    sections = results._state["sections"]
    cut = middle()
    expected = scenes("job_1", quantities), scenes("job_1", quantities, cut=cut)
    ranges = [results.ranges("job_1", quantity) for quantity in quantities]

    description = imported("job_1", results.export("job_1", "xdmf"))
    job = description["job"]
    assert job == "model-job_1"
    assert description["sections"] == results._state["sections"] == sections
    # the same scenes, ranges and extremes, also of a cut (#395)
    assert (scenes(job, quantities), scenes(job, quantities, cut=cut)) == expected
    assert [results.ranges(job, quantity) for quantity in quantities] == ranges


def test_the_description_of_a_file(monkeypatch):
    solve("plasticity_cube", monkeypatch)
    data = results.export("job_1", "xdmf")
    assert imported("job_1", data, "steel/cube-job_1.xdmf") == {
        "file": "steel/cube-job_1.xdmf",
        "job": "cube-job_1",
        "substeps": results._source().substeps("cube-job_1"),
        "sections": ["body"],
        "planar": False,
        "units": {"length": "mm", "force": "N"},
        "quantities": [
            *("displacement", "displacement_x", "displacement_y", "displacement_z"),
            *("strain_max", "strain_mid", "strain_min"),
            *("stress_max", "stress_mid", "stress_min", "stress_mises"),
            "plastic_strain",
        ],
    }

    # a 2D model has no displacement in z (#175)
    solve("plate_plane_strain", monkeypatch)
    description = imported("job_1", results.export("job_1", "xdmf"))
    assert description["planar"] and description["units"] is None
    assert "displacement_z" not in description["quantities"]
    assert "strain_min" in description["quantities"]
    assert "plastic_strain" not in description["quantities"]


@pytest.mark.parametrize(
    "case", ["bar_single_body", "bar_two_materials", "bar_cell_types"]
)
def test_values_at_the_points_as_exported(case, monkeypatch):
    # the values at the points of every section, also at the common points of two
    # sections: the scenes and the ranges of the file are those of its run
    solve(case, monkeypatch)
    quantities = ["strain_max", "stress_mises"]
    cut = middle()
    expected = (
        scenes("job_1", quantities, "mean"),
        scenes("job_1", quantities, "mean", cut),
        [results.ranges("job_1", quantity, "mean") for quantity in quantities],
    )
    data = results.export("job_1", "xdmf", method="mean")
    job = imported("job_1", data)["job"]
    assert (
        scenes(job, quantities, "mean"),
        scenes(job, quantities, "mean", cut),
        [results.ranges(job, quantity, "mean") for quantity in quantities],
    ) == expected


def test_every_method_at_the_points_takes_those_of_the_file(monkeypatch):
    solve("bar_single_body", monkeypatch)
    job = imported("job_1", results.export("job_1", "xdmf", method="mean"))["job"]
    # nothing is projected instead
    for method in ("project", "topoints"):
        meta, _ = results.scene(job, 2, "stress_mises", method)
        assert json.loads(meta)["at"] == "point"
        assert json.loads(meta)["shift"] is True
    with pytest.raises(ValueError, match="Unknown method"):
        results.scene(job, 2, "stress_mises", "nodes")

    # a file without them: the values stay at the cells
    solve("bar_single_body", monkeypatch)
    quantities = ["strain_max", "stress_mises"]
    expected = scenes("job_1", quantities)
    job = imported("job_1", results.export("job_1", "xdmf"))["job"]
    assert scenes(job, quantities, "mean") == expected


def test_the_export_has_the_sections_and_the_units(monkeypatch, tmp_path):
    solve("plasticity_cube", monkeypatch)
    data, files = exported("job_1")
    assert json.loads(information(data).get("Value")) == {
        "sections": ["body"],
        "units": {"length": "mm", "force": "N"},
        "nodes": list(range(len(results._state["namespace"]["field"][0].values))),
        # the substeps as time, of a model without a time (#683)
        "time": "substep",
    }
    # meshio reads the file as before
    path = tmp_path / "result.xdmf"
    path.write_bytes(data)
    (tmp_path / "result.h5").write_bytes(files["result.h5"])
    with meshio.xdmf.TimeSeriesReader(path) as reader:
        points, cells = reader.read_points_cells()
        assert reader.num_steps == results.substeps("job_1")
        assert reader.read_data(0)[0] == 0


def test_a_file_without_the_information(monkeypatch):
    # e.g. of FElupe Studio 0.10: the sections by their index, as in ParaView
    solve("bar_two_materials", monkeypatch)
    data, files = exported("job_1")
    root = ET.fromstring(data)
    domain = root.find("Domain")
    domain.remove(domain.find("Information"))
    data = ET.tostring(root)
    assert information(data) is None
    description = imported("job_1", data, files=files)
    assert description["sections"] == ["Section 0", "Section 1"]
    assert description["units"] is None
    meta, _ = results.scene(description["job"], 0, "displacement")
    assert list(json.loads(meta)["sections"]) == ["Section 0", "Section 1"]


def test_a_file_with_other_nodes(monkeypatch):
    # the points of the file are those of the nodes of its information
    solve("bar_two_materials", monkeypatch)
    [(expected, surfaces)] = scenes("job_1", ["displacement"])[-1:]
    data, files = exported("job_1")
    root = ET.fromstring(data)
    element = root.find("Domain").find("Information")
    value = json.loads(element.get("Value"))
    element.set("Value", json.dumps({**value, "nodes": value["nodes"][:-1]}))
    with pytest.raises(ValueError, match="points, not one per node"):
        imported("job_1", ET.tostring(root), files=files)

    # other numbers of the nodes: the same scenes at those nodes
    element.set(
        "Value", json.dumps({**value, "nodes": [2 * n for n in value["nodes"]]})
    )
    job = imported("job_1", ET.tostring(root), files=files)["job"]
    [(meta, shown)] = scenes(job, ["displacement"])[-1:]
    assert meta["extremes"]["max"]["index"] == 2 * expected["extremes"]["max"]["index"]
    for surface, other in zip(shown, surfaces, strict=True):
        assert surface["positions"] == other["positions"]
        assert surface["values"] == other["values"]
        nodes = np.frombuffer(other["nodes"], "<i4")
        doubled = np.where(nodes >= 0, 2 * nodes, -1).astype("<i4")
        assert surface["nodes"] == doubled.tobytes()


def test_the_results_of_a_file_replace_those_of_the_run(monkeypatch):
    solve("bar_two_materials", monkeypatch)
    data = results.export("job_1", "xdmf")
    job = imported("job_1", data)["job"]
    # no results of the run any more, and none of other jobs
    assert results.substeps("job_1") == 0
    with pytest.raises(KeyError):
        results.scene("job_1", 0, "displacement")
    with pytest.raises(KeyError):
        results.export("job_1", "vtu")
    assert json.loads(results.ranges("job_1", "displacement"))["range"] == []
    with pytest.raises(IndexError, match="has 6 substeps"):
        results.scene(job, 6, "displacement")
    meta, _ = results.scene(job, 5, "displacement")
    assert json.loads(meta)["points"] == []
    # a quantity that the file does not have
    with pytest.raises(KeyError, match="no Equivalent Plastic Strain"):
        results.scene(job, 5, "plastic_strain")

    # a new run replaces them
    solve("bar_two_materials", monkeypatch)
    assert results.substeps("job_1") == 6
    assert results._source().substeps(job) == 0


@pytest.mark.parametrize(
    "data, message",
    [
        (b"not a file of results", "is not an XDMF time series"),
        (b'<?xml version="1.0"?><VTKFile/>', "is not an XDMF time series"),
    ],
)
def test_files_that_are_not_results(data, message, monkeypatch):
    solve("bar_two_materials", monkeypatch)
    with pytest.raises(ValueError, match=message):
        resultfile.load("other.xdmf", data)
    # the results of the run stay
    assert results.substeps("job_1") == 6


def test_a_zip_archive_of_the_export(monkeypatch):
    """The export of a job, the XDMF file and the HDF5 file of its data in a ZIP
    archive (#659), imported as it is: the job is the name of the archive."""
    solve("bar_two_materials", monkeypatch)
    data = results.export("job_1", "xdmf", name="bar-job_1")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        assert sorted(archive.namelist()) == ["bar-job_1.h5", "bar-job_1.xdmf"]
    expected = scenes("job_1", ["stress_mises"])
    description = imported("job_1", data, "bar-job_1.xdmf.zip")
    assert description["file"] == "bar-job_1.xdmf.zip"
    assert description["job"] == "bar-job_1"
    assert description["sections"] == ["hard_body", "soft_body"]
    assert scenes("bar-job_1", ["stress_mises"]) == expected


@pytest.mark.parametrize(
    "members, message",
    [
        ({"a.h5": b"HDF"}, "other.zip has no XDMF files, not one."),
        ({"a.xdmf": b"<Xdmf/>", "b.xdmf": b"<Xdmf/>"}, "has 2 XDMF files"),
    ],
)
def test_zip_archives_without_one_xdmf_file(members, message):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data in members.items():
            archive.writestr(name, data)
    with pytest.raises(ValueError, match=message):
        resultfile.read("other.zip", buffer.getvalue())


def test_time_series_without_results(tmp_path):
    points = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1.0]])
    cells = [("tetra", np.array([[0, 1, 2, 3]]))]
    path = tmp_path / "mesh.xdmf"
    with meshio.xdmf.TimeSeriesWriter(path, data_format="XML") as writer:
        writer.write_points_cells(points, cells)
    with pytest.raises(ValueError, match="has no time steps"):
        resultfile.load("mesh.xdmf", path.read_bytes())
    with meshio.xdmf.TimeSeriesWriter(path, data_format="XML") as writer:
        writer.write_points_cells(points, cells)
        writer.write_data(0.0, {}, {"Section": [np.zeros(1)]})
    with pytest.raises(ValueError, match="mesh.xdmf has no results"):
        resultfile.load("mesh.xdmf", path.read_bytes())


def felupe_job(path, mesh, region, dim=3, data_format="HDF"):
    """Write the results of a job of FElupe with its XDMFWriterPlugin (#659): with
    the data in an HDF5 file next to the file (its default), or in the file."""
    import functools

    import felupe as fem

    field = fem.FieldContainer([fem.Field(region, dim=dim)])
    bounds = fem.dof.uniaxial(field, clamped=True)
    solid = fem.SolidBody(fem.NeoHooke(mu=1, bulk=2), field)
    move = fem.math.linsteps([0, 0.3], num=3)
    step = fem.Step(items=[solid], ramp={bounds["move"]: move}, boundaries=bounds)
    writer = meshio.xdmf.TimeSeriesWriter
    meshio.xdmf.TimeSeriesWriter = functools.partial(writer, data_format=data_format)
    # meshio writes the HDF5 file into the current folder
    folder = os.getcwd()
    os.chdir(path.parent)
    try:
        fem.Job([step]).evaluate(filename=path.name, verbose=0)
    finally:
        meshio.xdmf.TimeSeriesWriter = writer
        os.chdir(folder)
    return field


def felupe_meshes():
    import felupe as fem

    hexahedrons = fem.Cube(n=3)
    tetra10 = fem.Cube(n=3).triangulate().add_midpoints_edges()
    quads = fem.Rectangle(n=3)
    return {
        "hexahedron": (hexahedrons, fem.RegionHexahedron(hexahedrons), 3),
        "tetra10": (tetra10, fem.RegionQuadraticTetra(tetra10), 3),
        "quad": (quads, fem.RegionQuad(quads), 2),
    }


@pytest.mark.parametrize("cells", ["hexahedron", "tetra10", "quad"])
def test_a_file_of_felupe(cells, tmp_path):
    """A file of the XDMFWriterPlugin of FElupe (#659): a section of its cells, the
    displacements and the principal values of the strains, its data in HDF5."""
    import felupe as fem

    mesh, region, dim = felupe_meshes()[cells]
    path = tmp_path / "result.xdmf"
    field = felupe_job(path, mesh, region, dim)
    data = path.read_bytes()
    files = {"result.h5": (tmp_path / "result.h5").read_bytes()}
    description = json.loads(resultfile.load("result.xdmf", data, files))
    planar = dim == 2
    # with the engineering shear strains (#720)
    strains = ["11", "22", "γ12"] if planar else "11 22 33 γ12 γ23 γ13".split()
    tensor = resultfile.TENSOR_2D if planar else resultfile.TENSOR
    assert description == {
        "file": "result.xdmf",
        "job": "result",
        "substeps": 4,
        "sections": ["Section 0"],
        "planar": planar,
        "units": None,
        "quantities": ["displacement", "displacement_x", "displacement_y"]
        + ([] if planar else ["displacement_z"])
        + ["strain_max"]
        + ([] if planar else ["strain_mid"])
        + ["strain_min"]
        # its further data (#659): the logarithmic strain (Voigt) and the
        # deformation gradient at the cells
        + [f"data:Logarithmic Strain:{c}" for c in strains]
        + [f"data:Deformation Gradient:{c}" for c in tensor],
    }
    source = results._source()
    assert source.mesh("Section 0")[2] == mesh.cell_type
    # the last substep is that of the field
    u = source.displacement("Section 0")
    np.testing.assert_allclose(u[:, :dim], field[0].values, atol=1e-12)
    strain = source.data("strain", "Section 0")
    principal = fem_principal(field)
    np.testing.assert_allclose(strain[:, 0], principal[:, 0], atol=1e-10)
    np.testing.assert_allclose(strain[:, 2], principal[:, -1], atol=1e-10)
    assert np.isnan(strain[:, 1]).all() == planar
    # the further data as in the file: γ is twice the component of the tensor
    shear = 2 * fem.math.strain(field)[0, 1].mean(axis=0)
    meta, _ = results.scene("result", 3, "data:Logarithmic Strain:γ12", "cells", None)
    meta = json.loads(meta)
    assert meta["label"] == "Logarithmic Strain γ12"
    assert meta["range"] == pytest.approx([shear.min(), shear.max()], abs=1e-6)
    # and the deformation gradient row by row
    F = field.extract()[0].mean(-2)
    gradient = source.data("data:Deformation Gradient", "Section 0")
    np.testing.assert_allclose(gradient, F.reshape(dim * dim, -1).T, atol=1e-12)
    meta, _ = results.scene("result", 3, "data:Deformation Gradient:12", "mean", None)
    meta = json.loads(meta)
    assert meta["label"] == "Deformation Gradient 12" and meta["at"] == "cell"
    assert "method" not in meta
    assert meta["range"] == pytest.approx([F[0, 1].min(), F[0, 1].max()], abs=1e-6)
    # its scenes
    for quantity in description["quantities"]:
        for substep in range(4):
            meta, surfaces = results.scene("result", substep, quantity, "cells", None)
            assert surfaces


def fem_principal(field):
    """The principal values of the logarithmic strains of FElupe, the means of the
    quadrature points of every cell."""
    import felupe as fem

    return fem.math.eigvalsh(fem.math.strain(field)).mean(axis=-2)[::-1].T


def test_a_file_of_felupe_with_its_data_inside(tmp_path):
    """The data of a file of FElupe in the file (XML), without h5py."""
    mesh, region, dim = felupe_meshes()["hexahedron"]
    path = tmp_path / "result.xdmf"
    felupe_job(path, mesh, region, dim, data_format="XML")
    description = json.loads(resultfile.load("result.xdmf", path.read_bytes()))
    assert description["sections"] == ["Section 0"]
    assert description["substeps"] == 4


def test_the_files_of_the_data_of_a_file(tmp_path, monkeypatch):
    mesh, region, dim = felupe_meshes()["hexahedron"]
    path = tmp_path / "result.xdmf"
    felupe_job(path, mesh, region, dim)
    data = path.read_bytes()
    h5 = (tmp_path / "result.h5").read_bytes()
    # without them: which ones to choose with it
    message = "result.xdmf keeps its data in result.h5: choose it together with"
    with pytest.raises(ValueError, match=message):
        resultfile.read("result.xdmf", data)
    with pytest.raises(ValueError, match=message):
        resultfile.read("result.xdmf", data, {"other.h5": h5})
    # by their names, of any folder
    assert resultfile.read("result.xdmf", data, {"a/b/result.h5": h5}).steps
    # other data
    with pytest.raises(ValueError, match="The data of result.xdmf are not in result"):
        resultfile.read("result.xdmf", data, {"result.h5": b"no HDF5"})
    # without h5py
    monkeypatch.setitem(__import__("sys").modules, "h5py", None)
    with pytest.raises(ValueError, match="needs the Python package h5py, a dependency"):
        resultfile.read("result.xdmf", data, {"result.h5": h5})


@pytest.mark.parametrize(
    "columns, at, planar, expected",
    [
        (1, "point", False, [(None, 0)]),
        (3, "point", False, [("magnitude", None), ("x", 0), ("y", 1), ("z", 2)]),
        (3, "cell", False, [("magnitude", None), ("x", 0), ("y", 1), ("z", 2)]),
        (3, "point", True, [("magnitude", None), ("x", 0), ("y", 1)]),
        (2, "cell", True, [("magnitude", None), ("x", 0), ("y", 1)]),
        (3, "cell", True, list(zip(resultfile.VOIGT_2D, range(3), strict=True))),
        (4, "cell", True, list(zip(resultfile.TENSOR_2D, range(4), strict=True))),
        (6, "cell", False, list(zip(resultfile.VOIGT, range(6), strict=True))),
        (9, "point", False, list(zip(resultfile.TENSOR, range(9), strict=True))),
        (5, "cell", False, [(str(i), i) for i in range(5)]),
    ],
)
def test_the_components_of_further_data(columns, at, planar, expected):
    assert resultfile.components(columns, at, planar) == expected


def test_the_labels_of_further_data():
    assert resultfile.data_label("data:Damage") == "Damage"
    assert resultfile.data_label("data:Velocity:magnitude") == "Velocity (magnitude)"
    assert resultfile.data_label("data:Deformation Gradient:12") == (
        "Deformation Gradient 12"
    )
    assert resultfile.data_label("data:a:b:c") == "a:b c"


def test_further_data_of_a_file(tmp_path):
    """Further point and cell data of a file, e.g. a damage (#659): quantities of
    the file with the values of the file, at the points or at the cells."""
    points = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1.0]])
    cells = [("tetra", np.array([[0, 1, 2, 3]]))]
    path = tmp_path / "damage.xdmf"
    with meshio.xdmf.TimeSeriesWriter(path, data_format="XML") as writer:
        writer.write_points_cells(points, cells)
        for k in range(2):
            writer.write_data(
                float(k),
                {
                    "Displacement": 0.1 * k * points,
                    "Damage": np.array([0, 0.1, 0.2, 0.3]) * k,
                    "Velocity": points * k,
                },
                {"Damage": [np.array([0.5 * k])], "Section": [np.zeros(1)]},
            )
    description = json.loads(resultfile.load("damage.xdmf", path.read_bytes()))
    further = [q for q in description["quantities"] if q.startswith("data:")]
    assert further == [
        "data:Damage",
        *("data:Velocity:magnitude", "data:Velocity:x"),
        *("data:Velocity:y", "data:Velocity:z"),
        "data:Damage (cells)",
    ]
    # at the points: interpolated over the surface
    meta, surfaces = results.scene("damage", 1, "data:Damage", "cells", None)
    meta = json.loads(meta)
    assert meta["label"] == "Damage" and meta["at"] == "point"
    assert meta["range"] == pytest.approx([0, 0.3])
    assert meta["extremes"]["max"]["index"] == 3
    # the magnitude of a vector
    meta, _ = results.scene("damage", 1, "data:Velocity:magnitude", "cells", None)
    assert json.loads(meta)["range"] == pytest.approx([0, 1])
    # at the cells, whatever the method
    meta, surfaces = results.scene("damage", 1, "data:Damage (cells)", "mean", None)
    meta = json.loads(meta)
    assert meta["at"] == "cell" and meta["range"] == pytest.approx([0.5, 0.5])
    ranges = json.loads(results.ranges("damage", "data:Damage (cells)", "mean"))
    assert ranges["range"] == [[0, 0], [0.5, 0.5]]
    # not a quantity of a run
    with pytest.raises(KeyError):
        results.QUANTITIES["data:Damage"]


def test_a_section_per_block_of_cells(tmp_path):
    """A file without the cell data ``Section`` and ``Displacement``, of two cell
    types: a section per block, no displacements."""
    points = np.array(
        [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [0, 1, 1.0]]
    )
    cells = [
        ("tetra", np.array([[0, 1, 3, 4]])),
        ("wedge", np.array([[1, 2, 3, 4, 5, 5]])),
    ]
    strain = [np.array([[3, 2, 1.0]]), np.array([[6, 5, 4.0]])]
    path = tmp_path / "blocks.xdmf"
    with meshio.xdmf.TimeSeriesWriter(path, data_format="XML") as writer:
        writer.write_points_cells(points, cells)
        name = "Principal Values of Logarithmic Strain"
        writer.write_data(0.0, {}, {name: strain})
    description = json.loads(resultfile.load("blocks.xdmf", path.read_bytes()))
    assert description["sections"] == ["Section 0", "Section 1"]
    assert description["quantities"] == ["strain_max", "strain_mid", "strain_min"]
    source = results._source()
    assert source.mesh("Section 1")[2] == "wedge"
    np.testing.assert_array_equal(source.data("strain", "Section 1"), strain[1])
    np.testing.assert_array_equal(source.displacement("Section 0"), 0)
    meta, surfaces = results.scene("blocks", 0, "strain_max", "cells", None)
    assert {surface["name"] for surface in surfaces} >= {"Section 0", "Section 1"}
