"""The force-stretch curves of the hyperelastic materials (#644): those of the views of
FElupe, incompressible without a bulk modulus."""

import json

import felupe as fem
import numpy as np
import pytest

from felupe_studio.curves import (
    CYCLES,
    LOAD_CASES,
    LOADING,
    curves,
    cycles,
    fittable,
    has_curves,
    loading_of,
    stretches,
    times,
)
from felupe_studio.materials import models
from felupe_studio.runner import load_tensortrax

load_tensortrax()

HYPERELASTIC = [name for name, m in models().items() if m.group == "Hyperelasticity"]


def material(name, **parameters):
    """A material.add command of a model with its default parameters."""
    defaults = {
        p.key: p.default for p in models()[name].parameters if p.default is not None
    }
    return {
        "command": "material.add",
        "name": "rubber",
        "model": name,
        "parameters": {**defaults, **parameters},
    }


def test_the_hyperelastic_models_have_curves():
    assert HYPERELASTIC == [
        "NeoHooke",
        "NeoHookeCompressible",
        "MooneyRivlin",
        "Yeoh",
        "ThirdOrderDeformation",
        "Ogden",
        "ArrudaBoyce",
        "ExtendedTube",
    ]
    assert not has_curves(material("LinearElasticLargeStrain"))
    assert not has_curves(material("LinearElasticPlasticIsotropicHardening"))
    script = {"command": "material.script", "name": "soft", "file": "soft.py"}
    assert not has_curves(script)
    with pytest.raises(ValueError, match="no force-stretch curves"):
        curves(material("LinearElastic"))


@pytest.mark.parametrize("name", HYPERELASTIC)
def test_curves_of_the_views_of_felupe(name):
    # like umat.plot(incompressible=True) of the docstrings of the models
    command = material(name)
    result = curves(command, resolution="fine")
    incompressible = name != "NeoHookeCompressible"
    assert result["incompressible"] is incompressible
    assert [c["load_case"] for c in result["curves"]] == list(LOAD_CASES)
    assert [c["label"] for c in result["curves"]] == list(LOAD_CASES.values())
    # the material of FElupe with the same parameters
    model = models()[name]
    kwargs = command["parameters"]
    umat = (
        fem.Hyperelastic(eval(model.call, {"fem": fem}), **kwargs)
        if model.hyperelastic
        else eval(model.call, {"fem": fem})(**kwargs)
    )
    expected = umat.view(incompressible=incompressible).evaluate()
    for curve, (stretch, force, _) in zip(result["curves"], expected, strict=True):
        np.testing.assert_allclose(curve["stretch"], stretch[0])
        np.testing.assert_allclose(curve["force"], force, rtol=1e-10, atol=1e-12)
    # as JSON for the app
    json.dumps(result, allow_nan=False)


def test_compressible_with_a_bulk_modulus():
    command = material("MooneyRivlin", bulk=50.0)
    result = curves(command, resolution="fine")
    assert result["incompressible"] is False
    umat = fem.Hyperelastic(fem.mooney_rivlin, C10=0.4, C01=0.1) & fem.Volumetric(
        bulk=50.0
    )
    expected = umat.view().evaluate()
    for curve, (_, force, _) in zip(result["curves"], expected, strict=True):
        np.testing.assert_allclose(curve["force"], force, rtol=1e-6, atol=1e-9)
    # softer than incompressible in uniaxial tension
    ux = curves(material("MooneyRivlin"))["curves"][0]["force"][-1]
    assert result["curves"][0]["force"][-1] < ux


@pytest.mark.parametrize("kind", ["stretch", "log"])
def test_the_kind_of_the_volumetric_part(kind):
    """The kind of the volumetric part of the bulk modulus of a material (#708): of
    fem.NeoHooke, and of the added fem.Volumetric of Mooney-Rivlin."""
    umats = {
        "NeoHooke": fem.NeoHooke(mu=1.0, bulk=2.0, volumetric=kind),
        "MooneyRivlin": fem.Hyperelastic(fem.mooney_rivlin, C10=0.4, C01=0.1)
        & fem.Volumetric(bulk=2.0, volumetric=kind),
    }
    for model, umat in umats.items():
        command = {**material(model, bulk=2.0), "volumetric": kind}
        result = curves(command, resolution="fine")
        expected = umat.view().evaluate()
        for curve, (_, force, _) in zip(result["curves"], expected, strict=True):
            np.testing.assert_allclose(curve["force"], force, rtol=1e-6, atol=1e-9)
        # a small bulk modulus: the kind changes the curves
        default = curves(material(model, bulk=2.0), resolution="fine")
        assert result["curves"][0]["force"] != default["curves"][0]["force"]


