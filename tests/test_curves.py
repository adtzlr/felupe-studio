"""The force-stretch curves of the hyperelastic materials (#644): those of the views of
FElupe, incompressible without a bulk modulus."""

import json

import felupe as fem
import numpy as np
import pytest

from felupe_studio.curves import LOAD_CASES, curves, has_curves, stretches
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
    result = curves(command)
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
    result = curves(command)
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
    result = curves(command, {"ux": [1.0, 1.5, 2.0], "bx": None})
    [ux] = result["curves"]
    assert ux["stretch"] == [1.0, 1.5, 2.0] and ux["force"][0] == 0.0
    assert list(stretches(command)) == ["ux", "ps", "bx"]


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
