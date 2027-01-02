"""The MCP server of FElupe Studio (#239): its tools on a project built command by
command, on the samples, and the protocol with the client of the SDK."""

import asyncio
import json
import shutil
import sys
import zipfile
from pathlib import Path

import meshio
import numpy as np
import pytest

pytest.importorskip("mcp")

from mcp import Client, StdioServerParameters  # noqa: E402
from mcp.server.mcpserver.exceptions import ToolError  # noqa: E402

from felupe_studio import capabilities, codegen  # noqa: E402
from felupe_studio.mcp import Session, main, schema, server  # noqa: E402

GOLDEN = Path(__file__).parent / "golden"
SAMPLES = Path(__file__).parents[1] / "app" / "samples"
PLATE = SAMPLES / "04_plastic-plate"
DATA = Path(__file__).parent / "data"
BASE = json.loads((DATA / "two_sections.json").read_text(encoding="utf-8"))


def test_schema_of_the_commands():
    overview = schema()
    names = [c["command"] for c in overview["commands"]]
    assert {"mesh.import", "material.add", "section.add", "job.add"} <= set(names)
    assert all(c["description"] for c in overview["commands"])
    # a command with the definitions it references
    material = schema("material.add")
    assert material["$ref"] == "#/$defs/MaterialAdd"
    assert {"MaterialNeoHooke", "Name"} <= set(material["$defs"])
    # the own color of a section and of a cell set (#376), like that of a mesh
    for command in ("section.add", "cellset.from_tag", "cellset.from_file"):
        assert "Color" in schema(command)["$defs"]
    with pytest.raises(ToolError, match="Unknown command 'mesh.load'"):
        schema("mesh.load")


def test_build_solve_and_save(tmp_path):
    # the uniaxial tension of a cube of the golden case cube_yeoh, command by command
    document = json.loads((GOLDEN / "cube_yeoh" / "commands.json").read_text())
    session = Session()
    with pytest.raises(ToolError, match="No project"):
        session.add_command(document["commands"][0])
    folder = tmp_path / "cube"
    summary = session.new_project(folder, "cube")
    assert summary["project"] == str(folder / "cube.felupe.json")
    shutil.copy(GOLDEN / "cube_yeoh" / "cube.vtu", folder)
    info = session.inspect_mesh("cube.vtu")
    assert info["solids"][0]["cell_type"] == "hexahedron"

    mesh, cells, material, section, *rest = document["commands"]
    for command in (mesh, cells):
        assert session.add_command(command)["errors"] == []
    # a command that does not fit its schema is not added
    with pytest.raises(ToolError, match="Not added"):
        session.add_command({**material, "parameters": {"C10": "soft"}})
    # a reference to a later command is an error, fixed by adding it before
    issues = session.add_command(section)
    assert any("unknown material 'rubber'" in e for e in issues["errors"])
    assert session.add_command(material, before="body")["errors"] == []
    for command in rest:
        assert session.add_command(command)["errors"] == []
    assert session.script() == codegen(session.document)

    # a job with the jobs that it starts from (#574): not the other ones
    job = next(c for c in document["commands"] if c["command"] == "job.add")
    for name, start in (("again", "job_1"), ("other", None)):
        added = {**job, "name": name, **({"start": start} if start else {})}
        assert session.add_command(added)["errors"] == []
    assert list(session.solve("again")) == ["job_1", "again"]
    assert list(session.solve("other")) == ["other"]
    # again starts from the end of job_1 kept from the run before (#576)
    assert list(session.solve("again")) == ["again", "kept"]
    assert session.solve("again")["kept"] == ["job_1"]
    with pytest.raises(ToolError, match="No job 'none'"):
        session.solve("none")
    for name in ("again", "other"):
        session.delete_command(name)

    curve = session.solve()["job_1"]["curve"]
    expected = json.loads((GOLDEN / "cube_yeoh" / "results.json").read_text())
    force = np.array(curve["y"])[:, 0]
    np.testing.assert_allclose(force, expected["jobs"]["job_1"]["force"], rtol=1e-6)
    result = session.results("job_1", "stress_max")
    # the last substep, counted from 0 (#656)
    assert result["substep"] == 5 and result["substeps"] == 6
    with pytest.raises(ToolError, match="substeps 0 to 5"):
        session.results("job_1", "stress_max", 6)
    assert result["extremes"]["max"]["value"] == pytest.approx(result["range"][1])
    # the range of all sections, without those of every section (#377)
    assert "sections" not in result
    with pytest.raises(ToolError, match="Unknown quantity"):
        session.results("job_1", "stress")
    written = session.export("job_1", "vtu", "results/cube.vtu")
    assert meshio.read(written["written"]).point_data["Displacement"].shape[1] == 3
    # the chosen data beside the displacements (#720)
    written = session.export(
        "job_1", "vtu", "results/tensor.vtu", data=["stress_tensor"]
    )
    data = meshio.read(written["written"]).cell_data
    assert set(data) == {"Cauchy Stress Tensor", "Section"}
    with pytest.raises(ToolError, match="Unknown data 'strains'"):
        session.export("job_1", "vtu", "results/cube.vtu", data=["strains"])
    # an XDMF file and the HDF5 file of its data next to it, or both in a ZIP (#659)
    written = session.export("job_1", "xdmf", "results/cube.xdmf")
    assert [Path(file).name for file in written["files"]] == ["cube.h5", "cube.xdmf"]
    assert Path(written["written"]).name == "cube.xdmf"
    with meshio.xdmf.TimeSeriesReader(written["written"]) as reader:
        assert reader.num_steps == 6
    written = session.export("job_1", "xdmf", "results/cube.xdmf.zip")
    with zipfile.ZipFile(written["written"]) as archive:
        assert sorted(archive.namelist()) == ["cube.h5", "cube.xdmf"]

    # a renamed command: the references follow; a used one is not deleted
    session.update_command("tension", {"name": "pull"})
    assert session.find("step_1")[1]["ramp"]["items"][0]["target"] == "pull"
    assert session.find("job_1")[1]["curve"] == "pull"
    with pytest.raises(ToolError, match="used by step_1, job_1"):
        session.delete_command("pull")
    assert session.solved is None

    # the project file and the archive open again with the same commands
    saved = session.save_project()
    assert saved["files"] == ["cube.vtu"]
    other = Session()
    assert other.open_project(folder / "cube.felupe.json")["errors"] == []
    assert other.document == session.document
    archive = session.save_project(tmp_path / "cube.felupe.zip")["saved"]
    unpacked = Session()
    unpacked.open_project(archive, tmp_path / "unpacked")
    assert unpacked.document == session.document
    assert (tmp_path / "unpacked" / "cube.vtu").is_file()


