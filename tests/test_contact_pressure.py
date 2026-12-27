"""The contact pressure at the points (#719): the normal contact force per deformed
area, from the contact forces of any contact."""

import json
from pathlib import Path

import felupe as fem
import meshio
import numpy as np
import pytest

from felupe_studio import resultfile, results
from felupe_studio.contactpressure import Surface, pressure
from felupe_studio.runner import run

GOLDEN = Path(__file__).parent / "golden"

REGIONS = {
    "hexahedron": fem.RegionHexahedron,
    "hexahedron20": fem.RegionQuadraticHexahedron,
    "hexahedron27": fem.RegionTriQuadraticHexahedron,
    "tetra": fem.RegionTetra,
    "tetra10": fem.RegionQuadraticTetra,
    "tetra5": fem.RegionTetraMINI,
    "quad": fem.RegionQuad,
    "quad8": fem.RegionQuadraticQuad,
    "quad9": fem.RegionBiQuadraticQuad,
    "triangle": fem.RegionTriangle,
    "triangle6": fem.RegionQuadraticTriangle,
    "triangle4": fem.RegionTriangleMINI,
}


def mesh_of(cell_type):
    """A unit cube or a unit square of a cell type."""
    solid = cell_type.startswith(("hexahedron", "tetra"))
    mesh = fem.Cube(n=4) if solid else fem.Rectangle(n=4)
    if cell_type.startswith(("tetra", "triangle")):
        mesh = mesh.triangulate()
    if cell_type == "tetra5":
        return fem.mesh.add_midpoints_volumes(mesh, cell_type_new="tetra5")
    if cell_type == "triangle4":
        return fem.mesh.add_midpoints_faces(mesh, cell_type_new="triangle4")
    if cell_type not in ("hexahedron", "tetra", "quad", "triangle"):
        mesh = mesh.add_midpoints_edges()
    if cell_type in ("hexahedron27", "quad9"):
        mesh = mesh.add_midpoints_faces()
    return mesh.add_midpoints_volumes() if cell_type == "hexahedron27" else mesh


def pressed(cell_type, Field=None, fold=0):
    """The deformed points of a body with a side x = 1, the mask of the points of the
    side, the surface of the body and the forces of a pressure of 2 on its side,
    whose adjacent sides may be folded towards it."""
    mesh = mesh_of(cell_type)
    region = REGIONS[cell_type](mesh)
    Field = Field or (fem.Field if mesh.dim == 3 else fem.FieldPlaneStrain)
    field = fem.FieldContainer([Field(region, dim=mesh.dim)])
    # stretched and sheared: the side is larger than the undeformed one and tilted
    X = mesh.points
    field[0].values[:, 0] = -0.2 * X[:, 0] + 0.1 * X[:, 1]
    field[0].values[:, 1] = (0.3 + fold * (1 - X[:, 0])) * X[:, 1]
    side = np.isclose(X[:, 0], 1)
    boundary = results.contactpressure.BOUNDARY_REGIONS[cell_type](
        mesh, mask=side, **({"ensure_3d": True} if mesh.dim == 2 else {})
    )
    face = fem.FieldContainer([Field(boundary, dim=mesh.dim)])
    face.link(field)
    load = fem.SolidBodyPressure(face, pressure=2.0)
    # the force of a contact is the one of the body, opposite to the external force
    forces = -load.assemble.vector().toarray().reshape(X.shape)
    return X + field[0].values, side, Surface(field[0]), forces


@pytest.mark.parametrize(
    "cell_type, Field",
    [(cell_type, None) for cell_type in REGIONS]
    + [(t, fem.FieldAxisymmetric) for t in REGIONS if t.startswith(("quad", "tri"))],
)
def test_the_pressure_of_a_uniformly_pressed_side(cell_type, Field):
    # of the forces of a pressure on the deformed side, at its edges too, where the
    # forces also belong to points of the sides of the body
    x, side, surface, forces = pressed(cell_type, Field)
    values = pressure(forces, x, [surface])
    np.testing.assert_allclose(values[side], 2, rtol=1e-6)
    assert not values[~side].any()


