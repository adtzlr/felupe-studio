"""The tables of the ramps of the steps (#684, ADR 0031).

The ramp of a step may take the values of its items from a table, a CSV file next to
the project (``ramp.table``): each row with numbers in the used columns is a
substep. The file is read with the rules of the measurements (ADR 0029), the
helpers ``table_format()`` and ``table_columns()``, which the script of a model with
a table embeds. :func:`inspect` answers the request ``inspect-table`` of the app
with what the file has: its detected format, the names of its columns, the number
of rows and of used rows, and the values of the used columns for the chart of the
step, or an error, e.g. of a column that is not in the file.
"""

import numpy as np

from ._helpers import table_columns, table_format, table_text
from .jobs import table_columns as used_columns

POINTS = 2000
"""The most rows of the values of the chart: every n-th row of a longer table, with
its first and its last row."""


def sampled(count, points=POINTS):
    """The indices of at most ``points`` rows of ``count`` rows: every n-th row, with
    the first and the last one.

    Examples
    --------
    >>> sampled(5, points=10)
    [0, 1, 2, 3, 4]
    >>> sampled(10, points=4)
    [0, 3, 6, 9]
    """
    if count <= points:
        return list(range(count))
    return sorted({*np.linspace(0, count - 1, points).round().astype(int).tolist()})


def measure(text, step):
    """The information of the table of a step of the text of its file (like
    :func:`inspect`)."""
    table = step["ramp"]["table"]
    fmt = table_format(
        text,
        delimiter=table.get("delimiter"),
        decimal=table.get("decimal"),
        skip_rows=table.get("skip_rows"),
    )
    columns = used_columns(step)
    info = {
        "delimiter": fmt["delimiter"],
        "decimal": fmt["decimal"],
        "header": fmt["header"],
        "columns": fmt["columns"],
        "rows": len(fmt["rows"]),
        "used_columns": columns,
    }
    if not columns:
        return {**info, "used": 0, "values": []}
    try:
        values = table_columns(fmt, columns)
    except ValueError as error:
        return {**info, "used": 0, "error": str(error)}
    kept = sampled(len(values))
    return {
        **info,
        "used": len(values),
        # the values of the used columns, by column, of every n-th row
        "values": values[kept].T.tolist(),
        "sampled": kept if len(kept) < len(values) else None,
        "last": values[-1].tolist(),
    }


def inspect(file, step):
    """The information of the table of the ramp of a step: the detected format of
    its file (``delimiter``, ``decimal``, the number of ``header`` rows, the names of
    the ``columns``), the number of ``rows`` after the header and of the ``used``
    ones, the ``used_columns`` of the step (of its items, then its time column) with
    their ``values`` (of at most :data:`POINTS` rows, ``sampled`` gives their
    indices) and the values of the ``last`` row, or an ``error``.

    The step has the values of its expressions.

    Examples
    --------
    >>> import tempfile, pathlib
    >>> path = pathlib.Path(tempfile.mkdtemp()) / "history.csv"
    >>> _ = path.write_bytes("Zeit;Weg\\ns;mm\\n0;0\\n1;0,5\\n2;1\\n".encode("cp1252"))
    >>> step = {"command": "step.add", "name": "cycles", "ramp": {
    ...     "table": {"file": "history.csv", "time_column": 1},
    ...     "items": [{"target": "move", "column": 2}]}}
    >>> info = inspect(path, step)
    >>> info["columns"], info["rows"], info["used"], info["used_columns"]
    (['Zeit (s)', 'Weg (mm)'], 3, 3, [2, 1])
    >>> info["values"], info["last"]
    ([[0.0, 0.5, 1.0], [0.0, 1.0, 2.0]], [1.0, 2.0])
    >>> step["ramp"]["items"][0]["column"] = 3
    >>> inspect(path, step)["error"]
    'The table has 2 columns, not the column 3.'
    """
    with open(file, "rb") as f:
        text = table_text(f.read())
    return measure(text, step)
