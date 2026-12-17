"""The measurements of the load cases of the materials (#646, ADR 0029).

A measurement is a CSV file next to the project, as it comes from the lab, with a
command ``measurement.import`` that says how to read it: the load case (``ux``,
``ps`` or ``bx``), the columns of the horizontal and of the vertical axis and their
quantities. :func:`inspect` reads the file and converts its data to the stretches
``λ = l/L`` and the normal forces per undeformed area ``P = N/A``, the arguments of
``ConstitutiveMaterial.optimize()`` of FElupe:

* the horizontal axis (``x_quantity``) is the stretch, the strain (``λ = 1 + ε``),
  the strain in % (``λ = 1 + ε/100``) or the displacement with the gauge length
  (``λ = 1 + Δl/L``),
* the vertical axis (``y_quantity``) is the nominal stress, or the force with the
  undeformed cross section (``P = N/A``), times a ``factor`` for other units.

The format of the file is detected (:func:`detect`), unless the command gives it:

* the text is UTF-8 (with or without a byte order mark) or Latin-1,
* the delimiter is the one of ``;``, tab, ``,`` and spaces that splits the most rows
  into the same number of numbers,
* a decimal comma is detected in a file that is not delimited by commas: a number
  has a comma and no point,
* the rows before the first row of numbers are the header, its last row names the
  columns (with the row before it of as many fields, e.g. names and units), and
  rows with a missing or non-numeric value are dropped.

The data is reduced to at most :data:`POINTS` points along its path
(:func:`reduce`), so that the app draws it and the fit is fast; the reversals of
the stretch stay, so cycles keep their order and their peaks.
"""

import math

import numpy as np

from ._helpers import (
    TABLE_DELIMITERS,
    TABLE_SAMPLE,
    table_format,
    table_number,
    table_split,
    table_text,
)

POINTS = 200
"""The most points of a measurement after :func:`reduce`."""

DELIMITERS = TABLE_DELIMITERS
"""The delimiters of the command by the character that splits a row (``None``:
whitespace), in the order in which a tie of :func:`detect` is decided."""

SAMPLE = TABLE_SAMPLE
"""The first rows of a file of which its format is detected."""

# the rules of reading a CSV file, shared with the tables of the steps (#684), whose
# generated scripts embed them
read_text = table_text
split = table_split
number = table_number
detect = table_format


def _value(command, key, default=None):
    """A positive number of the command, e.g. the gauge length."""
    value = command.get(key, default)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"The {key.replace('_', ' ')} '{value}' is not a number.")
    if not value > 0:
        raise ValueError(f"The {key.replace('_', ' ')} must be positive, not {value}.")
    return float(value)


def convert(x, y, command):
    """The stretches and the nominal stresses of the values of the two columns of a
    measurement, by the quantities of its command.

    Examples
    --------
    >>> command = {"x_quantity": "displacement", "gauge_length": 50,
    ...            "y_quantity": "force", "area": 20, "factor": 1000}
    >>> stretch, stress = convert([0.0, 25.0], [0.0, 0.04], command)
    >>> stretch.tolist(), stress.tolist()
    ([1.0, 1.5], [0.0, 2.0])
    >>> convert([0.0, 50.0], [0.0, 1.0], {"x_quantity": "strain_percent"})[0]
    array([1. , 1.5])
    """
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    quantity = command.get("x_quantity", "stretch")
    if quantity == "strain":
        stretch = 1 + x
    elif quantity == "strain_percent":
        stretch = 1 + x / 100
    elif quantity == "displacement":
        stretch = 1 + x / _value(command, "gauge_length")
    else:
        stretch = x
    if command.get("y_quantity", "stress") == "force":
        y = y / _value(command, "area")
    return stretch, y * _value(command, "factor", 1)


def reversals(stretch, tolerance=0.02):
    """The indices of the reversals of the stretch: a peak or a valley after which
    the stretch goes back by more than a part (``tolerance``) of its range, so that
    the noise of a measurement is not a reversal.

    Examples
    --------
    >>> reversals([1.0, 1.5, 2.0, 1.5, 1.0, 1.501, 1.5, 2.5, 1.0])
    [2, 4, 7]
    """
    stretch = np.asarray(stretch, dtype=float)
    if len(stretch) < 3:
        return []
    tol = tolerance * (np.ptp(stretch) or 1.0)
    found = []
    extreme, direction = 0, 0
    for i in range(1, len(stretch)):
        change = stretch[i] - stretch[extreme]
        if direction == 0:
            if abs(change) > tol:
                direction = 1 if change > 0 else -1
                extreme = i
            elif abs(stretch[i] - stretch[0]) < abs(change):
                extreme = i
        elif change * direction > 0:
            extreme = i
        elif -change * direction > tol:
            found.append(extreme)
            direction, extreme = -direction, i
    return found


