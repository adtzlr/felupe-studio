"""The requests of the app (#311): one layer for the Pyodide worker and the local
runtime of felupe-studio serve, tested in CPython on both paths."""

import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from felupe_studio.frames import decode, encode, restore
from felupe_studio.requests import handle, handle_frame

GOLDEN = Path(__file__).parent / "golden" / "cube_yeoh"
DOCUMENT = (GOLDEN / "commands.json").read_text(encoding="utf-8")
MESH = (GOLDEN / "cube.vtu").read_bytes()


class JsBuffer:
    """A JavaScript ``Uint8Array`` as Pyodide passes it to Python: its bytes by
    ``to_bytes()``."""

    def __init__(self, data):
        self.data = bytes(data)

    def to_bytes(self):
        return self.data


def local(request):
    """The answers of the local runtime: handle() in its process."""
    messages = []
    handle(request, messages.append)
    return messages


def pyodide(request):
    """The answers of the Pyodide worker: a frame of encodeFrame() in, the parts of
    a frame out (``send(text, buffers)``), restored like ``restore()`` of the app."""
    frame = encode(request)
    frame = frame if isinstance(frame, str) else JsBuffer(frame)
    messages = []
    handle_frame(
        frame, lambda text, buffers: messages.append(restore(json.loads(text), buffers))
    )
    return messages


@pytest.fixture(params=[local, pyodide])
def answers(request):
    return request.param


