"""The choice of the data of an export (#720): the tensors of the strain and of the
stress only if they are chosen, and the import of them."""

import json
from pathlib import Path

import meshio
import numpy as np
import pytest

from felupe_studio import resultfile, results
from felupe_studio.runner import run

GOLDEN = Path(__file__).parent / "golden"
TENSORS = ["strain_tensor", "stress_tensor"]
PRINCIPAL = {
    "strain_tensor": "Principal Values of Logarithmic Strain",
    "stress_tensor": "Principal Values of Cauchy Stress",
}


def solve(case, monkeypatch):
    monkeypatch.chdir(GOLDEN / case)
    run(json.loads((GOLDEN / case / "commands.json").read_text(encoding="utf-8")))


def exported(tmp_path, **kwargs):
    path = tmp_path / "result.vtu"
    path.write_bytes(results.export("job_1", "vtu", **kwargs))
    return meshio.read(path)


def test_the_tensors_are_optional(monkeypatch, tmp_path):
    solve("block_contact_plane", monkeypatch)
    mesh = exported(tmp_path)
    assert set(mesh.cell_data) == {*results.EXPORTED, "Section"}
    contact = {"Contact Status", "Contact Pressure"}
    assert set(mesh.point_data) == {"Displacement", *contact}

    mesh = exported(tmp_path, data=["pressure", "strain_tensor"])
    assert set(mesh.cell_data) == {"Logarithmic Strain Tensor", "Section"}
    assert set(mesh.point_data) == {"Displacement", "Contact Pressure"}

    # nothing but the displacements, and data that the model does not have
    mesh = exported(tmp_path, data=["plastic"])
    assert set(mesh.cell_data) == {"Section"}
    assert set(mesh.point_data) == {"Displacement"}
    with pytest.raises(ValueError, match="Unknown data 'strains'"):
        results.export("job_1", "vtu", data=["strains"])


def test_the_exported_tensors_have_the_principal_values(monkeypatch, tmp_path):
    solve("bar_two_materials", monkeypatch)
    # at the points, the principal values are those of the tensor at a point; those of
    # a tensor with the engineering shear strains γ would be wrong
    data = [*TENSORS, "strain", "stress"]
    points = exported(tmp_path, method="mean", data=data).point_data
    for kind, principal in PRINCIPAL.items():
        tensors = points[results.EXPORT_NAMES[kind]].reshape(-1, 3, 3)
        assert np.abs(tensors[:, 0, 1]).max() > 1e-3
        np.testing.assert_allclose(tensors, tensors.transpose(0, 2, 1))
        values = np.linalg.eigvalsh(tensors)[:, ::-1]
        np.testing.assert_allclose(values, points[principal], atol=1e-7)


@pytest.mark.parametrize("method", ["cells", "mean"])
@pytest.mark.parametrize("case", ["bar_two_materials", "plate_plane_strain"])
def test_a_file_shows_the_components_of_its_run(case, method, monkeypatch):
    solve(case, monkeypatch)
    planar = case.startswith("plate")
    names = [c for c in results.COMPONENTS if not (planar and c in ("23", "13"))]
    quantities = [f"{kind}_{name}" for kind in ("strain", "stress") for name in names]

    def shown(job):
        # the same labels, ranges and extremes, up to the round-off of the file
        for quantity in quantities:
            meta = json.loads(results.scene(job, 3, quantity, method)[0])
            yield meta["label"], meta["at"], pytest.approx(meta["range"], abs=1e-9)

    expected = list(shown("job_1"))
    data = results.export("job_1", "xdmf", method=method, data=TENSORS)
    description = json.loads(resultfile.load("model-job_1.xdmf", data))
    assert description["quantities"][-len(quantities) :] == quantities
    assert not {"strain_max", "stress_mises"} & set(description["quantities"])
    for new, old in zip(shown(description["job"]), expected, strict=True):
        assert new[:2] == old[:2] and new[2].expected == old[2]
