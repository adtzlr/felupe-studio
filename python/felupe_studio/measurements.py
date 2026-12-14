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
import re
from collections import Counter

import numpy as np

POINTS = 200
"""The most points of a measurement after :func:`reduce`."""

DELIMITERS = {"semicolon": ";", "tab": "\t", "comma": ",", "space": None}
"""The delimiters of the command by the character that splits a row (``None``:
whitespace), in the order in which a tie of :func:`detect` is decided."""

SAMPLE = 100
"""The first rows of a file of which its format is detected."""

_NUMBER = re.compile(r"^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$")
_COMMA = re.compile(r"^[+-]?\d*,\d+([eE][+-]?\d+)?$|^[+-]?\d+,$")


def read_text(data):
    """The text of the bytes of a file: UTF-8, with or without a byte order mark, or
    Latin-1 (e.g. an export of Excel with a degree or a micro sign).

    Examples
    --------
    >>> read_text("Weg;Kraft\\n".encode("utf-8-sig"))
    'Weg;Kraft\\n'
    >>> read_text("Dehnung in µm/m\\n".encode("latin-1"))
    'Dehnung in µm/m\\n'
    """
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("latin-1")


def split(line, delimiter):
    """The fields of a row of a delimiter of :data:`DELIMITERS`, without whitespace
    and quotes.

    Examples
    --------
    >>> split('"Weg"; "Kraft" ', "semicolon")
    ['Weg', 'Kraft']
    >>> split("  0.5   1.2", "space")
    ['0.5', '1.2']
    """
    fields = line.split(DELIMITERS[delimiter])
    return [f.strip().strip('"').strip("'").strip() for f in fields]


def number(field, decimal="point"):
    """The number of a field, or ``None`` if it is not a number.

    Examples
    --------
    >>> number("1.5e-3"), number("-2,5", "comma"), number("2,5"), number("")
    (0.0015, -2.5, None, None)
    """
    if decimal == "comma":
        if "." in field:
            return None
        field = field.replace(",", ".")
    return float(field) if _NUMBER.match(field) else None


def _numbers(fields, decimal):
    """The numbers of the fields of a row of numbers (``None`` of a field that is
    not a number), or ``None``: a row of at least two numbers, and of more numbers
    than other fields that are not empty, e.g. a column of notes."""
    values = [number(f, decimal) for f in fields]
    numbers = sum(v is not None for v in values)
    texts = sum(v is None and f != "" for f, v in zip(fields, values, strict=True))
    return values if numbers >= 2 and numbers > texts else None


def _names(header):
    """The names of the columns of the rows of the header: its last row, with the
    row before it of as many fields, e.g. names and units (``Kraft (kN)``)."""
    if not header:
        return []
    names = header[-1]
    if len(header) > 1 and len(header[-2]) == len(names):
        names = [
            f"{a} ({b})" if a and b else a or b
            for a, b in zip(header[-2], names, strict=True)
        ]
    return names


def _decimal(lines, delimiter):
    """The decimal separator of the rows split by a delimiter: a comma, if a number
    has a comma and none has a point, and the file is not delimited by commas."""
    if delimiter == "comma":
        return "point"
    commas = points = 0
    for line in lines:
        for field in split(line, delimiter):
            commas += bool(_COMMA.match(field))
            points += bool(_NUMBER.match(field)) and "." in field
    return "comma" if commas and not points else "point"


def _score(lines, delimiter, decimal):
    """The number of rows of numbers with the most common number of fields."""
    counts = Counter()
    for line in lines:
        values = _numbers(split(line, delimiter), decimal)
        if values is not None:
            counts[len(values)] += 1
    return counts.most_common(1)[0][1] if counts else 0


def detect(text, delimiter=None, decimal=None, skip_rows=None):
    """The format of the text of a CSV file, detected unless it is given.

    Returns a dict with the ``delimiter`` and the ``decimal`` separator (the names of
    the command), the number of ``header`` rows, the names of the ``columns`` (of
    the last row of the header, or empty) and the ``rows`` of fields after the
    header, without empty lines.

    Examples
    --------
    >>> text = "Prüfung 1\\nWeg;Kraft\\n0,0;0,0\\n0,5;12,5\\n1,0;20,0\\n"
    >>> fmt = detect(text)
    >>> fmt["delimiter"], fmt["decimal"], fmt["header"], fmt["columns"]
    ('semicolon', 'comma', 2, ['Weg', 'Kraft'])
    >>> fmt["rows"][-1]
    ['1,0', '20,0']
    >>> detect("x,y\\n1.0,2.0\\n2.0,3.0\\n")["delimiter"]
    'comma'
    >>> detect("1.0\\t2.0\\n2.0\\t3.0\\n")["delimiter"]
    'tab'
    >>> detect("  1.0  2.0\\n  2.0  3.0\\n")["delimiter"]
    'space'
    """
    lines = [line for line in text.splitlines() if line.strip()]
    # the format of the first rows, the header and some rows of numbers
    sample = lines[:SAMPLE]
    if delimiter is None:
        scores = []
        for name in DELIMITERS:
            dec = decimal or _decimal(sample, name)
            scores.append((_score(sample, name, dec), name))
        # the highest score, in the order of DELIMITERS on a tie
        delimiter = max(scores, key=lambda s: s[0])[1]
    if decimal is None:
        decimal = _decimal(sample, delimiter)
    if skip_rows is None:
        skip_rows = next(
            (
                i
                for i, line in enumerate(lines)
                if _numbers(split(line, delimiter), decimal) is not None
            ),
            len(lines),
        )
    header = [split(line, delimiter) for line in lines[:skip_rows]]
    return {
        "delimiter": delimiter,
        "decimal": decimal,
        "header": len(header),
        "columns": _names(header),
        "rows": [split(line, delimiter) for line in lines[skip_rows:]],
    }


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