@pytest.mark.parametrize("cell_type", ["hexahedron", "tetra10"])
def test_neither_friction_nor_a_folded_side_change_the_pressure(cell_type):
    # e.g. of a rubber block which bulges and slides on a plate
    x, side, surface, forces = pressed(cell_type, fold=0.8)
    # the tangent of the deformed side in the xy-plane, and forces of a friction of 0.3
    tangent = np.array([0.1, 1.3, 0]) / np.hypot(0.1, 1.3)
    friction = 0.3 * np.linalg.norm(forces, axis=1)[:, None] * tangent
    values = pressure(forces + friction, x, [surface])
    np.testing.assert_allclose(values[side], 2, rtol=1e-6)
    assert not values[~side].any()


def solve(case, monkeypatch):
    """Run the jobs of a golden case and return the contact pressure of the last
    substep, and the points of the model."""
    folder = GOLDEN / case
    monkeypatch.chdir(folder)
    run(json.loads((folder / "commands.json").read_text(encoding="utf-8")))
    points = results._state["namespace"]["field"].region.mesh.points
    return results._state["contactdata"]["job_1"][-1]["pressure"], points


@pytest.mark.parametrize(
    "case, axis", [("block_contact_plane", 2), ("cylinder_contact_axisymmetric", 0)]
)
def test_the_pressure_of_a_rigid_surface_is_the_stress(case, axis, monkeypatch):
    # a uniformly compressed block: the pressure is the normal Cauchy stress
    values, points = solve(case, monkeypatch)
    namespace = results._state["namespace"]
    stress = namespace["solid_body"].evaluate.cauchy_stress()[axis, axis]
    mesh = namespace["field_body"][0].region.mesh
    top = np.isclose(points[:, axis], mesh.points[mesh.cells, axis].max())
    top &= np.isin(np.arange(len(points)), mesh.cells)
    np.testing.assert_allclose(values[top], -stress.mean(), rtol=1e-2)
    assert not values[~top].any()


@pytest.mark.parametrize(
    "case", ["blocks_contact_bodies", "blocks_contact_bodies_nitsche"]
)
def test_the_pressure_of_both_bodies_of_a_contact(case, monkeypatch):
    # a rubber block pressed on a larger steel plate, by both methods
    values, points = solve(case, monkeypatch)
    field = results._state["namespace"]["field"]
    block = np.isclose(points[:, 0], 1)
    plate = np.isclose(points[:, 0], 0.98)
    assert np.all(values[block] > 0) and not values[~(block | plate)].any()
    # the resultant force of the block by its deformed area
    x = points + field[0].values
    area = np.prod(np.ptp(x[block], axis=0)[1:])
    forces = results._forces(results._contacts()[0], field)
    mean = forces[block, 0].sum() / area
    assert values[block].min() < abs(mean) < values[block].max()
    # the plate under the middle of the block has the pressure of the block
    middle = np.isclose(points[:, 1:], 0.5).all(axis=1) & plate
    inside = block & (np.abs(points[:, 1:] - 0.5) < 0.2).all(axis=1)
    np.testing.assert_allclose(values[middle], values[inside].mean(), rtol=0.1)


def test_the_scene_the_ranges_the_export_and_the_import(monkeypatch, tmp_path):
    solve("block_contact_cylinder", monkeypatch)
    count = results.substeps("job_1")

    def scenes(job):
        return [results.scene(job, i, "contact_pressure", "mean") for i in range(count)]

    expected = scenes("job_1")
    meta = json.loads(expected[-1][0])
    assert meta["label"] == "Contact pressure" and meta["at"] == "point"
    assert "method" not in meta and meta["range"][0] == 0
    ranges = json.loads(results.ranges("job_1", "contact_pressure"))
    assert ranges["range"] == [json.loads(m)["range"] for m, _ in expected]
    # the pressure increases with the indentation
    assert np.all(np.diff([high for _, high in ranges["range"]]) > 0)

    path = tmp_path / "result.vtu"
    path.write_bytes(results.export("job_1", "vtu"))
    exported = meshio.read(path).point_data["Contact Pressure"]
    assert exported.max() == pytest.approx(meta["range"][1])

    files = results.export_files("job_1", "xdmf")
    description = json.loads(
        resultfile.load(
            "a.xdmf", files["result.xdmf"], {"result.h5": files["result.h5"]}
        )
    )
    assert "contact_pressure" in description["quantities"]
    for (_, shown), (_, surfaces) in zip(
        scenes(description["job"]), expected, strict=True
    ):
        assert [s["values"] for s in shown] == [s["values"] for s in surfaces]