def test_mullins_effect_in_uniaxial_cycles():
    mullins = {"r": 3, "m": 1, "beta": 0.1}
    command = {**material("Yeoh"), "mullins": mullins}
    [ux] = curves(command)["curves"]
    assert ux["load_case"] == "ux"
    stretch, force = np.array(ux["stretch"]), np.array(ux["force"])
    assert stretch.max() == 3.5 and stretch[-1] == 1.0
    # the reloading to 2.5 is softer than the first loading
    first = np.argmax(stretch == 2.5)
    second = len(stretch) - 1 - np.argmax(stretch[::-1] == 2.5)
    assert first < second and force[second] < force[first]
    # the unloaded material is free of stress
    assert abs(force[-1]) < 1e-8


def test_chosen_load_cases():
    # a load case that is not given is left out, like the arguments of optimize()
    command = material("NeoHooke")
    result = curves(command, ["bx", "ux"])
    assert [c["load_case"] for c in result["curves"]] == ["ux", "bx"]
    assert list(stretches(command)) == ["ux", "ps", "bx"]
    # the uniaxial cycles of a material with the Mullins effect
    mullins = {**command, "mullins": {"r": 3, "m": 1, "beta": 0.1}}
    assert [c["load_case"] for c in curves(mullins, ["ux", "ps"])["curves"]] == ["ux"]
    with pytest.raises(ValueError, match="No load case xx"):
        curves(command, ["ux", "xx"])


def test_resolution():
    # coarser by default, fine like the load cases of fem.ViewMaterial (#704)
    command = material("NeoHooke")
    default, fine = (
        {c["load_case"]: c for c in curves(command, resolution=r)["curves"]}
        for r in ("default", "fine")
    )
    for key in LOAD_CASES:
        assert len(default[key]["stretch"]) < len(fine[key]["stretch"])
        assert default[key]["stretch"][-1] == fine[key]["stretch"][-1]
    # the uniaxial load case with every second stretch
    assert default["ux"]["force"] == fine["ux"]["force"][::2]
    with pytest.raises(ValueError, match="default or fine, not 'coarse'"):
        curves(command, resolution="coarse")


def test_an_error_of_a_load_case(monkeypatch):
    def failed(self, stretches=None, **kwargs):
        raise ValueError("Planar deformation failed.")

    monkeypatch.setattr(fem.ViewMaterial, "planar", failed)
    result = curves(material("NeoHookeCompressible"))
    ux, ps, bx = result["curves"]
    assert ps == {
        "load_case": "ps",
        "label": "Planar shear",
        "error": "Planar deformation failed.",
    }
    assert "force" in ux and "force" in bx


VISCOELASTIC = {
    "command": "material.add",
    "name": "rubber",
    "model": "FiniteStrainViscoelastic",
    "parameters": {"mu": 1.0, "eta": 10.0},
}


def test_curves_of_a_time_dependent_material():
    # loaded and unloaded at a stretch rate, like the docstring of the model (#683)
    result = curves(VISCOELASTIC)
    assert result["incompressible"] is True and result["loading"] == LOADING
    assert [c["load_case"] for c in result["curves"]] == list(LOAD_CASES)
    load_cases = stretches(VISCOELASTIC)
    umat = fem.Hyperelastic(
        fem.finite_strain_viscoelastic, mu=1.0, eta=10.0, nstatevars=6
    )
    expected = umat.view(
        incompressible=True,
        **{key: [s, times(s)] for key, s in load_cases.items()},
    ).evaluate()
    for curve, (stretch, force, _) in zip(result["curves"], expected, strict=True):
        np.testing.assert_allclose(curve["stretch"], stretch[0])
        np.testing.assert_allclose(curve["force"], force, rtol=1e-10, atol=1e-12)
        np.testing.assert_allclose(curve["time"], times(curve["stretch"]))
    ux = result["curves"][0]
    stretch, force = np.array(ux["stretch"]), np.array(ux["force"])
    # the hysteresis: unloaded through 2 at a smaller force than loaded
    loaded, unloaded = np.flatnonzero(np.isclose(stretch, 2.0))[:2]
    assert force[unloaded] < force[loaded]
    # three consecutive cycles: the material is unloaded through 2.5 three times,
    # the later cycles start from the state of the cycles before them
    peaks = np.flatnonzero(np.isclose(stretch, 2.5))
    assert len(peaks) == CYCLES == 3
    assert not np.isclose(force[peaks[0]], force[peaks[1]])
    # a faster stretch rate is stiffer
    fast = curves(VISCOELASTIC, loading={"rate": 10.0})
    assert fast["loading"]["rate"] == 10.0
    assert max(fast["curves"][0]["force"]) > force.max()
    json.dumps(result, allow_nan=False)


def test_cycles_of_increasing_amplitudes():
    loading = {"amplitude": "increasing", "minimum": 0.4, "maximum": 4.0}
    result = curves(VISCOELASTIC, loading=loading)
    assert result["loading"] == {**LOADING, **loading}
    ux, ps, bx = (np.array(c["stretch"]) for c in result["curves"])
    # three cycles of increasing amplitudes and the last one again
    extremes = [2.0, 0.8, 3.0, 0.6, 4.0, 0.4, 4.0, 0.4]
    turns = ux[1:-1][np.diff(np.sign(np.diff(ux))) != 0]
    np.testing.assert_allclose(turns[turns != 1.0], extremes)
    # at a constant stretch rate, the repeated cycle after the third one
    t = np.array(result["curves"][0]["time"])
    path = 2 * (1 + 2 + 3 + 3) * (1.0 + 0.2)
    np.testing.assert_allclose(t[-1], path / LOADING["rate"])
    np.testing.assert_allclose(ps, ux)
    # biaxial with half of the stretches
    np.testing.assert_allclose(bx, 1 + (ux - 1) / 2)
    assert all("error" not in c for c in result["curves"])