def test_a_sample_of_an_installed_package(tmp_path, monkeypatch):
    # pip compiles the mesh script of a sample in the package: its folder has a
    # __pycache__, which is not copied (#275)
    samples = tmp_path / "samples"
    shutil.copytree(PLATE, samples / PLATE.name)
    (samples / PLATE.name / "__pycache__").mkdir()
    (samples / PLATE.name / "__pycache__" / "plate_with_hole.pyc").write_bytes(b"")
    monkeypatch.setenv("FELUPE_STUDIO_SAMPLES", str(samples))
    session = Session()
    session.open_sample("plastic-plate", tmp_path / "plate")
    assert sorted(p.name for p in (tmp_path / "plate").iterdir()) == [
        "plastic-plate.felupe.json",
        "plate_with_hole.py",
    ]
    assert not session.issues()["errors"]


def test_the_linear_solver_of_this_python(tmp_path, monkeypatch):
    # a job with PARDISO in a Python without pypardiso (#308): an error of the
    # runtime after the errors of the model
    monkeypatch.setattr(capabilities, "capabilities", lambda: {"runtime": "python"})
    document = json.loads((GOLDEN / "bar_single_body" / "commands.json").read_text())
    *commands, job = document["commands"]
    session = Session()
    session.new_project(tmp_path / "bar")
    shutil.copy(GOLDEN / "bar_single_body" / "bar.vtu", tmp_path / "bar")
    for command in commands:
        session.add_command(command)
    issues = session.add_command({**job, "solver": {"type": "pardiso"}})
    assert issues["errors"] == [
        "commands/9: PARDISO needs the package pypardiso: pip install pypardiso."
    ]
    with pytest.raises(ToolError, match="Fix the errors first"):
        session.solve()
    errors = session.update_command("job_1", {"steps": ["step_2"]})["errors"]
    assert errors and not any("PARDISO" in e for e in errors)