def test_the_requests_of_the_app(answers, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    # files stay in the folder of the session
    assert answers(
        {"type": "write-file", "id": 1, "name": "../cube.vtu", "data": MESH}
    ) == [{"type": "done", "id": 1}]
    assert (tmp_path / "cube.vtu").read_bytes() == MESH

    [info] = answers({"type": "inspect-mesh", "id": 2, "name": "cube.vtu"})
    assert info["type"] == "mesh-info" and info["info"]["points"] > 0
    surface = info["surfaces"]["hexahedron"]
    assert isinstance(surface["positions"], bytes) and surface["cells"] > 0
    # the message travels as a binary frame
    assert decode(encode(info))["surfaces"] == info["surfaces"]
    # cut (#395): the kept cells of the mesh, with the triangles of the outer surface
    cut = {"axis": "x", "value": 0.5, "half": "+"}
    [half] = answers({"type": "inspect-mesh", "id": 2, "name": "cube.vtu", "cut": cut})
    assert half["info"] == info["info"] and surface["sources"] is None
    assert len(half["surfaces"]["hexahedron"]["sources"]) > 0

    [checked] = answers({"type": "check", "id": 12, "document": DOCUMENT})
    report = json.loads(checked["text"])
    assert report["ok"] and report["cells"]["total"] > 0

    [script] = answers({"type": "script", "id": 3, "document": DOCUMENT})
    assert "import felupe as fem" in script["text"]
    [view] = answers({"type": "script-view", "id": 4, "document": DOCUMENT})
    assert "job_1" in json.loads(view["text"])["lines"]

    live = {"quantity": "displacement", "interval": 0, "budget": 1}
    run = answers({"type": "run", "id": 5, "document": DOCUMENT, "live": live})
    events = [m["event"]["event"] for m in run if m["type"] == "job-progress"]
    assert events[0] == "start" and "substep" in events and "finished" in events
    scenes = [m["event"]["scene"] for m in run if "scene" in m.get("event", {})]
    assert scenes and isinstance(scenes[0]["surfaces"][0]["values"], bytes)
    assert run[-1]["type"] == "job-result"
    assert run[-1]["results"]["job_1"]["substeps"] == 6
    # the chosen jobs (#574): an unknown one is an error of the request
    chosen = {"type": "run", "id": 7, "document": DOCUMENT, "jobs": ["job_1"]}
    assert list(answers(chosen)[-1]["results"]) == ["job_1"]
    [error] = answers({**chosen, "jobs": ["none"]})
    assert error["type"] == "error" and "No job 'none'" in error["message"]

    [scene] = answers(
        {
            "type": "result",
            "id": 6,
            "job": "job_1",
            "substep": 4,
            "quantity": "displacement",
        }
    )
    assert scene["type"] == "result-scene" and scene["scene"]["surfaces"]
    # cut through the undeformed model (#395): fewer triangles than outside
    cut = {"axis": "x", "value": 0.5, "half": "+"}
    [cut_scene] = answers(
        {
            "type": "result",
            "id": 6,
            "job": "job_1",
            "substep": 4,
            "quantity": "displacement",
            "cut": cut,
        }
    )
    [plain], [half] = scene["scene"]["surfaces"], cut_scene["scene"]["surfaces"]
    assert 0 < len(half["triangles"]) != len(plain["triangles"])
    assert cut_scene["scene"]["range"] == scene["scene"]["range"]
    [ranges] = answers(
        {"type": "result-ranges", "id": 7, "job": "job_1", "quantity": "displacement"}
    )
    assert len(json.loads(ranges["text"])["range"]) == 6
    [vtu] = answers(
        {
            "type": "export-results",
            "id": 8,
            "job": "job_1",
            "format": "vtu",
            "substep": 4,
        }
    )
    assert vtu["type"] == "bytes" and vtu["data"].startswith(b"<?xml")
    [mesh] = answers(
        {"type": "export-mesh", "id": 9, "file": "cube.vtu", "format": "vtk"}
    )
    assert mesh["type"] == "bytes" and b"vtk" in mesh["data"][:100].lower()

    # an error has the traceback, like the worker
    [error] = answers({"type": "inspect-mesh", "id": 10, "name": ".."})
    assert error["type"] == "error" and error["id"] == 10
    assert error["message"].startswith("Traceback")
    assert "Invalid file name '..'." in error["message"]
    [unknown] = answers({"type": "init", "id": 11})
    assert "Unknown request 'init'." in unknown["message"]

    # the benchmark of the spike, also in single precision (ADR 0016)
    *progress, result, done = answers(
        {"type": "benchmark", "id": 13, "sizes": [2], "precision": "single"}
    )
    assert progress[0]["type"] == "progress" and done == {"type": "done", "id": 13}
    assert result["result"]["precision"] == "single" and result["result"]["dofs"] == 24
    # of a way of u-p-J (#420)
    *_, result, _ = answers(
        {"type": "benchmark", "id": 14, "sizes": [2], "formulation": "u-p-J-mixed"}
    )
    assert result["result"]["formulation"] == "u-p-J-mixed"
    assert result["result"]["dofs"] == 24 + 2


def test_scripts_make_meshes(answers, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    script = "import felupe as fem\nmesh = fem.Cube(n=n)\n"
    answers({"type": "write-file", "id": 1, "name": "cube.py", "data": script.encode()})
    request = {"type": "make-mesh", "id": 2, "file": "cube.py", "parameters": {"n": 3}}
    [info] = answers(request)
    assert info["info"]["points"] == 27
    [half] = answers({**request, "cut": {"axis": "y", "value": 0.5, "half": "-"}})
    assert half["surfaces"]["hexahedron"]["sources"] is not None
    [broken] = answers({**request, "parameters": {}})
    assert "traceback" in broken["info"]


def test_scripts_of_materials_run_once(answers, tmp_path, monkeypatch):
    # the script of a material with the parameters, before a job (#423)
    monkeypatch.chdir(tmp_path)
    script = "import felupe as fem\numat = fem.NeoHooke(mu=mu, bulk=bulk)\n"
    answers({"type": "write-file", "id": 1, "name": "soft.py", "data": script.encode()})
    request = {"type": "inspect-material", "id": 2, "file": "soft.py"}
    [info] = answers({**request, "parameters": {"mu": 1, "bulk": 50}})
    assert info["type"] == "text" and info["id"] == 2
    assert json.loads(info["text"]) == {
        "file": "soft.py",
        "type": "NeoHooke",
        "statevars": 0,
    }
    # its error is the answer, not an error of the request
    [broken] = answers({**request, "parameters": {"mu": 1}})
    assert broken["type"] == "text"
    assert json.loads(broken["text"])["error"] == (
        "NameError: name 'bulk' is not defined"
    )


def test_strain_energy_functions_of_materials(answers, tmp_path, monkeypatch):
    # the function of a file with the values of its material (#424)
    monkeypatch.chdir(tmp_path)
    script = (
        "import tensortrax.math as tm\n\n\ndef strain_energy(C, mu):\n"
        "    return mu / 2 * (tm.linalg.det(C) ** (-1 / 3) * tm.trace(C) - 3)\n"
    )
    answers({"type": "write-file", "id": 1, "name": "soft.py", "data": script.encode()})
    material = {
        "command": "material.script",
        "name": "soft",
        "kind": "hyperelastic",
        "file": "soft.py",
        "arguments": {"mu": 1.0},
    }
    request = {"type": "inspect-material", "id": 2, "file": "soft.py"}
    [info] = answers({**request, "parameters": {}, "material": material})
    assert json.loads(info["text"]) == {
        "file": "soft.py",
        "functions": {
            "strain_energy": {"arguments": [{"name": "mu"}], "statevars": False}
        },
        "type": "Hyperelastic(strain_energy)",
        "statevars": 0,
    }


def test_materials_of_files_after_felupe_without_tensortrax(tmp_path):
    # like the worker: FElupe is imported before the wheel of tensortrax is loaded,
    # which the worker loads before the first run of a material of a file (ADR 0025)
    code = f"""
import json, os, shutil, sys
from importlib.resources import files
sys.modules["tensortrax"] = None
import felupe as fem
from felupe_studio.requests import handle
assert not hasattr(fem, "Hyperelastic")
del sys.modules["tensortrax"]
os.chdir({str(tmp_path)!r})
answers = []
for kind, arguments in [
    ("constitutive", None),
    ("strain", {{"E": 210000.0, "nu": 0.3}}),
    ("hyperelastic", {{"mu": 1.0}}),
]:
    name = "material_" + kind + ".py"
    shutil.copy(files("felupe_studio") / "templates" / name, name)
    material = {{"command": "material.script", "name": kind, "kind": kind,
        "file": name, "arguments": arguments}}
    request = {{"type": "inspect-material", "id": 1, "file": name,
        "parameters": {{"mu": 1.0, "bulk": 50.0}}, "material": material}}
    handle(request, answers.append)
print(json.dumps(answers))
"""
    run = subprocess.run(
        [sys.executable, "-c", code], check=True, capture_output=True, text=True
    )
    answers = json.loads(run.stdout)
    assert [a["type"] for a in answers] == ["text"] * 3
    infos = [json.loads(a["text"]) for a in answers]
    assert [(i["type"], "error" in i) for i in infos] == [
        ("NeoHooke", False),
        ("MaterialStrain(material)", False),
        ("Hyperelastic(strain_energy)", False),
    ]


def test_tools_make_meshes(answers):
    # the meshes of the tools of FElupe (ADR 0019): the commands of the tools with
    # the values of their expressions; a line is a construction mesh with its lines
    line = {"command": "mesh.generate", "name": "edge", "tool": "Line"}
    request = {
        "type": "generate-mesh",
        "id": 1,
        "commands": [{**line, "parameters": {"a": 0, "b": 2, "n": 5}}],
        "name": "edge",
    }
    [info] = answers(request)
    assert info["info"]["dimension"] == {"points": 1, "cells": 1, "cell_type": "line"}
    assert info["info"]["solids"] == []
    assert list(info["surfaces"]) == ["line"]
    cube = {"command": "mesh.generate", "name": "block", "tool": "Cube"}
    parameters = {"a": [0, 0, 0], "b": [2, 1, 1], "n": [3, 2, 2]}
    [info] = answers(
        {**request, "commands": [{**cube, "parameters": parameters}], "name": "block"}
    )
    [solid] = info["info"]["solids"]
    assert solid["cell_type"] == "hexahedron" and solid["cells"] == 2
    cut = {"axis": "z", "value": 0.5, "half": "+"}
    commands = [{**cube, "parameters": parameters}]
    [half] = answers({**request, "commands": commands, "name": "block", "cut": cut})
    assert half["surfaces"]["hexahedron"]["sources"] is not None
    assert solid["bounds"] == [[0, 0, 0], [2, 1, 1]]
    # exported like a mesh file, with the commands of its tools
    export = {"type": "export-mesh", "id": 2, "file": "block", "format": "vtk"}
    [data] = answers({**export, "commands": [{**cube, "parameters": parameters}]})
    assert data["type"] == "bytes" and b"CELLS" in bytes(data["data"])


def test_results_of_a_file(answers, tmp_path, monkeypatch):
    # the results of a job exported as XDMF, imported again (#414)
    monkeypatch.chdir(tmp_path)
    answers({"type": "write-file", "id": 1, "name": "cube.vtu", "data": MESH})
    answers({"type": "run", "id": 2, "document": DOCUMENT})
    export = {"type": "export-results", "id": 3, "job": "job_1", "format": "xdmf"}
    # the XDMF file and the HDF5 file of its data in a ZIP archive (#659)
    [exported] = answers({**export, "name": "cube-job_1"})
    with zipfile.ZipFile(io.BytesIO(bytes(exported["data"]))) as archive:
        assert sorted(archive.namelist()) == ["cube-job_1.h5", "cube-job_1.xdmf"]
    request = {"type": "import-results", "id": 4, "name": "cube-job_1.xdmf.zip"}
    [text] = answers({**request, "data": exported["data"]})
    assert text["type"] == "text" and text["id"] == 4
    description = json.loads(text["text"])
    assert description["job"] == "cube-job_1" and description["substeps"] == 6
    [scene] = answers(
        {
            "type": "result",
            "id": 5,
            "job": "cube-job_1",
            "substep": 5,
            "quantity": "stress_mises",
        }
    )
    assert scene["scene"]["surfaces"][0]["name"] == "body"
    # a file of other content: an error, with the traceback
    [error] = answers({**request, "data": b"no results"})
    assert error["type"] == "error"
    assert "cube-job_1.xdmf.zip is not an XDMF time series." in error["message"]


def test_results_of_a_file_with_its_data_files(answers, tmp_path, monkeypatch):
    # the data of an XDMF file in an HDF5 file next to it, e.g. of FElupe (#659)
    import meshio
    import numpy as np

    monkeypatch.chdir(tmp_path)
    points = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1.0]])
    with meshio.xdmf.TimeSeriesWriter("result.xdmf") as writer:
        writer.write_points_cells(points, [("tetra", np.array([[0, 1, 2, 3]]))])
        writer.write_data(0.0, {"Displacement": 0.1 * points}, {})
    request = {"type": "import-results", "id": 1, "name": "result.xdmf"}
    request["data"] = (tmp_path / "result.xdmf").read_bytes()
    [error] = answers(request)
    assert "result.xdmf keeps its data in result.h5" in error["message"]
    files = {"result.h5": (tmp_path / "result.h5").read_bytes()}
    [text] = answers({**request, "files": files})
    description = json.loads(text["text"])
    assert description["sections"] == ["Section 0"]
    assert description["quantities"][0] == "displacement"