def test_stretches_of_a_time_dependent_material():
    # the stretches of the loading, not those of the measurements
    s = stretches(VISCOELASTIC, ranges={"ux": [0.5, 3.0]}, loading={"minimum": 1.0})
    assert s["ux"][0] == 1.0 and s["ux"][-1] == 1.0
    assert s["ux"].max() == 2.5 and s["ux"].min() == 1.0
    assert s["bx"].max() == 1.75 and len(s["bx"]) == len(s["ux"])
    np.testing.assert_allclose(times([1.0, 2.0, 1.5], rate=0.5), [0.0, 2.0, 3.0])
    assert cycles(0.5, 1.0, num=2) == [1.0, 0.5, 1.0, 0.5, 1.0]
    assert cycles(0.5, 1.0, "increasing", num=2) == [1.0, 0.75, 1.0, 0.5, 1.0, 0.5, 1.0]


@pytest.mark.parametrize(
    "loading, message",
    [
        ({"rate": 0.0}, "stretch rate must be greater than zero, not 0"),
        ({"rate": -1}, "stretch rate must be greater than zero"),
        ({"amplitude": "random"}, "constant or increasing, not 'random'"),
        ({"minimum": 1.2}, "least stretch must be greater than 0 and at most 1"),
        ({"minimum": 0.0}, "least stretch must be greater than 0"),
        ({"maximum": 0.9}, "largest stretch must be at least 1, not 0.9"),
        ({"minimum": 1, "maximum": 1}, "must differ from 1"),
        ({"cycles": 5}, "The loading has no cycles"),
    ],
)
def test_errors_of_a_loading(loading, message):
    with pytest.raises(ValueError, match=message):
        curves(VISCOELASTIC, loading=loading)
    with pytest.raises(ValueError, match=message):
        loading_of(loading)


def test_the_loading_of_a_material_that_is_not_time_dependent():
    # a material that is not time-dependent has no loading
    assert "loading" not in curves(material("NeoHooke"), loading={"rate": 0.0})
    assert has_curves(VISCOELASTIC) and not fittable(VISCOELASTIC)
    assert fittable(material("Yeoh"))


def test_curves_of_an_inelastic_material():
    # MORPH (#688) in cycles of the loading, without a stretch rate (it depends on
    # the load history, not on the time), isochoric and not fitted
    morph = material("Morph", bulk=50.0)
    loading = {"maximum": 1.5, "minimum": 0.8}
    result = curves(morph, loading=loading)
    assert result["incompressible"] is True
    assert result["loading"] == {k: v for k, v in LOADING.items() if k != "rate"} | (
        loading
    )
    assert all("error" not in c and "time" not in c for c in result["curves"])
    assert has_curves(morph) and not fittable(morph)
    s = stretches(morph, loading=loading)
    assert s["ux"].max() == 1.5 and s["ux"].min() == 0.8 and s["ux"][-1] == 1.0
    p = [morph["parameters"][f"p{i}"] for i in range(1, 9)]
    umat = fem.constitution.tensortrax.Material(fem.morph, p=p, nstatevars=13)
    _, force, _ = fem.ViewMaterialIncompressible(umat, ux=s["ux"]).uniaxial()
    np.testing.assert_allclose(result["curves"][0]["force"], force, rtol=1e-10)
    json.dumps(result, allow_nan=False)


def test_curves_of_a_prony_series():
    # a strain-based time-dependent material (#683), compressible, made with its
    # Lamé constants like in the script
    prony = {
        "command": "material.add",
        "name": "pvc",
        "model": "LinearElasticViscoelastic",
        "parameters": {"E": 2.5, "nu": 0.25, "G": [3.0, 2.0], "tau": [10.0, 100.0]},
    }
    result = curves(prony, loading={"maximum": 1.2, "minimum": 0.9})
    assert result["incompressible"] is False and result["loading"]["maximum"] == 1.2
    assert all("error" not in c for c in result["curves"])
    umat = fem.MaterialStrain(
        fem.linear_elastic_viscoelastic,
        λ=1.0,
        μ=1.0,
        G=[3.0, 2.0],
        τ=[10.0, 100.0],
        statevars=((2, 3, 3),),
    )
    s = stretches(prony, loading={"maximum": 1.2, "minimum": 0.9})["ux"]
    view = fem.ViewMaterial(umat, ux=[s, times(s)], ps=None, bx=None)
    (_, force, _), *_ = view.evaluate()
    np.testing.assert_allclose(result["curves"][0]["force"], force, rtol=1e-6)