def test_files_stay_in_the_project_folder(tmp_path):
    session = Session()
    session.new_project(tmp_path / "model")
    with pytest.raises(ToolError, match="not a file in the project folder"):
        session.write_file("../outside.py", "print('no')")


def test_mesh_scripts_run_only_if_trusted(tmp_path):
    # the plate with a hole, copied by hand: its script came from elsewhere
    folder = tmp_path / "plate"
    shutil.copytree(PLATE, folder)
    (folder / "model.felupe.json").rename(folder / "plate.felupe.json")
    session = Session()
    session.open_project(folder / "plate.felupe.json")
    with pytest.raises(ToolError, match="--allow-scripts"):
        session.solve()
    with pytest.raises(ToolError, match="did not write it"):
        session.inspect_mesh("plate_with_hole.py")
    # written by the server: it runs, until it changes
    text = (folder / "plate_with_hole.py").read_text(encoding="utf-8")
    session.write_file("plate_with_hole.py", text)
    assert session.inspect_mesh("plate_with_hole.py")["solids"]
    (folder / "plate_with_hole.py").write_text(text + "\n# changed\n")
    with pytest.raises(ToolError, match="or it changed since"):
        session.solve()
    # or the server allows the scripts
    allowed = Session(allow_scripts=True)
    allowed.open_project(folder / "plate.felupe.json")
    assert allowed.solve()["job"]["substeps"] > 0


def test_derived_parameters_of_a_project(tmp_path):
    # a derived parameter (ADR 0021): its value, e.g. for the mesh scripts, and its
    # expression in the script
    folder = tmp_path / "plate"
    shutil.copytree(PLATE, folder)
    session = Session(allow_scripts=True)
    session.open_project(folder / "model.felupe.json")
    derived = {"command": "parameter.add", "name": "half", "value": "width / 2"}
    session.add_command({**derived, "quantity": "length"})
    assert session.parameters()["half"] == 20.0
    assert "half = width / 2  # mm" in session.script()


def test_a_material_fitted_on_a_measurement(tmp_path):
    # the curves, the measurements and the fit of a material (#650, ADR 0029): the
    # uniaxial tension of an incompressible Neo-Hooke material with mu = 0.5
    session = Session()
    session.new_project(tmp_path / "model")
    stretch = np.linspace(1, 3, 21)
    rows = [f"{s:.3f},{0.5 * (s - 1 / s**2):.6f}" for s in stretch]
    session.write_file("tension.csv", "stretch,stress\n" + "\n".join(rows))
    session.add_command({"command": "parameter.add", "name": "k", "value": 1.0})
    session.add_command(
        {
            "command": "material.add",
            "name": "rubber",
            "model": "MooneyRivlin",
            "parameters": {"C10": 1.0, "C01": "k / 10"},
        }
    )
    tension = {
        "command": "measurement.import",
        "name": "tension",
        "file": "tension.csv",
        "load_case": "ux",
        "x_column": 1,
        "x_quantity": "stretch",
        "y_column": 2,
        "y_quantity": "stress",
    }
    session.add_command(tension)
    info = session.inspect_measurement("tension")
    assert info["columns"] == ["stretch", "stress"] and info["used"] == 21
    # the curves cover the stretches of the measurement
    curves = session.material_curves("rubber")
    assert curves["incompressible"]
    assert curves["curves"][0]["stretch"][-1] == pytest.approx(3.0)
    # C01 of an expression is held
    fitted = session.fit_material("rubber", relative=True)
    assert list(fitted["values"]) == ["C10"] and not fitted["applied"]
    with pytest.raises(ToolError, match="C01 of 'rubber' is given by an expression"):
        session.fit_material("rubber", fitted=["C10", "C01"], apply=True)
    session.update_command("rubber", {"parameters": {"C10": 1.0, "C01": 0.1}})
    applied = session.fit_material("rubber", ["tension"], ["C10", "C01"], apply=True)
    assert applied["applied"] and applied["errors"] == []
    parameters = session.find("rubber")[1]["parameters"]
    assert parameters == applied["values"]
    assert parameters["C10"] + parameters["C01"] == pytest.approx(0.25, rel=1e-3)
    # errors of the tools
    with pytest.raises(ToolError, match="'tension' is not a material.add"):
        session.material_curves("tension")
    session.add_command(
        {
            "command": "material.add",
            "name": "steel",
            "model": "LinearElastic",
            "parameters": {"E": 210000, "nu": 0.3},
        }
    )
    with pytest.raises(ToolError, match="has no force-stretch curves"):
        session.fit_material("steel")
    # a time-dependent material at a stretch rate, not fitted (#683)
    session.add_command(
        {
            "command": "material.add",
            "name": "damper",
            "model": "FiniteStrainViscoelastic",
            "parameters": {"mu": 1.0, "eta": 1.0},
        }
    )
    curves = session.material_curves("damper", {"rate": 1.0, "maximum": 2.0})
    assert curves["loading"]["rate"] == 1.0 and curves["loading"]["maximum"] == 2.0
    with pytest.raises(ToolError, match="greater than zero"):
        session.material_curves("damper", {"rate": 0.0})
    with pytest.raises(ToolError, match="not time-dependent"):
        session.fit_material("damper", ["tension"])
    session.add_command({**tension, "name": "missing", "file": "missing.csv"})
    with pytest.raises(ToolError, match="No file 'missing.csv'"):
        session.fit_material("rubber")
    with pytest.raises(ToolError, match="Choose at least one parameter"):
        session.fit_material("rubber", ["tension"], [])