def test_both_paths_give_the_same_messages(tmp_path, monkeypatch):
    """The worker and the local runtime get the same messages, bytes included."""
    monkeypatch.chdir(tmp_path)
    write = {"type": "write-file", "id": 1, "name": "cube.vtu", "data": MESH}
    assert local(write) == pyodide(write)
    for request in (
        {"type": "inspect-mesh", "id": 2, "name": "cube.vtu"},
        {"type": "script", "id": 3, "document": DOCUMENT},
        {"type": "export-mesh", "id": 4, "file": "cube.vtu", "format": "vtk"},
        {"type": "unknown", "id": 5},
    ):
        expected = local(request)
        assert pyodide(request) == expected
        assert [decode(encode(m)) for m in expected] == expected


def test_the_checks_need_jsonschema(monkeypatch):
    """Pyodide has no jsonschema: the checks of the mesh data are local only."""
    monkeypatch.setitem(sys.modules, "jsonschema", None)
    [error] = pyodide({"type": "check", "id": 1, "document": DOCUMENT})
    assert error["type"] == "error" and error["id"] == 1
    assert "need the local runtime of felupe-studio serve" in error["message"]


def test_force_stretch_curves_of_a_material(answers):
    # the curves of a hyperelastic material with the values of its parameters (#644)
    material = {
        "command": "material.add",
        "name": "rubber",
        "model": "Yeoh",
        "parameters": {"C10": 0.5, "C20": -0.1, "C30": 0.02},
    }
    [answer] = answers({"type": "material-curves", "id": 3, "material": material})
    assert answer["type"] == "text" and answer["id"] == 3
    result = json.loads(answer["text"])
    assert result["incompressible"] is True
    assert [c["load_case"] for c in result["curves"]] == ["ux", "ps", "bx"]
    # a material without curves is an error of the request
    linear = {**material, "model": "LinearElastic", "parameters": {"E": 1, "nu": 0.3}}
    [error] = answers({"type": "material-curves", "id": 4, "material": linear})
    assert error["type"] == "error" and "no force-stretch curves" in error["message"]
    # a time-dependent material in the cycles of the loading of the request (#683)
    viscoelastic = {**material, "model": "FiniteStrainViscoelastic"}
    viscoelastic["parameters"] = {"mu": 1.0, "eta": 1.0}
    request = {"type": "material-curves", "id": 5, "material": viscoelastic}
    loading = {"rate": 2.0, "amplitude": "increasing", "maximum": 2.0}
    [answer] = answers({**request, "loading": loading})
    result = json.loads(answer["text"])
    assert result["loading"] == {**loading, "minimum": 0.7}
    assert max(result["curves"][0]["stretch"]) == 2.0
    # the chosen load cases at the fine resolution (#704)
    chosen = {"load_cases": ["ux"], "resolution": "fine"}
    [answer] = answers({**request, **chosen})
    [ux] = json.loads(answer["text"])["curves"]
    assert ux["load_case"] == "ux" and len(ux["stretch"]) == 217


