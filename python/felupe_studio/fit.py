"""The fit of the parameters of a hyperelastic material on measurements (#646, ADR
0029).

The parameters of a ``material.add`` command of a hyperelastic model of the registry
(:func:`felupe_studio.curves.fittable`) are fitted by ``optimize()`` of FElupe on
the measurements of the load cases ``ux``, ``ps`` and ``bx``
(:mod:`felupe_studio.measurements`): a least-squares fit of the normal forces per
undeformed area at the measured stretches, with absolute or relative residuals.

Every parameter is fitted or held (:func:`defaults`): by default the parameters of
the model are fitted, the bulk modulus, the Lamé parameter of the compressible
Neo-Hooke model and the parameters of the Mullins effect are held. ``optimize()``
fits every keyword argument of a material, so the material of the fit
(:func:`hold`) has the fitted parameters as its keyword arguments and the held ones
otherwise: a function of tensortrax takes them by ``functools.partial``, a class,
e.g. ``fem.NeoHooke``, keeps its value and the held keys are removed from its
``kwargs``, also of a ``fem.Volumetric`` of a composite material.

A material without a bulk modulus is fitted incompressible, with one compressible,
like its curves. A material without the Mullins effect is fitted on the loading
branches of the measurements (:func:`loading`), as usual for cyclic tests; one with
the Mullins effect on their whole paths. The measurements of a load case are fitted
together, in their order.
"""

import copy
import functools

import felupe as fem
import numpy as np

from .curves import LOAD_CASES, fittable, umat
from .materials import MULLINS, needs_bulk
from .measurements import inspect, reversals

HELD = ("bulk", "lmbda")
"""The parameters of a model that are held by default: of the compressibility."""


def keys(material):
    """The keys of the parameters of a material that may be fitted: its parameters
    and the parameters of its Mullins effect (``mullins.r``).

    Examples
    --------
    >>> keys({"model": "NeoHooke", "parameters": {"mu": 1.0, "bulk": 5},
    ...       "mullins": {"r": 3, "m": 1, "beta": 0.1}})
    ['mu', 'bulk', 'mullins.r', 'mullins.m', 'mullins.beta']
    """
    mullins = [f"mullins.{key}" for key in MULLINS] if "mullins" in material else []
    return [*material["parameters"], *mullins]


def defaults(material):
    """The keys of the parameters of a material that are fitted by default: those
    of its model, not the bulk modulus, the Lamé parameter of the compressible
    Neo-Hooke model or the parameters of the Mullins effect.

    Examples
    --------
    >>> defaults({"model": "MooneyRivlin",
    ...           "parameters": {"C10": 0.4, "C01": 0.1, "bulk": 5}})
    ['C10', 'C01']
    """
    return [k for k in keys(material) if k not in HELD and "." not in k]


def hold(material, fitted):
    """The material of the fit of a FElupe material: the keyword arguments of the
    names of ``fitted`` are its keyword arguments, the others are held.

    Examples
    --------
    >>> import felupe as fem
    >>> mr = fem.Hyperelastic(fem.mooney_rivlin, C10=0.4, C01=0.1)
    >>> hold(mr, {"C10"}).kwargs
    {'C10': 0.4}
    >>> hold(fem.NeoHooke(mu=1.0, bulk=5.0), {"mu"}).kwargs
    {'mu': 1.0}
    """
    if isinstance(material, fem.CompositeMaterial):
        first, second = (hold(m, fitted) for m in material.materials)
        return first & second
    free = {k: v for k, v in material.kwargs.items() if k in fitted}
    if isinstance(material, fem.Hyperelastic):
        held = {k: v for k, v in material.kwargs.items() if k not in fitted}
        # with state variables, fem.Hyperelastic keeps the first item of the
        # function (tensortrax.take), which wraps the function
        function = material.fun
        if material.nstatevars > 0:
            function = function.__wrapped__
        return fem.Hyperelastic(
            functools.partial(function, **held),
            nstatevars=material.nstatevars,
            parallel=material.parallel,
            **free,
        )
    material = copy.copy(material)
    material.kwargs = free
    return material


def loading(stretch):
    """The loading branches of a path of stretches: its first branch up to the first
    reversal of the stretch, and of the later branches the parts that move away
    from the undeformed stretch 1, in tension and in compression.

    Examples
    --------
    >>> loading([0.8, 1.0, 1.5, 2.0, 1.5, 1.0, 1.5, 2.5, 1.0, 0.8]).tolist()
    [True, True, True, True, False, False, True, True, False, True]
    """
    stretch = np.asarray(stretch, dtype=float)
    mask = np.ones(len(stretch), dtype=bool)
    turns = reversals(stretch)
    if not turns:
        return mask
    distance = np.abs(stretch - 1)
    later = np.arange(len(stretch)) > turns[0]
    away = np.concatenate([[True], distance[1:] > distance[:-1]])
    return ~later | away


