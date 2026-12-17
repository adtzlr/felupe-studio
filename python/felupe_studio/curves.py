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

A time-dependent material (#683, ADR 0030), e.g. ``fem.finite_strain_viscoelastic``,
is loaded and unloaded from the undeformed state in :data:`CYCLES` consecutive
cycles at a constant stretch rate, by default :data:`RATE` like its docstring in
FElupe: its load cases are the stretches
and the (absolute) times, ``[stretches, times]``. The curves show its hysteresis and
its rate dependence. It is not fitted (:func:`fittable`).
"""

import functools
import warnings

import felupe as fem
import numpy as np

from .materials import material_call, models, needs_bulk, time_dependent
from .sections import made

LOAD_CASES = {"ux": "Uniaxial", "ps": "Planar shear", "bx": "Biaxial"}
"""The load cases by their argument of ``plot()`` and ``optimize()``, with labels."""

# the load cases of the docstrings of the hyperelastic models of the registry: the
# defaults of fem.ViewMaterial and fem.ViewMaterialIncompressible, as the points and
# the numbers of fem.math.linsteps
DEFAULT = {"ux": ([0.7, 2.5], 36), "ps": ([1.0, 2.5], 30), "bx": ([1.0, 1.75], 15)}

# the uniaxial cycles of the docstring of fem.ogden_roxburgh (#346)
MULLINS = {"ux": ([1.0, 2.5, 1.0, 3.5, 1.0], [15, 15, 25, 25])}

GROUPS = ("Hyperelasticity", "Viscoelasticity")
"""The groups of the models of the registry that have curves (``x-group``)."""

CYCLES = 3
"""The number of the consecutive cycles of the curves of a time-dependent material:
the hysteresis of a cycle depends on the state of the cycles before it."""

RATE = 0.1
"""The stretch rate of the curves of a time-dependent material, per unit time, like
the docstring of ``fem.finite_strain_viscoelastic``."""


def has_curves(material):
    """True if a material has force-stretch curves: a hyperelastic or viscoelastic
    model of the registry (``material.add``).

    Examples
    --------
    >>> has_curves({"command": "material.add", "model": "Yeoh", "parameters": {}})
    True
    >>> has_curves({"command": "material.add", "model": "LinearElastic",
    ...             "parameters": {}})
    False
    >>> has_curves({"command": "material.add", "model": "FiniteStrainViscoelastic",
    ...             "parameters": {}})
    True
    """
    if material.get("command", "material.add") != "material.add":
        return False
    model = models().get(material.get("model"))
    return model is not None and model.group in GROUPS


def fittable(material):
    """True if the parameters of a material are fitted on measurements: a material
    with curves that is not time-dependent, the measurements have no times.

    Examples
    --------
    >>> fittable({"command": "material.add", "model": "Yeoh", "parameters": {}})
    True
    >>> fittable({"command": "material.add", "model": "FiniteStrainViscoelastic",
    ...           "parameters": {}})
    False
    """
    return has_curves(material) and not time_dependent(material)


def _path(points, density):
    """The stretches along a path of points with a density per unit stretch."""
    pairs = zip(points[:-1], points[1:], strict=True)
    nums = [max(1, round(density * abs(b - a))) for a, b in pairs]
    return fem.math.linsteps(points, nums)


def times(stretches, rate=RATE):
    """Return the (absolute) times of stretches at a constant stretch rate, from the
    time zero.

    Examples
    --------
    >>> times([1.0, 1.5, 1.0], rate=0.1).tolist()
    [0.0, 5.0, 10.0]
    """
    stretches = np.asarray(stretches, dtype=float)
    lengths = np.abs(np.diff(stretches, prepend=stretches[:1]))
    return np.cumsum(lengths) / rate


def stretches(material, ranges=None):
    """Return the stretches of the load cases of a material, by load case, like the
    docstring of its model in FElupe, extended to the ranges of the stretches of
    the measurements of a load case (ADR 0029), with the same density.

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

    A time-dependent material is loaded and unloaded from the undeformed state in
    three consecutive cycles, uniaxial in tension and in compression:

    >>> s = stretches({"model": "FiniteStrainViscoelastic", "parameters": {}})
    >>> [float(s["ux"][i]) for i in (0, 30, 60, 66, 72)]
    [1.0, 2.5, 1.0, 0.7, 1.0]
    >>> len(s["ux"]), float(s["ux"][102]), float(s["ux"][-1])
    (217, 2.5, 1.0)
    >>> int((s["bx"] == 1.75).sum()), float(s["bx"][-1])
    (3, 1.0)

    The uniaxial curve of a measurement up to the stretch 4:

    >>> s = stretches({"model": "NeoHooke", "parameters": {"mu": 1.0}},
    ...               ranges={"ux": [0.9, 4.0]})
    >>> len(s["ux"]), float(s["ux"][0]), float(s["ux"][-1])
    (67, 0.7, 4.0)
    """
    if "mullins" in material:
        # the cycles of a material with the Mullins effect are a path
        return {key: fem.math.linsteps(*args) for key, args in MULLINS.items()}
    result = {}
    for key, ([start, end], num) in DEFAULT.items():
        low, high = (ranges or {}).get(key, (start, end))
        lower, upper = min(start, low), max(end, high)
        if time_dependent(material):
            # loaded and unloaded from the undeformed state, a path in time
            cycle = [upper, 1.0] + ([lower, 1.0] if lower < 1.0 else [])
            result[key] = _path([1.0] + cycle * CYCLES, num / (end - start))
            continue
        num = int(np.ceil(num * (upper - lower) / (end - start)))
        result[key] = fem.math.linsteps([lower, upper], num)
    return result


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


def curves(material, load_cases=None, ranges=None, rate=None):
    """Return the force-stretch curves of a material (``material.add`` with the
    values of its parameters): whether it is incompressible, and per load case its
    stretches and the normal force per undeformed area, or the error of the load
    case. A time-dependent material has the stretch rate of its curves too, and the
    times of the stretches per load case.

    Parameters
    ----------
    material : dict
        A ``material.add`` command of a hyperelastic model.
    load_cases : dict or None, optional
        The stretches by load case (``ux``, ``ps``, ``bx``), a load case that is
        not given is left out. The default is :func:`stretches`.
    ranges : dict or None, optional
        The smallest and the largest stretch of the measurements by load case, to
        which the default stretches are extended (ADR 0029).
    rate : float or None, optional
        The stretch rate of a time-dependent material per unit time, the default is
        :data:`RATE`.

    Examples
    --------
    >>> result = curves({"model": "NeoHooke", "parameters": {"mu": 1.0}})
    >>> result["incompressible"], [c["load_case"] for c in result["curves"]]
    (True, ['ux', 'ps', 'bx'])
    >>> ux = result["curves"][0]
    >>> ux["stretch"][0], round(ux["force"][-1], 4)
    (0.7, 2.34)

    A time-dependent material at a stretch rate:

    >>> result = curves({"model": "FiniteStrainViscoelastic",
    ...                  "parameters": {"mu": 1.0, "eta": 1.0}}, rate=1.0)
    >>> ux = result["curves"][0]
    >>> result["rate"], [round(t, 4) for t in ux["time"][:3]], round(ux["time"][-1], 4)
    (1.0, [0.0, 0.05, 0.1], 10.8)
    """
    if not has_curves(material):
        raise ValueError(
            f"The material {material.get('name', '')} has no force-stretch curves: "
            "only a hyperelastic or viscoelastic model of the registry has them."
        )
    dependent = time_dependent(material)
    rate = float(RATE if rate is None else rate)
    if dependent and not (np.isfinite(rate) and rate > 0):
        raise ValueError(f"The stretch rate must be greater than zero, not {rate}.")
    incompressible = needs_bulk(material)
    if load_cases is None:
        load_cases = stretches(material, ranges)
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
        load_case = np.asarray(load_cases[key], dtype=float)
        if dependent:
            # the stretches and the times of a time-dependent material
            curve["time"] = _values(times(load_case, rate))
            load_case = np.array([load_case, times(load_case, rate)])
        try:
            with warnings.catch_warnings():
                # the stretches of a volume ratio <= 0 are NaN, i.e. None
                warnings.simplefilter("ignore")
                (stretch, _, _), force, _ = evaluate[key](load_case)
            curve.update(stretch=_values(stretch), force=_values(force))
        except Exception as error:  # e.g. a uniaxial deformation that failed
            curve["error"] = str(error)
        result.append(curve)
    answer = {"incompressible": incompressible, "curves": result}
    if dependent:
        answer["rate"] = rate
    return answer
