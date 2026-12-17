"""The tables of the ramps of the steps (#684): a CSV file next to the project, read
with the rules of the measurements (ADR 0029), whose columns are the values of the
ramped items, one substep per row, and the times of the steps (#683)."""

import contextlib
import copy
import io
import os

import numpy as np
import pytest

from felupe_studio._helpers import read_table, table_columns, table_format
from felupe_studio.codegen import codegen
from felupe_studio.commands import errors, file_names, schema_errors
from felupe_studio.kept import keys_of
from test_time import bar, job, reference

# a test machine export: a title, names and units, a semicolon and a decimal comma,
# and a row without values
HISTORY = (
    "Versuch 1\n"
    "Zeit;Weg;Kraft\n"
    "s;mm;N\n"
    "0,0;0,0;0\n"
    "1,0;0,5;1\n"
    ";;\n"
    "2,0;1,0;2\n"
    "12,0;1,0;2\n"
    "13,0;0,0;0\n"
)


@pytest.fixture
def folder(tmp_path):
    """A folder with the table ``history.csv``, the working directory of a test."""
    (tmp_path / "history.csv").write_bytes(HISTORY.encode("latin-1"))
    cwd = os.getcwd()
    os.chdir(tmp_path)
    yield tmp_path
    os.chdir(cwd)


def table_step(items, name="cycles", **table):
    """A step with the table ``history.csv`` and its items."""
    ramp = {"table": {"file": "history.csv", **table}, "items": items}
    return {"command": "step.add", "name": name, "ramp": ramp}


def run(document):
    """The namespace of the script of a command list, after its jobs."""
    assert errors(document) == []
    namespace = {}
    with contextlib.redirect_stdout(io.StringIO()):
        exec(codegen(document), namespace)  # noqa: S102
    return namespace


def test_the_format_of_a_table_is_that_of_a_measurement():
    fmt = table_format(HISTORY)
    assert (fmt["delimiter"], fmt["decimal"]) == ("semicolon", "comma")
    assert fmt["header"] == 3
    assert fmt["columns"] == ["Zeit (s)", "Weg (mm)", "Kraft (N)"]
    assert table_format("x,y\n1.0,2.0\n2.0,3.0\n")["delimiter"] == "comma"
    assert table_format("1.0\t2.0\n2.0\t3.0\n")["delimiter"] == "tab"
    assert table_format("  1.0  2.0\n  2.0  3.0\n")["delimiter"] == "space"


def test_the_columns_of_a_table_have_a_row_per_substep():
    fmt = table_format(HISTORY)
    # the row without values is dropped, the others are not reduced
    values = table_columns(fmt, [2, 1])
    assert values.tolist() == [
        [0.0, 0.0],
        [0.5, 1.0],
        [1.0, 2.0],
        [1.0, 12.0],
        [0.0, 13.0],
    ]
    with pytest.raises(ValueError, match="The table has 3 columns, not the column 4."):
        table_columns(fmt, [4])
    with pytest.raises(ValueError, match="have no numbers"):
        table_columns(table_format("a;b\n"), [1])


def test_a_table_is_read_with_a_given_format(folder):
    # Latin-1, and the format of the command instead of the detected one: without
    # the first row of numbers, and with a decimal point, which has no numbers
    assert read_table("history.csv", [3], skip_rows=4).tolist() == [
        [1.0],
        [2.0],
        [2.0],
        [0.0],
    ]
    assert read_table("history.csv", [1], delimiter="semicolon").shape == (5, 1)
    with pytest.raises(ValueError, match="have no numbers"):
        read_table("history.csv", [2], decimal="point")


def test_the_schema_takes_a_table_instead_of_the_increments():
    document = bar(table_step([{"target": "move", "column": 2}]))
    assert schema_errors(document) == []
    cases = [
        # the increments are the rows of the table
        lambda s: s["ramp"].update(num=2),
        # an item of a column has no start and no end
        lambda s: s["ramp"]["items"][0].update(end=1),
        lambda s: s["ramp"]["items"][0].update(start=0),
        # a time column instead of a duration
        lambda s: s["ramp"].update(duration=1.0, table={"file": "a", "time_column": 1}),
    ]
    for change in cases:
        changed = copy.deepcopy(document)
        change(changed["commands"][-2])
        assert schema_errors(changed), change
    # a factor only of a column, and the increments without a table
    linear = bar({"command": "step.add", "name": "a", "ramp": {"items": []}})
    assert schema_errors(linear)
    factor = {"target": "move", "end": 1, "factor": 2}
    assert schema_errors(bar(table_step([factor])))


def test_the_script_reads_the_table_once():
    document = bar(
        table_step(
            [{"target": "move", "column": 2, "factor": 0.5}],
            time_column=1,
            decimal="comma",
        )
    )
    script = codegen(document)
    assert (
        'table_cycles = read_table("history.csv", columns=[2, 1], decimal="comma")'
        in script
    )
    assert "ramp_cycles = 0.5 * table_cycles[:, 0]" in script
    assert "time_step: StepTimes(time_step, times=table_cycles[:, 1])" in script
    assert script.count("def read_table(") == 1
    # a script without a table has no helper of tables
    assert "read_table" not in codegen(bar(step_linear()))


