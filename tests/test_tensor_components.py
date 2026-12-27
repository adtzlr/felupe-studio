"""The components of the strain and the stress tensors (#720): the shear components
of the strain are the engineering ones, the strain is along the material axes and the
stress along the fixed axes."""

import json
from pathlib import Path

import felupe as fem
import numpy as np
import pytest

from felupe_studio import results
from felupe_studio.runner import LAST, run

GOLDEN = Path(__file__).parent / "golden"
SECTION = "hard_body"


def solve(case, monkeypatch):
    monkeypatch.chdir(GOLDEN / case)
    run(json.loads((GOLDEN / case / "commands.json").read_text(encoding="utf-8")))
    return LAST


@pytest.fixture
def deformed(monkeypatch):
    """Deform a body homogeneously and return the components of its strain and its
    stress, the same ones everywhere, and its stress of FElupe."""
    namespace = solve("bar_two_materials", monkeypatch)
    field, solid = namespace[f"field_{SECTION}"], namespace[f"solid_{SECTION}"]

    def deform(F, method):
        points = field.region.mesh.points
        field[0].values[:] = points @ (np.array(F) - np.eye(3)).T
        components = []
        for kind in ("strain_tensor", "stress_tensor"):
            data = results._data(kind, SECTION, method)
            data = (
                data[np.unique(field.region.mesh.cells)] if method != "cells" else data
            )
            np.testing.assert_allclose(data, data[:1].repeat(len(data), 0), atol=1e-8)
            components.append(dict(zip(results.COMPONENTS, data[0], strict=True)))
        stress = solid.evaluate.cauchy_stress(field)[..., 0, 0]
        return *components, stress

    return deform


@pytest.mark.parametrize("method", results.METHODS)
def test_the_shear_strain_is_the_engineering_one(deformed, method):
    strain, stress, expected = deformed([[1, 0.2, 0], [0, 1, 0], [0, 0, 1]], method)
    # γ = 2 ε, like FElupe in Voigt notation; 0.0993 is the component of the tensor
    assert strain["12"] == pytest.approx(0.1987, abs=1e-4)
    assert strain["22"] == pytest.approx(-strain["11"]) == pytest.approx(0.0099, 1e-2)
    for i, j in np.ndindex(3, 3):
        name = "".join(sorted("123"[i] + "123"[j]))
        assert stress[name] == pytest.approx(expected[i, j], abs=1e-8)


@pytest.mark.parametrize("method", results.METHODS)
def test_the_strain_is_material_and_the_stress_spatial(deformed, method):
    # stretched along x by 1.5, then turned by 90° about z
    turn = np.array([[0, -1, 0], [1, 0, 0], [0, 0, 1]])
    strain, stress, _ = deformed(turn @ np.diag([1.5, 0.9, 0.9]), method)
    assert strain["11"] == pytest.approx(np.log(1.5))
    assert strain["22"] == pytest.approx(np.log(0.9))
    assert stress["22"] > stress["11"] + 0.1
    assert stress["11"] == pytest.approx(stress["33"])


@pytest.mark.parametrize("case", ["plate_plane_strain", "cylinder_axisymmetric"])
def test_the_components_of_a_2d_model(case, monkeypatch):
    namespace = solve(case, monkeypatch)
    job, section = next(iter(results._state["records"])), results._state["sections"][0]
    field = namespace[f"field_{section}"]
    last = results.substeps(job) - 1
    for name in ("strain_23", "strain_13", "stress_23", "stress_13"):
        assert json.loads(results.scene(job, last, name)[0])["range"] == [0, 0]
    expected = fem.math.strain(field)[2, 2].mean(axis=0)
    meta = json.loads(results.scene(job, last, "strain_33")[0])
    assert meta["label"] == "Logarithmic strain 33 (material)"
    assert meta["range"] == pytest.approx([expected.min(), expected.max()], abs=1e-9)
