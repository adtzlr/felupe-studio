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
unloaded in uniaxial cycles, like the docstring of ``fem.ogden_roxburgh``. Their
:data:`RESOLUTIONS` are the stretches per unit stretch (#704).

A time-dependent material (#683, ADR 0030), e.g. ``fem.finite_strain_viscoelastic``,
is loaded and unloaded from the undeformed state in :data:`CYCLES` consecutive
cycles at a constant stretch rate (:data:`LOADING`, :func:`cycles`): of the same
amplitude, up to the largest and down to the least stretch, or of increasing
amplitudes, the largest one repeated. Its load cases are the stretches and the
(absolute) times, ``[stretches, times]``. The curves show its hysteresis and its
rate dependence. It is not fitted (:func:`fittable`).

An inelastic material that is not time-dependent, e.g. MORPH (#688), is loaded in
the same cycles, without a stretch rate and without times: its curves show its
Mullins effect and its hysteresis. It is not fitted either. The curves of a
stress-based material of tensortrax are those of its isochoric part, incompressible
also with a bulk modulus.
"""

import functools
import warnings

import felupe as fem
import numpy as np

from .materials import history_dependent, models, needs_bulk, time_dependent
from .sections import material as made_material

LOAD_CASES = {"ux": "Uniaxial", "ps": "Planar shear", "bx": "Biaxial"}
"""The load cases by their argument of ``plot()`` and ``optimize()``, with labels."""

# the load cases of the docstrings of the hyperelastic models of the registry: the
# stretches of fem.ViewMaterial and fem.ViewMaterialIncompressible
DEFAULT = {"ux": [0.7, 2.5], "ps": [1.0, 2.5], "bx": [1.0, 1.75]}

# the uniaxial cycles of the docstring of fem.ogden_roxburgh (#346)
MULLINS = {"ux": [1.0, 2.5, 1.0, 3.5, 1.0]}

RESOLUTIONS = {"default": 10, "fine": 20}
"""The stretches per unit stretch of the curves by resolution (#704): fine like the
load cases of ``fem.ViewMaterial``, coarser by default."""

GROUPS = ("Hyperelasticity", "Viscoelasticity", "Inelasticity")
"""The groups of the models of the registry that have curves (``x-group``)."""

CYCLES = 3
"""The number of the consecutive cycles of the curves of a time-dependent material:
the hysteresis of a cycle depends on the state of the cycles before it."""

AMPLITUDES = ("constant", "increasing")
"""The amplitudes of the cycles of a time-dependent material: all of them up to the
largest and down to the least stretch, or increasing up to them, with a repeated
cycle of the largest amplitude."""

LOADING = {"rate": 0.1, "amplitude": "constant", "minimum": 0.7, "maximum": 2.5}
"""The default loading of the curves of a time-dependent material: the stretch rate
per unit time, like the docstring of ``fem.finite_strain_viscoelastic``, the
amplitude of the cycles and the least and the largest stretch, those of the uniaxial
load case of ``fem.ViewMaterial``."""

HALF = {"ux": 1.0, "ps": 1.0, "bx": 0.5}
"""The factors of the cycles of a time-dependent material by load case: biaxial with
half of the stretches, ``1 + (stretch - 1) / 2``, e.g. up to 1.75 for the largest
stretch 2.5, like the biaxial load case of ``fem.ViewMaterial``."""


def has_curves(material):
    """True if a material has force-stretch curves: a hyperelastic, viscoelastic or
    inelastic model of the registry (``material.add``).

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
    >>> has_curves({"command": "material.add", "model": "Morph", "parameters": {}})
    True
    """
    if material.get("command", "material.add") != "material.add":
        return False
    model = models().get(material.get("model"))
    return model is not None and model.group in GROUPS


def fittable(material):
    """True if the parameters of a material are fitted on measurements: a material
    with curves whose response does not depend on its load history, e.g. a
    time-dependent one (the measurements have no times) or MORPH (#688): monotonic
    measurements do not determine its parameters.

    Examples
    --------
    >>> fittable({"command": "material.add", "model": "Yeoh", "parameters": {}})
    True
    >>> fittable({"command": "material.add", "model": "FiniteStrainViscoelastic",
    ...           "parameters": {}})
    False
    >>> fittable({"command": "material.add", "model": "Morph", "parameters": {}})
    False
    """
    return has_curves(material) and not history_dependent(material)


def _path(points, density):
    """The stretches along a path of points with a density per unit stretch."""
    pairs = zip(points[:-1], points[1:], strict=True)
    nums = [max(1, round(density * abs(b - a))) for a, b in pairs]
    return fem.math.linsteps(points, nums)


def loading_of(loading=None):
    """Return the loading of a time-dependent material with its defaults
    (:data:`LOADING`), or raise a ValueError for a loading that is not one.

    Examples
    --------
    >>> loading_of({"rate": 1, "amplitude": "increasing"})
    {'rate': 1.0, 'amplitude': 'increasing', 'minimum': 0.7, 'maximum': 2.5}
    """
    given = {k: v for k, v in (loading or {}).items() if v is not None}
    unknown = sorted(set(given) - set(LOADING))
    if unknown:
        raise ValueError(f"The loading has no {', '.join(unknown)}.")
    result = {**LOADING, **given}
    if result["amplitude"] not in AMPLITUDES:
        raise ValueError(
            f"The amplitude of the cycles is constant or increasing, not "
            f"{result['amplitude']!r}."
        )
    rate, minimum, maximum = (float(result[k]) for k in ("rate", "minimum", "maximum"))
    if not (np.isfinite(rate) and rate > 0):
        raise ValueError(f"The stretch rate must be greater than zero, not {rate:g}.")
    if not (0 < minimum <= 1):
        raise ValueError(
            f"The least stretch must be greater than 0 and at most 1, not {minimum:g}."
        )
    if not (np.isfinite(maximum) and maximum >= 1):
        raise ValueError(f"The largest stretch must be at least 1, not {maximum:g}.")
    if minimum == maximum == 1:
        raise ValueError("The least or the largest stretch must differ from 1.")
    return {**result, "rate": rate, "minimum": minimum, "maximum": maximum}


def cycles(minimum, maximum, amplitude="constant", num=CYCLES):
    """Return the points of the path of the stretches of consecutive cycles from the
    undeformed state: each one up to its largest stretch, back to 1, down to its
    least stretch and back to 1. Of the same amplitude, all of them up to
    ``maximum`` and down to ``minimum``, or of increasing amplitudes, the cycle
    ``k`` up to ``1 + k (maximum - 1) / num`` and down to ``1 + k (minimum - 1) /
    num``, and the last one again (#710): the response to a repeated loading of the
    largest amplitude, e.g. the softening of the Mullins effect. A part of the
    amplitude zero is left out.

    Examples
    --------
    >>> cycles(0.7, 2.5, num=2)
    [1.0, 2.5, 1.0, 0.7, 1.0, 2.5, 1.0, 0.7, 1.0]
    >>> [round(p, 4) for p in cycles(0.7, 2.5, "increasing")][9:]
    [2.5, 1.0, 0.7, 1.0, 2.5, 1.0, 0.7, 1.0]
    >>> [round(p, 4) for p in cycles(0.7, 2.5, "increasing")][:9]
    [1.0, 1.5, 1.0, 0.9, 1.0, 2.0, 1.0, 0.8, 1.0]
    >>> cycles(1.0, 2.0, "increasing", num=2)
    [1.0, 1.5, 1.0, 2.0, 1.0, 2.0, 1.0]
    """
    if amplitude == "increasing":
        factors = [k / num for k in range(1, num + 1)] + [1.0]
    else:
        factors = [1.0] * num
    points = [1.0]
    for factor in factors:
        for extreme in (maximum, minimum):
            if extreme != 1.0:
                points += [1.0 + factor * (extreme - 1.0), 1.0]
    return points


def times(stretches, rate=LOADING["rate"]):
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


def stretches(material, ranges=None, loading=None, resolution="default"):
    """Return the stretches of the load cases of a material, by load case, like the
    docstring of its model in FElupe, extended to the ranges of the stretches of
    the measurements of a load case (ADR 0029), with the stretches per unit stretch
    of the resolution (:data:`RESOLUTIONS`). The load cases of a time-dependent
    material are the cycles of its loading (:func:`cycles`, :func:`loading_of`),
    biaxial with half of the stretches (:data:`HALF`).

    Examples
    --------
    >>> neo_hooke = {"model": "NeoHooke", "parameters": {"mu": 1.0}}
    >>> s = stretches(neo_hooke, resolution="fine")
    >>> {k: (len(v), float(v[0]), float(v[-1])) for k, v in s.items()}
    {'ux': (37, 0.7, 2.5), 'ps': (31, 1.0, 2.5), 'bx': (16, 1.0, 1.75)}
    >>> {k: len(v) for k, v in stretches(neo_hooke).items()}
    {'ux': 19, 'ps': 16, 'bx': 9}

    A material with the Mullins effect is loaded in uniaxial cycles:

    >>> s = stretches({"model": "NeoHooke", "parameters": {"mu": 1.0},
    ...                "mullins": {"r": 3, "m": 1, "beta": 0.1}})
    >>> list(s), float(s["ux"].max())
    (['ux'], 3.5)

    A time-dependent material is loaded and unloaded from the undeformed state in
    three consecutive cycles, in tension and in compression:

    >>> s = stretches({"model": "FiniteStrainViscoelastic", "parameters": {}})
    >>> [float(s["ux"][i]) for i in (0, 15, 30, 33, 36)]
    [1.0, 2.5, 1.0, 0.7, 1.0]
    >>> len(s["ux"]), float(s["ux"][51]), float(s["ux"][-1])
    (109, 2.5, 1.0)
    >>> bool((s["ps"] == s["ux"]).all()), float(s["bx"].max()), float(s["bx"].min())
    (True, 1.75, 0.85)

    Or in cycles of increasing amplitudes up to the stretch 2:

    >>> s = stretches({"model": "FiniteStrainViscoelastic", "parameters": {}},
    ...               loading={"amplitude": "increasing", "maximum": 2.0},
    ...               resolution="fine")
    >>> len(s["ux"]), float(s["ux"][7]), float(s["ux"].max())
    (157, 1.3333333333333333, 2.0)

    The uniaxial curve of a measurement up to the stretch 4:

    >>> s = stretches({"model": "NeoHooke", "parameters": {"mu": 1.0}},
    ...               ranges={"ux": [0.9, 4.0]}, resolution="fine")
    >>> len(s["ux"]), float(s["ux"][0]), float(s["ux"][-1])
    (67, 0.7, 4.0)
    """
    if resolution not in RESOLUTIONS:
        raise ValueError(f"The resolution is default or fine, not {resolution!r}.")
    density = RESOLUTIONS[resolution]
    if "mullins" in material:
        # the cycles of a material with the Mullins effect are a path
        return {key: _path(points, density) for key, points in MULLINS.items()}
    if history_dependent(material):
        # loaded and unloaded from the undeformed state in cycles, a path (in time)
        loading = loading_of(loading)
        points = cycles(loading["minimum"], loading["maximum"], loading["amplitude"])
        return {
            key: _path([1.0 + half * (p - 1.0) for p in points], density / half)
            for key, half in HALF.items()
        }
    result = {}
    for key, (start, end) in DEFAULT.items():
        low, high = (ranges or {}).get(key, (start, end))
        result[key] = _path([min(start, low), max(end, high)], density)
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
    # with the Lamé constants of a strain-based material, e.g. of a Prony series
    exec("\n".join(made_material(None, {**material, "name": "umat"})), namespace)
    return namespace["umat"]


def _isochoric(material):
    """The parameters of a material without its bulk modulus."""
    return {k: v for k, v in material["parameters"].items() if k != "bulk"}


def _values(array):
    """A list of numbers of an array for JSON: NaN and infinity are None."""
    return [float(v) if np.isfinite(v) else None for v in np.ravel(array)]


def curves(material, load_cases=None, ranges=None, loading=None, resolution="default"):
    """Return the force-stretch curves of a material (``material.add`` with the
    values of its parameters): whether it is incompressible, and per load case its
    stretches and the normal force per undeformed area, or the error of the load
    case. A material that depends on its load history has the loading of its
    curves too (#683, #688), and a time-dependent one the times of the stretches
    per load case.

    Parameters
    ----------
    material : dict
        A ``material.add`` command of a hyperelastic model.
    load_cases : list or None, optional
        The load cases (``ux``, ``ps``, ``bx``), a load case that is not given is
        left out (#704). The default is all of them.
    ranges : dict or None, optional
        The smallest and the largest stretch of the measurements by load case, to
        which the default stretches are extended (ADR 0029), not those of a
        material that depends on its load history.
    loading : dict or None, optional
        The loading of a material that depends on its load history: the
        ``amplitude`` of the cycles (``constant`` or ``increasing``), the least and
        the largest stretch, ``minimum`` and ``maximum``, and of a time-dependent
        material the stretch ``rate`` per unit time. A key that is not given has
        its default of :data:`LOADING`; MORPH (#688) answers it without a rate.
    resolution : str, optional
        The resolution of the stretches of :func:`stretches`, ``default`` or
        ``fine`` (:data:`RESOLUTIONS`).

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
    ...                  "parameters": {"mu": 1.0, "eta": 1.0}}, loading={"rate": 1})
    >>> ux = result["curves"][0]
    >>> result["loading"]["rate"], [round(t, 4) for t in ux["time"][:3]]
    (1.0, [0.0, 0.1, 0.2])
    >>> round(ux["time"][-1], 4)
    10.8
    """
    if not has_curves(material):
        raise ValueError(
            f"The material {material.get('name', '')} has no force-stretch curves: "
            "only a hyperelastic, viscoelastic or inelastic model of the registry "
            "has them."
        )
    dependent = time_dependent(material)
    cyclic = history_dependent(material)
    if cyclic:
        loading = loading_of(loading)
        rate = loading["rate"]
        if not dependent:
            # no time, no stretch rate (#688)
            del loading["rate"]
    incompressible = needs_bulk(material)
    if models()[material["model"]].material:
        # the curves of the isochoric part of a stress-based material of tensortrax
        # (#688): fem.ViewMaterial solves the lateral stretches point by point, which
        # takes about a minute for the cycles of MORPH, and a bulk modulus K >> μ
        # changes the curves of rubber little
        material = {**material, "parameters": _isochoric(material)}
        incompressible = True
    if load_cases is None:
        load_cases = list(LOAD_CASES)
    unknown = sorted(set(load_cases) - set(LOAD_CASES))
    if unknown:
        raise ValueError(f"No load case {', '.join(unknown)}: only ux, ps and bx.")
    paths = stretches(material, ranges, loading, resolution)
    View = fem.ViewMaterialIncompressible if incompressible else fem.ViewMaterial
    view = View(umat(material), ux=None, ps=None, bx=None)
    evaluate = {"ux": view.uniaxial, "ps": view.planar, "bx": view.biaxial}
    result = []
    for key, label in LOAD_CASES.items():
        if key not in load_cases or key not in paths:
            continue
        curve = {"load_case": key, "label": label}
        # every load case starts from the undeformed state, like fem.ViewMaterial
        view.statevars = None
        load_case = np.asarray(paths[key], dtype=float)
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
    if cyclic:
        answer["loading"] = loading
    return answer