def step_linear():
    return {
        "command": "step.add",
        "name": "pull",
        "ramp": {"num": 2, "items": [{"target": "move", "end": 0.5}]},
    }


def test_an_item_from_start_to_end_goes_over_the_rows_of_a_table():
    document = bar(
        table_step(
            [
                {"target": "move", "column": 2},
                {"target": "fixed", "start": 0, "end": 0.1},
            ]
        )
    )
    script = codegen(document)
    assert "fem.math.linsteps([0, 0.1], num=len(table_cycles) - 1)" in script


def test_columns_per_component_and_of_a_constraint_in_local_coordinates():
    document = bar(
        table_step([{"target": "move", "column": [3, 2], "factor": 2}]),
    )
    find = {c["name"]: c for c in document["commands"]}
    find["move"]["constrained"] = ["x", "z"]
    script = codegen(document)
    assert "ramp_cycles = 2 * table_cycles[:, [0, 1]]" in script

    # a Cartesian constraint of the directions 1 and 3: 0 of the free direction 2
    document = bar(table_step([{"target": "slide", "column": 2}]))
    document["commands"].insert(
        -2,
        {
            "command": "cartesian.add",
            "name": "slide",
            "points": "right",
            "constrained": ["1", "3"],
            "e1": [1, 0, 0],
        },
    )
    script = codegen(document)
    expected = (
        "np.column_stack([table_cycles[:, 0], np.zeros(len(table_cycles)), "
        "table_cycles[:, 0]])"
    )
    assert expected in script


def test_the_ramp_of_a_table_is_that_of_felupe(folder):
    document = bar(
        table_step([{"target": "move", "column": 2, "factor": 0.5}], time_column=1),
        jobs=[job("job_1", ["cycles"])],
    )
    namespace = run(document)
    forces = np.array(namespace["job_1"].y)[:, 0]
    move = 0.5 * np.array([0.0, 0.5, 1.0, 1.0, 0.0])
    times = np.array([0.0, 1.0, 2.0, 12.0, 13.0])
    assert np.allclose(forces, reference((move, times)), rtol=1e-8, atol=1e-12)
    # the force relaxes while the bar is held
    assert forces[3] < forces[2]
    assert namespace["time_step"].time_old == pytest.approx(13.0)


def test_a_table_without_a_time_column_takes_the_duration(folder):
    step = table_step([{"target": "move", "column": 2}])
    step["ramp"]["duration"] = 8.0
    namespace = run(bar(step))
    # five rows: four increments of 2 s
    assert len(namespace["cycles"].ramp[namespace["time_step"]]) == 5
    assert namespace["time_step"].time_old == pytest.approx(8.0)


def test_the_table_is_a_file_of_the_project(folder):
    document = bar(table_step([{"target": "move", "column": 2}]))
    assert file_names(document["commands"]) == ["history.csv"]
    # a new table is a new model of the kept states of the jobs (#576)
    before = keys_of(document["commands"], ["job_1"], folder)
    (folder / "history.csv").write_text(HISTORY.replace("13,0;0,0", "13,0;0,1"))
    after = keys_of(document["commands"], ["job_1"], folder)
    assert before["job_1"] != after["job_1"]


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (
            lambda s: s["ramp"]["items"][0].update(column=4),
            "The table has 3 columns, not the column 4.",
        ),
    ],
)
def test_a_wrong_column_fails_when_the_script_runs(folder, change, message):
    step = table_step([{"target": "move", "column": 2}])
    change(step)
    with pytest.raises(ValueError, match=message):
        run(bar(step))


def test_the_app_reads_a_table_with_its_step():
    "The request inspect-table: the format, the used columns and their values."
    from felupe_studio.tables import measure

    step = {
        "command": "step.add",
        "name": "cycles",
        "ramp": {
            "table": {"file": "history.csv", "time_column": 1},
            "items": [{"target": "move", "column": 2, "factor": 0.001}],
        },
    }
    info = measure(HISTORY, step)
    assert info["used_columns"] == [2, 1]
    assert (info["rows"], info["used"], info["header"]) == (6, 5, 3)
    assert info["values"] == [[0, 0.5, 1, 1, 0], [0, 1, 2, 12, 13]]
    assert info["last"] == [0, 13]
    assert info["sampled"] is None
    step["ramp"]["items"][0]["column"] = 4
    info = measure(HISTORY, step)
    assert info["error"] == "The table has 3 columns, not the column 4."
    assert info["used"] == 0


def test_a_long_table_is_sampled_with_its_first_and_last_row():
    from felupe_studio.tables import sampled

    assert sampled(3, points=5) == [0, 1, 2]
    rows = sampled(10_001, points=2000)
    assert len(rows) == 2000
    assert (rows[0], rows[-1]) == (0, 10_000)
    assert rows == sorted(set(rows))