def test_a_measurement_of_a_csv_file(answers, tmp_path, monkeypatch):
    # a measurement of a CSV file next to the project (ADR 0029), written to the
    # folder of the session by write-file
    monkeypatch.chdir(tmp_path)
    data = "Weg;Kraft\nmm;N\n0;0\n25;40\n".encode("latin-1")
    [done] = answers({"type": "write-file", "id": 1, "name": "ux.csv", "data": data})
    assert done["type"] == "done"
    measurement = {
        "command": "measurement.import",
        "name": "tension",
        "file": "ux.csv",
        "load_case": "ux",
        "x_column": 1,
        "x_quantity": "displacement",
        "gauge_length": 50,
        "y_column": 2,
        "y_quantity": "force",
        "area": 20,
    }
    request = {"type": "inspect-measurement", "id": 2, "measurement": measurement}
    [answer] = answers(request)
    assert answer["type"] == "text" and answer["id"] == 2
    info = json.loads(answer["text"])
    assert info["columns"] == ["Weg (mm)", "Kraft (N)"]
    assert info["stretch"] == [1.0, 1.5] and info["stress"] == [0.0, 2.0]
    # a column that is not in the file is an error of the measurement, with the
    # format of the file
    wrong = {**measurement, "y_column": 4}
    request = {"type": "inspect-measurement", "id": 3, "measurement": wrong}
    info = json.loads(answers(request)[0]["text"])
    assert info["delimiter"] == "semicolon" and "not the column 4" in info["error"]
    # a missing file is an error of the request
    missing = {**measurement, "file": "../missing.csv"}
    request = {"type": "inspect-measurement", "id": 4, "measurement": missing}
    [error] = answers(request)
    assert error["type"] == "error" and "missing.csv" in error["message"]


