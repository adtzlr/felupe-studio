"""The measurements of CSV files of the load cases of materials (#646, ADR 0029)."""

import copy
import json
from pathlib import Path

import numpy as np
import pytest

from felupe_studio import commands
from felupe_studio.codegen import codegen
from felupe_studio.measurements import detect, inspect, measure, reduce, reversals

DATA = Path(__file__).parent / "data"

UX = {
    "command": "measurement.import",
    "name": "tension",
    "file": "tension.csv",
    "load_case": "ux",
    "x_column": 1,
    "x_quantity": "stretch",
    "y_column": 2,
    "y_quantity": "stress",
}


@pytest.mark.parametrize(
    "text, delimiter, decimal",
    [
        ("l;P\n1,0;0,0\n1,5;0,7\n", "semicolon", "comma"),
        ("l;P\n1.0;0.0\n1.5;0.7\n", "semicolon", "point"),
        ("l\tP\n1,0\t0,0\n1,5\t0,7\n", "tab", "comma"),
        ("l,P\n1.0,0.0\n1.5,0.7\n", "comma", "point"),
        ('"l","P"\n"1.0","0.0"\n"1.5","0.7"\n', "comma", "point"),
        ("l P\n1.0 0.0\n1.5   0.7\n", "space", "point"),
        ("1.0E+00 0.0E+00\n1.5E+00 7.0E-01\n", "space", "point"),
    ],
)
def test_the_format_of_a_file_is_detected(text, delimiter, decimal):
    info = measure(text, UX)
    assert (info["delimiter"], info["decimal"]) == (delimiter, decimal)
    assert info["stretch"] == [1.0, 1.5] and info["stress"] == [0.0, 0.7]


def test_the_header_of_a_file():
    # an export with a title, the names and the units of the columns
    text = "Zugversuch 3\n\nZeit;Weg;Kraft\ns;mm;N\n0;0;0\n1;1,5;2\n"
    fmt = detect(text)
    assert fmt["header"] == 3
    assert fmt["columns"] == ["Zeit (s)", "Weg (mm)", "Kraft (N)"]
    # a file without a header has no names of the columns
    assert detect("1;2\n3;4\n")["columns"] == []


def test_the_format_of_the_command():
    # a header row of numbers (e.g. the gauge length) is skipped by the command
    text = "50;20\n0;0\n25;40\n"
    command = {**UX, "x_quantity": "displacement", "gauge_length": 50}
    command |= {"y_quantity": "force", "area": 20, "skip_rows": 1}
    info = measure(text, command)
    assert info["header"] == 1 and info["rows"] == 2
    assert info["stretch"] == [1.0, 1.5] and info["stress"] == [0.0, 2.0]
    # a delimiter and a decimal separator of the command
    text = "1,0;0,0\n1,5;0,7\n"
    info = measure(text, {**UX, "delimiter": "semicolon", "decimal": "point"})
    assert "error" in info


def test_rows_without_numbers_are_dropped():
    text = "l;P;note\n1.0;0.0;start\n1.2;;\n1.3;nan;\n1.5;0.7;end\nEnd of test\n"
    info = measure(text, UX)
    assert info["rows"] == 5 and info["used"] == 2
    assert info["stretch"] == [1.0, 1.5]


@pytest.mark.parametrize(
    "change, stretch, stress",
    [
        ({"x_quantity": "strain"}, [1.0, 1.5], [0.0, 2.0]),
        ({"x_quantity": "strain_percent"}, [1.0, 1.005], [0.0, 2.0]),
        ({"x_quantity": "displacement", "gauge_length": 0.25}, [1.0, 3.0], [0, 2]),
        ({"y_quantity": "force", "area": 4}, [0.0, 0.5], [0.0, 0.5]),
        ({"factor": 1000}, [0.0, 0.5], [0.0, 2000.0]),
    ],
)
def test_the_quantities_of_the_axes(change, stretch, stress):
    info = measure("0;0\n0.5;2\n", {**UX, **change})
    assert np.allclose(info["stretch"], stretch)
    assert np.allclose(info["stress"], stress)


@pytest.mark.parametrize(
    "change, message",
    [
        ({"x_column": 3}, "not the column 3 of the horizontal axis"),
        ({"y_column": 5}, "not the column 5 of the vertical axis"),
        ({"x_quantity": "displacement"}, "gauge length 'None' is not a number"),
        ({"y_quantity": "force", "area": "A"}, "area 'A' is not a number"),
        ({"factor": 0}, "factor must be positive"),
    ],
)
def test_errors_of_a_measurement(change, message):
    info = measure("l;P\n1;0\n2;1\n", {**UX, **change})
    assert message in info["error"]
    # with the format of the file
    assert info["columns"] == ["l", "P"] and info["rows"] == 2


