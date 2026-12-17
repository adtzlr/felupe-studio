"""The fit of the parameters of a material on measurements (#646, ADR 0029)."""

import felupe as fem
import numpy as np
import pytest

from felupe_studio.curves import umat
from felupe_studio.fit import defaults, fit, fitted_material, hold, keys, observed

TRUE = {
    "command": "material.add",
    "name": "rubber",
    "model": "NeoHooke",
    "parameters": {"mu": 1.0},
}


def measure(material, load_case, stretch, name=None, incompressible=True):
    """The command of a measurement of a CSV file of the curve of a material, in
    the current directory: a German export of the stretch and the stress."""
    View = fem.ViewMaterialIncompressible if incompressible else fem.ViewMaterial
    cases = {"ux": None, "ps": None, "bx": None, load_case: np.asarray(stretch)}
    _, stress, _ = View(umat(material), **cases).evaluate()[0]
    name = name or load_case
    rows = [f"{a:.6f};{b:.6f}" for a, b in zip(stretch, stress, strict=True)]
    text = "Streckung;Spannung\n" + "\n".join(rows).replace(".", ",")
    with open(f"{name}.csv", "w", encoding="utf-8") as file:
        file.write(text)
    return {
        "command": "measurement.import",
        "name": name,
        "file": f"{name}.csv",
        "load_case": load_case,
        "x_column": 1,
        "x_quantity": "stretch",
        "y_column": 2,
        "y_quantity": "stress",
    }