def observed(measurements, mullins=False):
    """The stretches and the normal forces per undeformed area of the measurements by
    load case, of their loading branches without the Mullins effect, for the
    arguments of ``optimize()``.

    Parameters
    ----------
    measurements : list of dict
        The ``measurement.import`` commands with the values of their expressions,
        whose files are in the current directory.
    mullins : bool, optional
        True for the whole paths of the measurements (default is False).
    """
    data = {}
    for measurement in measurements:
        info = inspect(measurement["file"], measurement)
        if "error" in info:
            raise ValueError(f"The measurement {measurement['name']}: {info['error']}")
        stretch, stress = np.array(info["stretch"]), np.array(info["stress"])
        if not mullins:
            branch = loading(stretch)
            stretch, stress = stretch[branch], stress[branch]
        previous = data.get(measurement["load_case"], ([], []))
        data[measurement["load_case"]] = (
            np.concatenate([previous[0], stretch]),
            np.concatenate([previous[1], stress]),
        )
    return {key: np.array(value) for key, value in data.items()}


def _rounded(value):
    """A value with 6 significant digits, a list of a list parameter (Ogden)."""
    array = np.atleast_1d(np.asarray(value, dtype=float))
    values = [float(f"{v:.6g}") for v in array]
    return values if np.ndim(value) else values[0]


def _check(material, fitted):
    """Raise a ValueError for a material that cannot be fitted with these keys."""
    if not fittable(material):
        raise ValueError(
            f"The material {material.get('name', '')} cannot be fitted: only a "
            "hyperelastic model of the registry that is not time-dependent can, not "
            "a material that depends on its load history."
        )
    unknown = [k for k in fitted if k not in keys(material)]
    if unknown:
        raise ValueError(f"The material has no parameter {', '.join(unknown)}.")
    if not fitted:
        raise ValueError("Choose at least one parameter to fit.")


def fit(material, measurements, fitted=None, relative=False):
    """Fit the parameters of a material on measurements.

    Parameters
    ----------
    material : dict
        A ``material.add`` command of a hyperelastic model, with the values of its
        expressions.
    measurements : list of dict
        The ``measurement.import`` commands with the values of their expressions.
    fitted : list of str or None, optional
        The keys of the fitted parameters (:func:`keys`), the others are held. The
        default is :func:`defaults`.
    relative : bool, optional
        Relative instead of absolute residuals (default is False).

    Returns
    -------
    dict
        The fitted ``values`` and their standard deviations ``std`` by key, the
        root mean square of the residuals ``rms`` (in the unit of the stress, or
        relative), the number of ``points`` by load case, and ``success`` and
        ``message`` of the optimization.
    """
    fitted = defaults(material) if fitted is None else list(fitted)
    _check(material, fitted)
    mullins = "mullins" in material
    data = observed(measurements, mullins)
    if not data:
        raise ValueError("Choose at least one measurement to fit on.")
    names = {key.split(".")[-1] for key in fitted}
    material_of_fit = hold(umat(material), names)
    # the warnings of the views, e.g. of a stretch that does not converge, are
    # residuals of the fit
    with np.errstate(all="ignore"):
        result, res = material_of_fit.optimize(
            **{key: data[key] for key in LOAD_CASES if key in data},
            incompressible=needs_bulk(material),
            relative=relative,
        )
    # the standard deviations of the parameters, in the order of their arguments
    order = list(material_of_fit.kwargs)
    offsets = np.cumsum([np.size(material_of_fit.kwargs[n]) for n in order])[:-1]
    deviations = dict(zip(order, np.split(res.dx, offsets), strict=True))
    values, std = {}, {}
    for key in fitted:
        name = key.split(".")[-1]
        values[key] = _rounded(result.kwargs[name])
        dx = deviations[name]
        std[key] = _rounded(dx if np.ndim(values[key]) else dx[0])
    rms = float(np.sqrt(np.mean(res.fun**2))) if len(res.fun) else 0.0
    return {
        "values": values,
        "std": std,
        "rms": _rounded(rms),
        "relative": relative,
        "points": {key: len(data[key][0]) for key in LOAD_CASES if key in data},
        "success": bool(res.success),
        "message": str(res.message),
    }


def fitted_material(material, values):
    """The ``material.add`` command with the fitted values of :func:`fit`.

    Examples
    --------
    >>> fitted_material({"model": "NeoHooke", "parameters": {"mu": 1.0},
    ...                  "mullins": {"r": 3, "m": 1, "beta": 0.1}},
    ...                 {"mu": 0.5, "mullins.m": 2.0})["mullins"]
    {'r': 3, 'm': 2.0, 'beta': 0.1}
    """
    result = copy.deepcopy(material)
    for key, value in values.items():
        if key.startswith("mullins."):
            result["mullins"][key.split(".", 1)[1]] = value
        else:
            result["parameters"][key] = value
    return result