def call(client, tool, arguments=None, **kwargs):
    return client.call_tool(tool, arguments or {}, **kwargs)


def test_the_table_of_a_step(tmp_path):
    # the table of the ramp of a step read with the step and the values of its
    # expressions (#693), the same table as the tool of the app
    case = json.loads((DATA / "table_tool.json").read_text(encoding="utf-8"))
    session = Session()
    session.new_project(tmp_path / "model")
    for command in BASE["commands"]:
        if command["command"] not in ("step.add", "job.add"):
            session.add_command(command)
    session.add_command(case["parameter"])
    session.add_command(case["step"])
    with pytest.raises(ToolError, match="^No file 'history.csv' of the step 'cycles'"):
        session.inspect_table("cycles")
    session.write_file(case["file"], case["text"])
    assert session.inspect_table("cycles") == case["info"]
    # a column that is not in the file
    item = {"target": "move", "column": 3}
    session.update_command(
        "cycles", {"ramp": {**case["step"]["ramp"], "items": [item]}}
    )
    assert session.inspect_table("cycles")["error"] == case["error"]
    # errors of the tool
    with pytest.raises(ToolError, match="^'move' is not a step with a table.$"):
        session.inspect_table("move")
    session.add_command(
        {"command": "step.add", "name": "linear", "ramp": {"num": 2, "items": []}}
    )
    with pytest.raises(ToolError, match="^'linear' is not a step with a table.$"):
        session.inspect_table("linear")
    session.write_file("history.py", "x = 1\n")
    table = {"file": "history.py"}
    session.update_command("cycles", {"ramp": {**case["step"]["ramp"], "table": table}})
    with pytest.raises(ToolError, match="^'history.py' is not a CSV file.$"):
        session.inspect_table("cycles")