@pytest.fixture(autouse=True)
def folder(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


def test_the_parameters_of_a_fit():
    mullins = {**TRUE, "parameters": {"mu": 1.0, "bulk": 50}}
    mullins["mullins"] = {"r": 3, "m": 1, "beta": 0.1}
    assert keys(mullins) == ["mu", "bulk", "mullins.r", "mullins.m", "mullins.beta"]
    # the compressibility and the Mullins effect are held by default
    assert defaults(mullins) == ["mu"]
    compressible = {
        **TRUE,
        "model": "NeoHookeCompressible",
        "parameters": {"mu": 1.0, "lmbda": 50},
    }
    assert defaults(compressible) == ["mu"]


def test_held_parameters_are_not_keyword_arguments():
    # a function of tensortrax by functools.partial
    material = {
        **TRUE,
        "model": "MooneyRivlin",
        "parameters": {"C10": 0.4, "C01": 0.1, "bulk": 50},
    }
    held = hold(umat(material), {"C10"})
    assert held.kwargs == {"C10": 0.4}
    # a volumetric part of a composite, the Mullins effect by a nested partial
    with_mullins = {**material, "mullins": {"r": 3, "m": 1, "beta": 0.1}}
    held = hold(umat(with_mullins), {"C01", "m"})
    assert held.kwargs == {"m": 1, "C01": 0.1}
    # a class
    held = hold(umat({**TRUE, "parameters": {"mu": 1.0, "bulk": 50}}), {"bulk"})
    assert held.kwargs == {"bulk": 50}

    # the held material is the same
    def force(material):
        view = fem.ViewMaterial(material, ux=np.linspace(1, 2, 5), ps=None, bx=None)
        return view.evaluate()[0][1]

    before = force(umat(with_mullins))
    after = force(hold(umat(with_mullins), {"C01", "m"}))
    assert np.allclose(before, after)


def test_a_fit_finds_the_parameters_of_its_measurements():
    ux = measure(TRUE, "ux", np.linspace(0.8, 3.0, 30))
    bx = measure(TRUE, "bx", np.linspace(1.0, 1.8, 15))
    start = {**TRUE, "parameters": {"mu": 0.3}}
    result = fit(start, [ux, bx])
    assert result["values"]["mu"] == pytest.approx(1.0, rel=1e-4)
    assert result["std"]["mu"] < 1e-3 and result["rms"] < 1e-4
    assert result["points"] == {"ux": 30, "bx": 15}
    assert result["success"] is True
    # relative residuals
    result = fit(start, [ux], relative=True)
    assert result["relative"] is True
    assert result["values"]["mu"] == pytest.approx(1.0, rel=1e-4)


def test_held_parameters_keep_their_values():
    true = {**TRUE, "model": "Yeoh", "parameters": {"C10": 0.5, "C20": -0.01}}
    true["parameters"]["C30"] = 0.002
    ux = measure(true, "ux", np.linspace(0.8, 3.0, 30))
    # C30 is held at a wrong value: the others compensate
    start = {**true, "parameters": {"C10": 0.3, "C20": 0.0, "C30": 0.0}}
    result = fit(start, [ux], fitted=["C10", "C20"])
    assert set(result["values"]) == {"C10", "C20"}
    assert result["values"]["C10"] != pytest.approx(0.5, rel=1e-3)
    # a list parameter of Ogden as a whole
    ogden = {
        **TRUE,
        "model": "Ogden",
        "parameters": {"mu": [1, 0.2], "alpha": [1.3, 5]},
    }
    ux = measure(ogden, "ux", np.linspace(0.8, 3.0, 30), name="ogden")
    start = {**ogden, "parameters": {"mu": [0.5, 0.5], "alpha": [1.3, 5]}}
    result = fit(start, [ux], fitted=["mu"])
    assert np.allclose(result["values"]["mu"], [1, 0.2], rtol=1e-3)
    assert len(result["std"]["mu"]) == 2
    fitted = fitted_material(start, result["values"])
    assert fitted["parameters"]["alpha"] == [1.3, 5]


def test_a_held_bulk_modulus_is_fitted_compressible():
    true = {**TRUE, "parameters": {"mu": 1.0, "bulk": 5.0}}
    ux = measure(true, "ux", np.linspace(0.8, 2.5, 30), incompressible=False)
    start = {**TRUE, "parameters": {"mu": 0.4, "bulk": 5.0}}
    result = fit(start, [ux])
    assert set(result["values"]) == {"mu"}
    assert result["values"]["mu"] == pytest.approx(1.0, rel=1e-4)


def test_cyclic_measurements():
    # a test of a material with the Mullins effect, loaded in cycles
    true = {**TRUE, "mullins": {"r": 3, "m": 1, "beta": 0.1}}
    cycles = fem.math.linsteps([1, 2, 1, 3, 1], [10, 10, 15, 15])
    ux = measure(true, "ux", cycles)
    # with the Mullins effect on the whole path
    start = {
        **true,
        "parameters": {"mu": 0.5},
        "mullins": {"r": 3, "m": 2, "beta": 0.1},
    }
    result = fit(start, [ux], fitted=["mu", "mullins.m"])
    assert result["values"]["mu"] == pytest.approx(1.0, rel=1e-3)
    assert result["values"]["mullins.m"] == pytest.approx(1.0, rel=1e-3)
    assert result["points"] == {"ux": 51}
    # without it on the loading branches only
    result = fit({**TRUE, "parameters": {"mu": 0.5}}, [ux])
    assert result["points"] == {"ux": 26}
    stretch, _ = observed([ux])["ux"]
    assert np.all(np.diff(stretch[stretch >= 1]) != 0)


def test_errors_of_a_fit():
    ux = measure(TRUE, "ux", np.linspace(0.8, 3.0, 10))
    with pytest.raises(ValueError, match="at least one parameter"):
        fit(TRUE, [ux], fitted=[])
    with pytest.raises(ValueError, match="no parameter C10"):
        fit(TRUE, [ux], fitted=["C10"])
    with pytest.raises(ValueError, match="at least one measurement"):
        fit(TRUE, [])
    linear = {**TRUE, "model": "LinearElastic", "parameters": {"E": 1, "nu": 0.3}}
    with pytest.raises(ValueError, match="cannot be fitted"):
        fit(linear, [ux])
    # a time-dependent material, the measurements have no times (#683)
    viscoelastic = {**TRUE, "model": "FiniteStrainViscoelastic"}
    viscoelastic["parameters"] = {"mu": 1.0, "eta": 1.0}
    with pytest.raises(ValueError, match="that is not time-dependent can"):
        fit(viscoelastic, [ux], fitted=["mu"])
    wrong = {**ux, "y_column": 3}
    with pytest.raises(ValueError, match="The measurement ux: The file has 2"):
        fit(TRUE, [wrong])