def reduce(stretch, stress, points=POINTS):
    """The indices of at most ``points`` points of a measurement: the first and the
    last point, the reversals of the stretch and points at equal distances along the
    path in the plane of the normalized stretch and stress, in their order.

    Examples
    --------
    >>> import numpy as np
    >>> stretch = np.concatenate([np.linspace(1, 2, 500), np.linspace(2, 1, 500)])
    >>> kept = reduce(stretch, stretch - 1, points=11)
    >>> len(kept) <= 11, kept[0], kept[-1], 499 in kept
    (True, 0, 999, True)
    """
    stretch = np.asarray(stretch, dtype=float)
    stress = np.asarray(stress, dtype=float)
    n = len(stretch)
    if n <= points:
        return list(range(n))
    fixed = {0, n - 1, *reversals(stretch)}
    if len(fixed) >= points:
        return sorted(fixed)[: points - 1] + [n - 1]
    dx = np.diff(stretch) / (np.ptp(stretch) or 1.0)
    dy = np.diff(stress) / (np.ptp(stress) or 1.0)
    path = np.concatenate([[0.0], np.cumsum(np.hypot(dx, dy))])
    # points at equal distances along the path, some of them may be the same
    targets = np.linspace(0, path[-1], points - len(fixed) + 2)[1:-1]
    found = np.searchsorted(path, targets).clip(0, n - 1).tolist()
    return sorted(fixed | set(found))


def _column(key, command, count):
    """The index of a column of the command (counted from 1) in a file of ``count``
    columns."""
    column = command.get(key, 1 if key == "x_column" else 2)
    if not 1 <= column <= count:
        axis = "horizontal" if key == "x_column" else "vertical"
        raise ValueError(
            f"The file has {count} columns, not the column {column} of the {axis} axis."
        )
    return column - 1


def measure(text, command):
    """The information of a measurement of the text of its file (like
    :func:`inspect`)."""
    fmt = detect(
        text,
        delimiter=command.get("delimiter"),
        decimal=command.get("decimal"),
        skip_rows=command.get("skip_rows"),
    )
    info = {
        "load_case": command.get("load_case"),
        "delimiter": fmt["delimiter"],
        "decimal": fmt["decimal"],
        "header": fmt["header"],
        "columns": fmt["columns"],
        "rows": len(fmt["rows"]),
    }
    try:
        count = max([len(fmt["columns"])] + [len(r) for r in fmt["rows"]])
        if count == 0:
            raise ValueError("The file has no rows of numbers.")
        ix = _column("x_column", command, count)
        iy = _column("y_column", command, count)
        x, y = [], []
        for row in fmt["rows"]:
            if max(ix, iy) < len(row):
                a, b = number(row[ix], fmt["decimal"]), number(row[iy], fmt["decimal"])
                if a is not None and b is not None and math.isfinite(a + b):
                    x.append(a)
                    y.append(b)
        if not x:
            raise ValueError("The columns have no numbers.")
        stretch, stress = convert(x, y, command)
    except ValueError as error:
        return {**info, "used": 0, "error": str(error)}
    kept = reduce(stretch, stress)
    return {
        **info,
        "used": len(x),
        "stretch": stretch[kept].tolist(),
        "stress": stress[kept].tolist(),
    }


def inspect(file, command):
    """The information of a measurement: the detected format of its file
    (``delimiter``, ``decimal``, the number of ``header`` rows, the names of the
    ``columns``), the number of ``rows`` after the header and of the ``used`` ones,
    and the reduced points of its load case (``stretch``, ``stress``), or an
    ``error`` of the columns or the quantities of the command.

    The command has the values of its expressions (gauge length, area, factor).

    Examples
    --------
    >>> import tempfile, pathlib
    >>> path = pathlib.Path(tempfile.mkdtemp()) / "tension.csv"
    >>> _ = path.write_bytes("Weg;Kraft\\nmm;kN\\n0;0\\n25;0,04\\n".encode("cp1252"))
    >>> info = inspect(path, {"command": "measurement.import", "name": "tension",
    ...     "file": "tension.csv", "load_case": "ux", "x_column": 1,
    ...     "x_quantity": "displacement", "gauge_length": 50, "y_column": 2,
    ...     "y_quantity": "force", "area": 20, "factor": 1000})
    >>> info["columns"], info["rows"], info["used"], info["stretch"], info["stress"]
    (['Weg (mm)', 'Kraft (kN)'], 2, 2, [1.0, 1.5], [0.0, 2.0])
    >>> inspect(path, {"load_case": "ux", "x_column": 3})["error"]
    'The file has 2 columns, not the column 3 of the horizontal axis.'
    """
    with open(file, "rb") as f:
        text = read_text(f.read())
    return measure(text, command)