def test_a_table_of_a_step(answers, tmp_path, monkeypatch):
    # the table of the ramp of a step (#684), a CSV file next to the project
    monkeypatch.chdir(tmp_path)
    data = "Zeit;Weg\ns;mm\n0;0\n1;0,5\n2;1\n".encode("latin-1")
    answers({"type": "write-file", "id": 1, "name": "history.csv", "data": data})
    step = {
        "command": "step.add",
        "name": "cycles",
        "ramp": {
            "table": {"file": "history.csv", "time_column": 1},
            "items": [{"target": "move", "column": 2}],
        },
    }
    [answer] = answers({"type": "inspect-table", "id": 2, "step": step})
    assert answer["type"] == "text" and answer["id"] == 2
    info = json.loads(answer["text"])
    assert info["columns"] == ["Zeit (s)", "Weg (mm)"]
    assert info["used_columns"] == [2, 1] and info["used"] == 3
    assert info["values"] == [[0.0, 0.5, 1.0], [0.0, 1.0, 2.0]]
    # a column that is not in the file is an error of the table, with its format
    step["ramp"]["items"][0]["column"] = 4
    info = json.loads(
        answers({"type": "inspect-table", "id": 3, "step": step})[0]["text"]
    )
    assert info["decimal"] == "comma" and "not the column 4" in info["error"]


def test_a_fit_of_a_material(answers, tmp_path, monkeypatch):
    # the parameters of a material fitted on a measurement of the project (#646)
    monkeypatch.chdir(tmp_path)
    rows = "\n".join(f"{s};{2 * (s - 1 / s**2)}" for s in (1.0, 1.5, 2.0, 2.5, 3.0))
    data = f"l;P\n{rows}\n".encode()
    answers({"type": "write-file", "id": 1, "name": "ux.csv", "data": data})
    measurement = {
        "command": "measurement.import",
        "name": "tension",
        "file": "ux.csv",
        "load_case": "ux",
        "x_column": 1,
        "x_quantity": "stretch",
        "y_column": 2,
        "y_quantity": "stress",
    }
    material = {
        "command": "material.add",
        "name": "rubber",
        "model": "NeoHooke",
        "parameters": {"mu": 0.5},
    }
    request = {
        "type": "fit-material",
        "id": 2,
        "material": material,
        "measurements": [measurement],
        "fitted": ["mu"],
        "relative": True,
    }
    [answer] = answers(request)
    result = json.loads(answer["text"])
    assert result["values"]["mu"] == pytest.approx(2.0, rel=1e-4)
    assert result["points"] == {"ux": 5} and result["relative"] is True
    # the curves of a material up to the stretches of the measurements
    request = {"type": "material-curves", "id": 3, "material": material}
    request["ranges"] = {"ux": [1.0, 3.0]}
    [answer] = answers(request)
    ux = json.loads(answer["text"])["curves"][0]
    assert ux["stretch"][-1] == 3.0
