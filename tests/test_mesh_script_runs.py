"""A mesh script runs once for its items, and the solved mesh is the mesh that is
shown (#492)."""

import builtins
import json
import runpy

import pytest

from felupe_studio import meshes, runner
from felupe_studio._helpers import SCRIPT_RUNS
from felupe_studio.codegen import codegen

# the script counts its runs in the builtins: a file next to it would change its folder
SCRIPT = """import builtins

import felupe as fem

builtins.mesh_script_runs = getattr(builtins, "mesh_script_runs", 0) + 1
left = fem.Cube(b=(length, 1, 1), n=(cells + 1, 2, 2))
mesh = {"left": left, "right": left.translate(length, axis=0)}
"""


def runs():
    return getattr(builtins, "mesh_script_runs", 0)


@pytest.fixture(autouse=True)
def fresh(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "blocks.py").write_text(SCRIPT, encoding="utf-8")
    builtins.mesh_script_runs = 0
    meshes.forget()
    yield tmp_path
    meshes.forget()
    del builtins.mesh_script_runs


def document():
    steps = {"num": 2, "items": [{"target": "pull", "end": 0.2}]}
    return {
        "schema_version": 4,
        "commands": [
            {"command": "parameter.add", "name": "length", "value": 1.5},
            {"command": "parameter.add", "name": "cells", "value": 3, "integer": True},
            *[
                {
                    "command": "mesh.script",
                    "name": f"{item}_mesh",
                    "file": "blocks.py",
                    "item": item,
                }
                for item in ("left", "right")
            ],
            *[
                {"command": "cellset.from_file", "name": item, "mesh": f"{item}_mesh"}
                for item in ("left", "right")
            ],
            {
                "command": "material.add",
                "name": "umat",
                "model": "NeoHookeCompressible",
                "parameters": {"mu": 1.0, "lmbda": 2.0},
            },
            *[
                {
                    "command": "section.add",
                    "name": f"body_{item}",
                    "cellset": item,
                    "material": "umat",
                    "formulation": "u",
                }
                for item in ("left", "right")
            ],
            {
                "command": "loadcase.add",
                "name": "pull",
                "type": "uniaxial",
                "clamped": True,
                "symmetry": False,
            },
            {"command": "step.add", "name": "step_1", "ramp": steps},
            {
                "command": "job.add",
                "name": "job_1",
                "steps": ["step_1"],
                "curve": "pull",
            },
        ],
    }


def test_a_script_runs_once_for_its_items(fresh):
    parameters = {"length": 1.5, "cells": 3}
    for item in ("left", "right"):
        info = json.loads(meshes.make("blocks.py", parameters, item)[0])
        assert "error" not in info
    assert runs() == 1
    # an integer and a float of the same value are the same parameter
    meshes.make("blocks.py", {"length": 1.5, "cells": 3.0}, "left")
    assert runs() == 1
    # other values of the parameters, a second run
    meshes.make("blocks.py", {"length": 2.0, "cells": 3}, "left")
    assert runs() == 2


def test_a_replaced_script_or_a_changed_file_of_its_folder_runs_again(fresh):
    parameters = {"length": 1.5, "cells": 3}
    meshes.make("blocks.py", parameters, "left")
    (fresh / "blocks.py").write_text(SCRIPT + "# a new version\n", encoding="utf-8")
    meshes.make("blocks.py", parameters, "left")
    assert runs() == 2
    # a file that the script may read, written next to it
    (fresh / "profile.csv").write_text("0\n1\n", encoding="utf-8")
    meshes.make("blocks.py", parameters, "left")
    assert runs() == 3
    meshes.make("blocks.py", parameters, "right")
    assert runs() == 3
    # a file written through the worker forgets the runs
    meshes.forget()
    meshes.make("blocks.py", parameters, "left")
    assert runs() == 4


def test_a_failed_run_is_not_kept(fresh):
    (fresh / "broken.py").write_text(
        "raise RuntimeError('no mesh')\n", encoding="utf-8"
    )
    for _ in range(2):
        info = json.loads(meshes.make("broken.py", {}, None)[0])
        assert "no mesh" in info["error"]
    assert not SCRIPT_RUNS


def test_the_items_do_not_share_a_mesh(fresh):
    parameters = {"length": 1.5, "cells": 3}
    from felupe_studio._helpers import script_mesh

    first = script_mesh("blocks.py", parameters, "left")
    first.points[:] = 0
    again = script_mesh("blocks.py", parameters, "left")
    assert again.points.max() > 0
    assert runs() == 1


def test_solve_takes_the_run_of_the_view(fresh):
    # the mesh that is shown is the mesh that is solved
    parameters = {"length": 1.5, "cells": 3}
    for item in ("left", "right"):
        meshes.make("blocks.py", parameters, item)
    assert runs() == 1
    results = runner.run(document())
    assert runs() == 1
    assert results["job_1"]["substeps"] > 0
    namespace = runner.LAST
    # the cells of the shown meshes are the cells of the model
    assert len(namespace["left_mesh"].cells) == 3
    assert len(namespace["right_mesh"].cells) == 3
    assert len(namespace["field"].mesh_container.points) == 4 * 7


def test_the_exported_script_runs_a_script_once_for_its_items(fresh):
    # standalone: no app, no runs of a view (the script of the export)
    script = fresh / "model.py"
    script.write_text(codegen(document()), encoding="utf-8")
    SCRIPT_RUNS.clear()
    namespace = runpy.run_path(str(script))
    assert runs() == 1
    # its runs are its own: a second run of the script runs the script again
    assert namespace["SCRIPT_RUNS"] is not SCRIPT_RUNS
    runpy.run_path(str(script))
    assert runs() == 2
    assert len(namespace["left_mesh"].cells) == 3
