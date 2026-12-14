"""The force-stretch curves of the hyperelastic materials (#644, ADR 0028).

The curves of a material are those of ``ConstitutiveMaterial.plot()`` of FElupe: the
normal force per undeformed area over the stretch of the elementary homogeneous
deformations, the load cases

* ``ux``, uniaxial tension and compression,
* ``ps``, planar shear, and
* ``bx``, equi-biaxial tension.

The names of the load cases are the arguments of ``plot()`` and of ``optimize()``, the
calibration of the parameters of a material on measured data of the same load cases,
each one of them optional. A material whose model has an optional bulk modulus, and
none is given, is incompressible (:func:`felupe_studio.materials.needs_bulk`): its
curves are those of ``fem.ViewMaterialIncompressible``, the others of
``fem.ViewMaterial``. The material is made like in the generated script
(:func:`felupe_studio.materials.material_call`), with the values of its parameters.

The stretches of the load cases are those of the docstrings of the models in FElupe
(:func:`stretches`): the hyperelastic models of the registry plot the load cases of
``fem.ViewMaterial`` by default, a material with the Mullins effect is loaded and
unloaded in uniaxial cycles, like the docstring of ``fem.ogden_roxburgh``.
"""

import functools
import warnings

import felupe as fem
import numpy as np

from .materials import material_call, models, needs_bulk
from .sections import made

LOAD_CASES = {"ux": "Uniaxial", "ps": "Planar shear", "bx": "Biaxial"}
"""The load cases by their argument of ``plot()`` and ``optimize()``, with labels."""

# the load cases of the docstrings of the hyperelastic models of the registry: the
# defaults of fem.ViewMaterial and fem.ViewMaterialIncompressible, as the points and
# the numbers of fem.math.linsteps
DEFAULT = {"ux": ([0.7, 2.5], 36), "ps": ([1.0, 2.5], 30), "bx": ([1.0, 1.75], 15)}

# the uniaxial cycles of the docstring of fem.ogden_roxburgh (#346)
MULLINS = {"ux": ([1.0, 2.5, 1.0, 3.5, 1.0], [15, 15, 25, 25])}

GROUP = "Hyperelasticity"
"""The group of the models of the registry that have curves (``x-group``)."""


def has_curves(material):
    """True if a material has force-stretch curves: a hyperelastic model of the
    registry (``material.add``).

    Examples
    --------
    >>> has_curves({"command": "material.add", "model": "Yeoh", "parameters": {}})
    True
    >>> has_curves({"command": "material.add", "model": "LinearElastic",
    ...             "parameters": {}})
    False
    """
    if material.get("command", "material.add") != "material.add":
        return False
    model = models().get(material.get("model"))
    return model is not None and model.group == GROUP


def stretches(material):
    """Return the stretches of the load cases of a material, by load case, like the
    docstring of its model in FElupe.

    Examples
    --------
    >>> s = stretches({"model": "NeoHooke", "parameters": {"mu": 1.0}})
    >>> {k: (len(v), float(v[0]), float(v[-1])) for k, v in s.items()}
    {'ux': (37, 0.7, 2.5), 'ps': (31, 1.0, 2.5), 'bx': (16, 1.0, 1.75)}

    A material with the Mullins effect is loaded in uniaxial cycles:

    >>> s = stretches({"model": "NeoHooke", "parameters": {"mu": 1.0},
    ...                "mullins": {"r": 3, "m": 1, "beta": 0.1}})
    >>> list(s), float(s["ux"].max())
    (['ux'], 3.5)
    """
    cases = MULLINS if "mullins" in material else DEFAULT
    return {key: fem.math.linsteps(*args) for key, args in cases.items()}


def umat(material):
    """Return the material of a ``material.add`` command, made like in the generated
    script, with its volumetric part if it has one.

    Examples
    --------
    >>> type(umat({"model": "MooneyRivlin", "parameters": {"C10": 0.4, "C01": 0.1}}))
    <class 'felupe.constitution.tensortrax._hyperelastic.Hyperelastic'>
    """
    namespace = {"fem": fem, "functools": functools}
    exec("\n".join(made("umat", *material_call(material))), namespace)
    return namespace["umat"]


def _values(array):
    """A list of numbers of an array for JSON: NaN and infinity are None."""
    return [float(v) if np.isfinite(v) else None for v in np.ravel(array)]


def curves(material, load_cases=None):
    """Return the force-stretch curves of a material (``material.add`` with the
    values of its parameters): whether it is incompressible, and per load case its
    stretches and the normal force per undeformed area, or the error of the load
    case.

    Parameters
    ----------
    material : dict
        A ``material.add`` command of a hyperelastic model.
    load_cases : dict or None, optional
        The stretches by load case (``ux``, ``ps``, ``bx``), a load case that is
        not given is left out. The default is :func:`stretches`.

    Examples
    --------
    >>> result = curves({"model": "NeoHooke", "parameters": {"mu": 1.0}})
    >>> result["incompressible"], [c["load_case"] for c in result["curves"]]
    (True, ['ux', 'ps', 'bx'])
    >>> ux = result["curves"][0]
    >>> ux["stretch"][0], round(ux["force"][-1], 4)
    (0.7, 2.34)
    """
    if not has_curves(material):
        raise ValueError(
            f"The material {material.get('name', '')} has no force-stretch curves: "
            "only a hyperelastic model of the registry has them."
        )
    incompressible = needs_bulk(material)
    if load_cases is None:
        load_cases = stretches(material)
    View = fem.ViewMaterialIncompressible if incompressible else fem.ViewMaterial
    view = View(umat(material), ux=None, ps=None, bx=None)
    evaluate = {"ux": view.uniaxial, "ps": view.planar, "bx": view.biaxial}
    result = []
    for key, label in LOAD_CASES.items():
        if load_cases.get(key) is None:
            continue
        curve = {"load_case": key, "label": label}
        # every load case starts from the undeformed state, like fem.ViewMaterial
        view.statevars = None
        try:
            with warnings.catch_warnings():
                # the stretches of a volume ratio <= 0 are NaN, i.e. None
                warnings.simplefilter("ignore")
                (stretch, _, _), force, _ = evaluate[key](np.asarray(load_cases[key]))
            curve.update(stretch=_values(stretch), force=_values(force))
        except Exception as error:  # e.g. a uniaxial deformation that failed
            curve["error"] = str(error)
        result.append(curve)
    return {"incompressible": incompressible, "curves": result}