def test_the_protocol(tmp_path):
    # the tools over MCP with the client of the SDK, in-process: the plate with a
    # hole, solved, with the largest principal stress (#239)
    async def main():
        async with Client(server(Session())) as client:
            tools = {t.name for t in (await client.list_tools()).tools}
            assert {"schema", "add_command", "solve", "results", "export"} <= tools
            assert {"material_curves", "inspect_measurement", "fit_material"} <= tools
            assert "inspect_table" in tools
            # the loading of a time-dependent material as arguments (#683)
            schemas = {
                t.name: t.input_schema for t in (await client.list_tools()).tools
            }
            arguments = schemas["material_curves"]["properties"]
            assert {"rate", "amplitude", "minimum", "maximum"} <= set(arguments)
            assert "increasing" in json.dumps(arguments["amplitude"])

            samples = (await call(client, "samples")).structured_content["result"]
            assert "plastic-plate" in [s["id"] for s in samples]
            folder = str(tmp_path / "plate")
            opened = await call(
                client, "open_sample", {"sample": "plastic-plate", "folder": folder}
            )
            assert opened.structured_content["errors"] == []

            progress = []

            async def report(done, total, message):
                progress.append((done, total, message))

            solved = await call(client, "solve", progress_callback=report)
            assert not solved.is_error
            curve = solved.structured_content["job"]["curve"]
            assert len(curve["y"]) == len(progress) == progress[-1][1]
            assert progress[-1][2].startswith("job: ")

            stress = await call(
                client,
                "results",
                {"job": "job", "quantity": "stress_max", "method": "project"},
            )
            peak = stress.structured_content["extremes"]["max"]
            assert peak["at"] == "point" and peak["value"] > 0.7

            failed = await call(client, "results", {"job": "other"})
            assert failed.is_error and "No results of job 'other'" in str(
                failed.content[0].text
            )

            saved = await call(client, "save_project")
            assert saved.structured_content["files"] == ["plate_with_hole.py"]

            resources = {str(r.uri) for r in (await client.list_resources()).resources}
            assert "felupe-studio://docs/guide" in resources
            guide = await client.read_resource("felupe-studio://docs/guide")
            assert "FElupe Studio" in guide.contents[0].text

    asyncio.run(main())


def test_stdio():
    # the command of the server, as an MCP client starts it
    async def main():
        command = [sys.executable, "-m", "felupe_studio.mcp"]
        params = StdioServerParameters(command=command[0], args=command[1:])
        async with Client(params) as client:
            assert client.server_info.name == "felupe-studio"
            overview = await call(client, "schema")
            assert len(overview.structured_content["commands"]) > 20

    asyncio.run(main())


def test_tool_cases_are_up_to_date():
    # the answers of the tools that the agent bridge of the app gives too (#258)
    sys.path.insert(0, str(Path(__file__).parent / "data"))
    from make_tool_cases import CASES, case

    stored = json.loads(
        (Path(__file__).parent / "data" / "tool_cases.json").read_text("utf-8")
    )
    assert stored == [
        {"name": name, "steps": case(steps)} for name, steps in CASES.items()
    ], "Run python tests/data/make_tool_cases.py and commit the result."


def test_the_samples_of_a_folder_that_describe_themselves(tmp_path, monkeypatch):
    # e.g. the samples of a brand (#350): ordered by the prefixes of their folders,
    # a title from the id without a sample.json, only the files of the project
    samples = tmp_path / "samples"
    shutil.copytree(PLATE, samples / "02_plate")
    shutil.copytree(SAMPLES / "08_engine-mount", samples / "01_block")
    (samples / "01_block" / "sample.json").unlink()
    (samples / "02_plate" / "notes.txt").write_text("not a file of the project")
    monkeypatch.setenv("FELUPE_STUDIO_SAMPLES", str(samples))
    session = Session()
    listed = session.samples()
    assert [s["id"] for s in listed] == ["block", "plate"]
    assert listed[0]["title"] == "Block" and listed[0]["topics"] == []
    assert listed[1]["title"] == "Elastic-plastic plate with a hole"
    session.open_sample("plate", tmp_path / "plate")
    assert sorted(p.name for p in (tmp_path / "plate").iterdir()) == [
        "plate.felupe.json",
        "plate_with_hole.py",
    ]
    with pytest.raises(
        ToolError, match="No sample 'plastic-plate'. Samples: block, plate"
    ):
        session.open_sample("plastic-plate", tmp_path / "other")


def test_a_folder_of_samples_that_breaks_the_rules(tmp_path, monkeypatch, capsys):
    samples = tmp_path / "samples"
    shutil.copytree(PLATE, samples / "01_plate")
    (samples / "01_plate" / "plate_with_hole.py").unlink()
    monkeypatch.setenv("FELUPE_STUDIO_SAMPLES", str(samples))
    with pytest.raises(ToolError, match="has no file 'plate_with_hole.py'"):
        Session().samples()
    # the server does not start (#350)
    with pytest.raises(SystemExit) as exit_:
        main([])
    assert exit_.value.code == 2
    assert "has no file 'plate_with_hole.py'" in capsys.readouterr().err