def test_a_file_without_numbers():
    assert measure("", UX)["error"] == "The file has no rows of numbers."
    assert measure("a;b\nc;d\n", UX)["error"] == "The columns have no numbers."


def test_the_reversals_of_a_noisy_measurement():
    # two cycles of increasing peaks, with the noise of a test machine
    t = np.linspace(0, 1, 4001)
    stretch = np.interp(t, [0, 0.25, 0.5, 0.75, 1], [1, 2, 1, 3, 1])
    noisy = stretch + np.random.default_rng(1).normal(0, 1e-3, t.size)
    assert np.allclose(t[reversals(noisy)], [0.25, 0.5, 0.75], atol=0.005)


def test_a_reduced_measurement_keeps_its_peaks():
    t = np.linspace(0, 1, 10001)
    stretch = np.interp(t, np.linspace(0, 1, 7), [1, 1.5, 1, 2, 1, 2.5, 1])
    stress = stretch - 1 / stretch**2
    kept = reduce(stretch, stress)
    assert len(kept) <= 200 and kept == sorted(set(kept))
    assert kept[0] == 0 and kept[-1] == 10000
    # the peaks and the valleys of the cycles stay
    peaks = np.round(np.arange(1, 6) / 6 * 10000).astype(int)
    assert set(peaks.tolist()) <= set(kept)
    # the points are spread along the path, not crowded at the end
    assert np.diff(stretch[kept]).std() < 0.1


def test_a_short_measurement_is_kept():
    assert reduce([1.0, 1.1, 1.2], [0, 1, 2]) == [0, 1, 2]


def test_a_large_file_of_a_test_machine(tmp_path):
    # an export of Excel in German: Latin-1, semicolons, decimal commas
    t = np.linspace(0, 1, 20000)
    stretch = 1 + 2 * np.abs(np.sin(3 * np.pi * t)) * t
    force = 20 * (stretch - 1 / stretch**2)
    columns = zip(t, (stretch - 1) * 50, force, strict=True)
    rows = [f"{a:.4f};{b:.4f};{c:.5f}" for a, b, c in columns]
    text = "Prüfung;Weg;Kraft\ns;mm;N\n" + "\n".join(rows).replace(".", ",")
    path = tmp_path / "tension.csv"
    path.write_bytes(text.encode("latin-1"))
    command = {**UX, "x_column": 2, "x_quantity": "displacement", "gauge_length": 50}
    command |= {"y_column": 3, "y_quantity": "force", "area": 20}
    info = inspect(path, command)
    assert info["columns"] == ["Prüfung (s)", "Weg (mm)", "Kraft (N)"]
    assert info["rows"] == info["used"] == 20000
    assert len(info["stretch"]) <= 200
    assert max(info["stretch"]) == pytest.approx(stretch.max(), abs=1e-3)


@pytest.fixture
def document():
    document = json.loads((DATA / "two_sections.json").read_text(encoding="utf-8"))
    measurement = {
        **UX,
        "x_quantity": "displacement",
        "gauge_length": "L",
        "y_quantity": "force",
        "area": 20,
    }
    parameter = {"command": "parameter.add", "name": "L", "value": "50"}
    document["commands"][:0] = [parameter]
    document["commands"].append(measurement)
    return document


def test_a_measurement_is_a_file_of_the_project(document):
    assert commands.errors(document) == []
    assert "tension.csv" in commands.file_names(document["commands"])


@pytest.mark.parametrize(
    "change",
    [
        {"gauge_length": None},
        {"area": None},
        {"load_case": "sh"},
        {"x_column": 0},
        {"area": 0},
        {"delimiter": "pipe"},
    ],
)
def test_schema_errors_of_a_measurement(document, change):
    measurement = document["commands"][-1]
    for key, value in change.items():
        if value is None:
            measurement.pop(key)
        else:
            measurement[key] = value
    assert commands.errors(document)
    # a stretch and a stress need neither a gauge length nor an area
    for key in ("gauge_length", "area"):
        measurement.pop(key, None)
    measurement |= {"x_quantity": "stretch", "y_quantity": "stress"}
    measurement |= {"load_case": "ux", "x_column": 1, "delimiter": "tab"}
    assert commands.errors(document) == []
    measurement["area"] = 20
    assert commands.errors(document)


def test_a_measurement_is_not_a_part_of_the_script(document):
    # the measurements are of the properties and the fit, not of the jobs
    plain = copy.deepcopy(document)
    plain["commands"].pop()
    assert codegen(document) == codegen(plain)
    assert "tension" not in codegen(document)
