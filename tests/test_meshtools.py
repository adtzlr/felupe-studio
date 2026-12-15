"""The mesh tools (ADR 0019, #193): the registry in the schema, the dimensions of the
made meshes, their lines in the script and the meshes they make."""

import json
import shutil
from pathlib import Path

import felupe as fem
import meshio
import numpy as np
import pytest

from felupe_studio import checks, codegen, meshes, meshtools
from felupe_studio._helpers import convert_cells, tags_of
from felupe_studio.commands import errors
from felupe_studio.expressions import resolve

GOLDEN = Path(__file__).parent / "golden"


def made(tool, name="mesh", **parameters):
    command = {"command": "mesh.generate", "name": name, "tool": tool}
    return {**command, "parameters": parameters}


def test_the_registry_of_the_tools():
    assert list(meshtools.tools()) == [
        *("Point", "Line", "Rectangle", "Cube", "Circle", "Triangle"),
        *("expand", "revolve", "embed", "translate", "rotate", "mirror"),
        *("fill_between", "extrude", "triangulate", "subdivide", "convert"),
        *("convert_cells", "add_runouts", "stack"),
    ]
    for name, definition in meshtools.tools().items():
        rule = definition["x-dimension"]
        if "inputs" in rule:
            # an operation: a method of its input, or a function of its inputs
            assert definition["x-group"] == "Operations"
            optional = {"tags", "cell_type_with"}
            if "conversions" in rule:
                # the cell type of a parameter (#661)
                assert set(rule) == {"inputs", "cell_type_of", "conversions", "points"}
            else:
                assert set(rule) - optional == {"inputs", "cell_type", "points"}
        else:
            assert definition["x-label"] == name
            assert definition["x-felupe"].startswith("fem.")
            assert set(rule) == {"points", "cells", "cell_type"}


CIRCLE = made("Circle", radius=2, centerpoint=[1, 1], n=3, sections=[0, 90])
TRIANGLE = made("Triangle", a=[0, 0], b=[2, 0], c=[0.5, 1], n=4)


@pytest.mark.parametrize(
    ("command", "dimension"),
    [
        (made("Point", a=0.5), (1, 0, "vertex")),
        (made("Line", a=0, b=2, n=5), (1, 1, "line")),
        (made("Rectangle", a=[0, 0], b=[2, 1], n=[3, 2]), (2, 2, "quad")),
        (made("Cube", a=[0, 0, 0], b=[2, 1, 1], n=[3, 2, 2]), (3, 3, "hexahedron")),
        (CIRCLE, (2, 2, "quad")),
        (TRIANGLE, (2, 2, "quad")),
    ],
)
def test_the_dimensions_are_those_of_felupe(command, dimension):
    # known from the commands, and the same as of the mesh that FElupe makes
    known = meshtools.dimensions([command])["mesh"]
    assert (known["points"], known["cells"], known["cell_type"]) == dimension
    mesh = meshtools.generate([command])["mesh"]
    assert isinstance(mesh, fem.Mesh)
    assert mesh.points.shape[1] == known["points"]
    assert mesh.cell_type == known["cell_type"]


def test_the_lines_of_the_script():
    assert meshtools.call(made("Line", a=0, b=2.5, n=6)) == (
        "fem.mesh.Line",
        ["a=0", "b=2.5", "n=6"],
        "",
    )
    document = {
        "schema_version": 5,
        "commands": [
            {"command": "parameter.add", "name": "width", "value": 2.0},
            made("Rectangle", "face", a=[0, 0], b=["width", 1], n=[3, 2]),
        ],
    }
    script = codegen(document, evaluate=False)
    assert "face = fem.Rectangle(a=[0, 0], b=[width, 1], n=[3, 2])" in script
    # the meshes made with the lines of the script and the values of the parameters
    resolved = resolve(document)[0]["commands"]
    mesh = meshtools.generate(resolved, {"width": 2.0})["face"]
    np.testing.assert_allclose(mesh.points.max(axis=0), [2, 1])


def test_the_values_of_the_tools():
    assert meshtools.problems(made("Cube", a=[0, 0, 0], b=[1, 1, 1])) == []
    assert meshtools.problems(made("Cube", a=[0, 2, 0], b=[1, 1, 0])) == [
        "b must be larger than a in y and z."
    ]
    assert meshtools.problems(made("Line", a=1, b=0)) == ["b must be larger than a."]
    assert meshtools.problems(made("Point", a=1)) == []


@pytest.mark.parametrize(
    ("command", "felupe", "line"),
    [
        (
            CIRCLE,
            fem.Circle(radius=2, centerpoint=[1, 1], n=3, sections=[0, 90]),
            "mesh = fem.Circle(radius=2, centerpoint=[1, 1], n=3, sections=[0, 90])",
        ),
        (
            TRIANGLE,
            fem.mesh.Triangle(a=[0, 0], b=[2, 0], c=[0.5, 1], n=4),
            "mesh = fem.mesh.Triangle(a=[0, 0], b=[2, 0], c=[0.5, 1], n=4)",
        ),
    ],
)
def test_a_circle_and_a_triangle_are_those_of_felupe(command, felupe, line):
    # the line of the script makes the mesh of FElupe called directly (#394)
    document = {"schema_version": 5, "commands": [command]}
    assert errors(document) == []
    assert line in codegen(document, evaluate=False)
    mesh = meshtools.generate([command])["mesh"]
    assert mesh.cell_type == felupe.cell_type == "quad"
    np.testing.assert_allclose(mesh.points, felupe.points)
    np.testing.assert_array_equal(mesh.cells, felupe.cells)
    # counterclockwise quads, without points twice
    assert (fem.RegionQuad(mesh).dV > 0).all()
    assert len(np.unique(mesh.points.round(10), axis=0)) == mesh.npoints


def test_the_values_of_a_circle_and_a_triangle():
    # quarters that do not overlap; corners counterclockwise, not on a line (#394)
    def circle(*sections):
        return meshtools.problems(made("Circle", radius=1, sections=list(sections)))

    assert circle(0) == circle(0, 90, 180, 270) == circle(-90, 0, 90, 180) == []
    assert circle(0, 90, 135) == [
        "sections 90 and 135 overlap: the quarters need 90 degrees between them."
    ]
    assert circle(90, 450) == [
        "sections 90 and 450 overlap: the quarters need 90 degrees between them."
    ]

    def triangle(b, c):
        return meshtools.problems(made("Triangle", a=[0, 0], b=b, c=c, n=2))

    assert triangle([1, 0], [0, 1]) == []
    assert triangle([0, 1], [1, 0]) == ["a, b and c go around clockwise; swap b and c."]
    assert triangle([1, 1], [2, 2]) == ["a, b and c lie on a line."]
    # n = 1 would be one triangle cell in FElupe: at least 2 points, as of the others
    single = {**TRIANGLE, "parameters": {**TRIANGLE["parameters"], "n": 1}}
    assert errors({"schema_version": 5, "commands": [single]}) != []


def test_a_cube_made_by_a_tool_is_checked_like_a_file(tmp_path):
    # the cells of a mesh of the model made by a tool are assigned to its section;
    # a construction mesh is no mesh of the model
    document = json.loads((GOLDEN / "cube_made_by_tools" / "commands.json").read_text())
    document["commands"].insert(2, made("Line", "bottom", a=0, b=1, n=3))
    assert errors(document) == []
    report = checks.check(document, tmp_path)
    assert report["ok"]
    assert report["cells"]["total"] == 8
    assert report["cells"]["unassigned"] == []


def test_a_cylinder_of_a_circle_is_checked_like_a_file(tmp_path):
    # a quarter of a circle expanded along z: a mesh of a 3D model (#394)
    document = json.loads((GOLDEN / "cube_made_by_tools" / "commands.json").read_text())
    quarter = made("Circle", "quarter", radius=1, centerpoint=[0, 0], n=3, sections=[0])
    cylinder = {**made("expand", "cube", n=4, z=2), "inputs": ["quarter"]}
    document["commands"][1:2] = [quarter, cylinder]
    assert errors(document) == []
    report = checks.check(document, tmp_path)
    assert report["ok"]
    assert report["cells"]["total"] == 3 * 4 * 3
    assert report["cells"]["unassigned"] == []


@pytest.mark.parametrize(
    ("tool", "parameters", "surface", "triangles"),
    [
        ("Point", {"a": 1}, "vertex", 0),
        ("Line", {"a": 0, "b": 2, "n": 5}, "line", 0),
        ("Rectangle", {"a": [0, 0], "b": [2, 1], "n": [3, 2]}, "quad", 4),
        ("Cube", {"a": [0, 0, 0], "b": [2, 1, 1], "n": [3, 2, 2]}, "hexahedron", 20),
    ],
)
def test_the_meshes_of_the_worker(tool, parameters, surface, triangles):
    # summarized for the app with their dimension: meshes of 2D and 3D cells like a
    # mesh file, lines and vertices with their lines for the viewer (ADR 0019)
    info, surfaces = meshes.generate([made(tool, **parameters)], "mesh")
    info = json.loads(info)
    assert info["dimension"]["cell_type"] == surface
    assert list(surfaces) == [surface]
    assert len(surfaces[surface]["triangles"]) // 12 == triangles
    lines = len(surfaces[surface]["edges"]) // 8
    if tool == "Line":
        assert lines == 4
    if tool == "Point":
        assert lines == 0 and info["points"] == 1


def test_an_error_of_felupe_is_the_state_of_the_mesh():
    # e.g. a number of points that is not an integer, which the validation reports
    cube = made("Cube", a=[0, 0, 0], b=[1, 1, 1], n=[2.5, 2, 2])
    info, surfaces = meshes.generate([cube], "mesh")
    assert "Error" in json.loads(info)["error"] and surfaces == {}


def test_a_made_mesh_is_exported_like_a_file(tmp_path):
    # the solid cells of a made mesh as a file (ADR 0019, #230); a line has none
    cube = made("Cube", "block", a=[0, 0, 0], b=[2, 1, 1], n=[3, 2, 2])
    data = meshes.export_generated([cube], "block", "vtu")
    (tmp_path / "block.vtu").write_bytes(data)
    mesh = meshio.read(tmp_path / "block.vtu")
    assert mesh.cells[0].type == "hexahedron" and len(mesh.cells[0].data) == 2
    line = made("Line", "edge", a=0, b=1, n=3)
    with pytest.raises(ValueError, match="'edge' has no solid cells"):
        meshes.export_generated([line], "edge", "vtu")


LINE = made("Line", "line", a=0, b=2, n=3)
RECTANGLE = made("Rectangle", "face", a=[0, 0], b=[2, 1], n=[3, 2])
CUBE = made("Cube", "block", a=[0, 0, 0], b=[2, 1, 1], n=[3, 2, 2])


LINES = [
    made("Line", "bottom", a=0, b=2, n=3),
    {**made("embed", "bottom_2d", value=0), "inputs": ["bottom"]},
    made("Line", "top", a=0, b=2, n=3),
    {**made("embed", "top_2d", value=1), "inputs": ["top"]},
]


def cube_face(name, z):
    """A rectangle embedded in 3D at the coordinate z, its name the embedded one."""
    flat = made("Rectangle", f"{name}_flat", a=[0, 0], b=[2, 1], n=[3, 2])
    return [flat, {**made("embed", name, value=z), "inputs": [f"{name}_flat"]}]


def operation(tool, inputs, **parameters):
    return {**made(tool, "made", **parameters), "inputs": inputs}


@pytest.mark.parametrize(
    "chain",
    [
        [made("Point", "point", a=1), operation("expand", ["point"], n=3, z=2)],
        [LINE, operation("expand", ["line"], n=3, z=2)],
        [RECTANGLE, operation("expand", ["face"], n=3, z=2)],
        [
            made("Point", "point", a=1),
            operation("revolve", ["point"], n=3, phi=90, axis="x"),
        ],
        [LINE, operation("revolve", ["line"], n=3, phi=90, axis="x")],
        [RECTANGLE, operation("revolve", ["face"], n=4, phi=90, axis="x")],
        [LINE, operation("embed", ["line"], value=3)],
        [RECTANGLE, operation("embed", ["face"], value=3)],
        [CUBE, operation("translate", ["block"], move=2, axis="z")],
        [
            RECTANGLE,
            operation("rotate", ["face"], angle_deg=30, axis="z", center=[1, 0]),
        ],
        [CUBE, operation("rotate", ["block"], angle_deg=30, axis="x")],
        [CUBE, operation("mirror", ["block"], axis="y", value=0.5)],
        [RECTANGLE, operation("mirror", ["face"], axis="x", value=0)],
        [*LINES, operation("fill_between", ["bottom_2d", "top_2d"], n=4)],
        [
            *cube_face("low", 0),
            *cube_face("high", 1),
            operation("fill_between", ["low", "high"], n=3),
        ],
        [
            RECTANGLE,
            operation(
                "add_runouts",
                ["face"],
                values=[0.2],
                axis="y",
                centerpoint=[1, 0.5],
                normalize=True,
            ),
        ],
        [
            CUBE,
            operation("add_runouts", ["block"], values=[0.1, 0.2], axis="x"),
        ],
        [
            LINE,
            made("Line", "next", a=2, b=3, n=2),
            operation("stack", ["line", "next"], decimals=10),
        ],
        [
            RECTANGLE,
            made("Rectangle", "beside", a=[2, 0], b=[3, 1], n=[2, 2]),
            operation("stack", ["face", "beside"], decimals=6),
        ],
        [
            CUBE,
            made("Cube", "above", a=[0, 0, 1], b=[2, 1, 2], n=[3, 2, 2]),
            operation("stack", ["block", "above"], decimals=10),
        ],
    ],
)
def test_the_dimensions_of_the_operations_are_those_of_felupe(chain):
    # known from the commands, and the same as of the mesh that FElupe makes
    assert errors({"schema_version": 5, "commands": chain}) == []
    known = meshtools.dimensions(chain)["made"]
    mesh = meshtools.generate(chain)["made"]
    assert mesh.points.shape[1] == known["points"]
    assert mesh.cell_type == known["cell_type"]


def test_the_lines_of_the_operations():
    chain = [
        LINE,
        operation("embed", ["line"], value=30.0),
        {**operation("expand", ["made"], n=3, z=10), "name": "face"},
        {**operation("mirror", ["face"], axis="y", value=0.5), "name": "flipped"},
    ]
    script = codegen({"schema_version": 5, "commands": chain}, evaluate=False)
    assert "made = embed(line, value=30.0)" in script
    assert "face = made.expand(n=3, z=10)" in script
    assert "flipped = face.mirror(normal=[0, 1, 0], centerpoint=[0, 0.5, 0])" in script
    assert "def embed(mesh, value=0.0):" in script
    filled = [
        *LINES,
        {**operation("fill_between", ["bottom_2d", "top_2d"], n=4), "name": "face"},
        {
            **operation(
                "add_runouts", ["face"], values=[0.2], axis="y", normalize=True
            ),
            "name": "runouts",
        },
    ]
    script = codegen({"schema_version": 5, "commands": filled}, evaluate=False)
    assert "face = fem.mesh.fill_between(bottom_2d, top_2d, n=4)" in script
    assert "runouts = face.add_runouts(values=[0.2], axis=1, normalize=True)" in script
    # the helper only in scripts with embedded meshes
    assert "def embed" not in codegen({"schema_version": 5, "commands": [LINE]})


def pieces(x=(0, 1, 2)):
    """A profile of three rectangles side by side, off the x-axis (#394)."""
    names = ("left", "middle", "right")
    return [
        made("Rectangle", name, a=[x0, 1], b=[x0 + 1, 2], n=[3, 3])
        for name, x0 in zip(names, x, strict=True)
    ]


PROFILE = {
    **made("stack", "profile", decimals=10),
    "inputs": ["left", "middle", "right"],
}


def test_a_stack_is_that_of_felupe():
    # the line of the script makes the mesh of FElupe called directly (#394)
    document = {"schema_version": 5, "commands": [*pieces(), PROFILE]}
    assert errors(document) == []
    line = (
        "profile = fem.MeshContainer([left, middle, right], merge=True, decimals=10)"
        ".stack()"
    )
    assert line in codegen(document, evaluate=False)
    mesh = meshtools.generate(document["commands"])["profile"]
    rectangles = [fem.Rectangle(a=(x, 1), b=(x + 1, 2), n=3) for x in (0, 1, 2)]
    felupe = fem.MeshContainer(rectangles, merge=True, decimals=10).stack()
    assert mesh.cell_type == felupe.cell_type == "quad"
    np.testing.assert_allclose(mesh.points, felupe.points)
    np.testing.assert_array_equal(mesh.cells, felupe.cells)
    # the points of the common edges once: 7 x 3 points, the cells of all pieces
    assert mesh.npoints == 21 and len(mesh.cells) == 3 * 4
    assert (fem.RegionQuad(mesh).dV > 0).all()


def test_the_inputs_of_a_stack():
    # two or more meshes, each once, of the same cells and points (#394)
    def stack(*inputs, before=()):
        commands = [*pieces(), *before, {**PROFILE, "inputs": list(inputs)}]
        return errors({"schema_version": 5, "commands": commands})

    assert stack("left", "right") == []
    assert stack("left") != []
    assert stack("left", "left") != []
    assert stack("left", "block", before=[CUBE]) == [
        "commands/4: mesh 'profile': stack needs meshes of the same cells and points: "
        "'left' quad cells with 2D points, 'block' hexahedron cells with 3D points."
    ]


def by_coordinates(mesh):
    """The points and the cells of a mesh by their coordinates, without their order:
    each cell as its sorted points."""
    points = mesh.points.round(8)
    cells = sorted(tuple(sorted(map(tuple, points[cell]))) for cell in mesh.cells)
    return sorted(set(map(tuple, points))), cells


def test_a_profile_stacked_and_revolved_is_revolved_piece_by_piece():
    # one revolve of the stacked profile, the same as each piece revolved (#394)
    revolve = {"n": 5, "phi": 90, "axis": "x"}
    body = {**made("revolve", "body", **revolve), "inputs": ["profile"]}
    stacked = meshtools.generate([*pieces(), PROFILE, body])["body"]
    revolved = [
        {**made("revolve", f"{c['name']}_body", **revolve), "inputs": [c["name"]]}
        for c in pieces()
    ]
    made_pieces = meshtools.generate([*pieces(), *revolved])
    one_by_one = fem.mesh.concatenate([made_pieces[c["name"]] for c in revolved])
    assert stacked.cell_type == "hexahedron"
    assert len(stacked.cells) == len(one_by_one.cells) == 3 * 4 * 4
    # the points of the common faces once
    assert stacked.npoints == 7 * 3 * 5 < one_by_one.npoints
    assert by_coordinates(stacked) == by_coordinates(one_by_one)
    assert (fem.RegionHexahedron(stacked).dV > 0).all()


def test_a_body_of_a_stacked_profile_is_checked_like_a_file(tmp_path):
    # the revolved profile is one mesh of the model, its cells in one section (#394)
    document = json.loads((GOLDEN / "cube_made_by_tools" / "commands.json").read_text())
    body = {**made("revolve", "cube", n=5, phi=90, axis="x"), "inputs": ["profile"]}
    document["commands"][1:2] = [*pieces(), PROFILE, body]
    assert errors(document) == []
    report = checks.check(document, tmp_path)
    assert report["ok"]
    assert report["cells"]["total"] == 3 * 4 * 4
    assert report["cells"]["unassigned"] == []


HALF = {"command": "mesh.import", "name": "half", "file": "half.vtu"}
MIRRORED = {
    **made("mirror", "other", axis="x", value=1.5),
    "inputs": ["half"],
}
WHOLE = {**made("stack", "whole", decimals=10), "inputs": ["half", "other"]}


def test_the_dimensions_of_the_meshes_of_files_and_scripts():
    # those of the model, the cell type unknown before the read unless given (#438)
    script = {"command": "mesh.script", "name": "part", "file": "part.py"}
    known = meshtools.dimensions([HALF, script, MIRRORED, WHOLE])
    assert known["half"] == {"points": 3, "cells": 3, "cell_type": None}
    assert known["part"] == known["other"] == known["whole"] == known["half"]
    settings = {"command": "model.settings", "analysis": "plane-strain"}
    assert meshtools.dimensions([settings, HALF])["half"]["points"] == 2
    tetra = {**HALF, "cell_type": "tetra10"}
    assert meshtools.dimensions([tetra, MIRRORED])["other"]["cell_type"] == "tetra10"
    # the read is known, e.g. in the worker
    read = {"half": {"points": 3, "cells": 3, "cell_type": "hexahedron"}}
    assert meshtools.dimensions([HALF, MIRRORED], read)["other"] == read["half"]
    # a rule of the dimension of the cells is one of the commands
    expand = {**made("expand", "body", n=2, z=1), "inputs": ["half"]}
    assert meshtools.input_problems(expand, known) == [
        "expand needs a mesh of vertex, line or quad cells; 'half' has 3D cells."
    ]
    # an unknown cell type of 2D cells is taken as the one that the tool takes
    revolve = {**made("revolve", "body", n=3, phi=90, axis="x"), "inputs": ["half"]}
    flat = meshtools.dimensions([settings, HALF, revolve])
    assert flat["body"] == {"points": 3, "cells": 3, "cell_type": "hexahedron"}


def write_half(folder):
    """The left half of a bar of 6 x 4 x 4 hexahedrons, with a tag of its cells."""
    half = fem.Cube(b=(1.5, 1, 1), n=(7, 5, 5))
    tag = np.arange(half.ncells) % 2
    meshio.Mesh(
        half.points, [("hexahedron", half.cells)], cell_data={"material": [tag]}
    ).write(folder / "half.vtu")
    return half


def test_a_half_of_a_file_is_mirrored_and_stacked_in_the_worker(tmp_path, monkeypatch):
    # the worker takes the kept read of the file, with its scale (#438)
    monkeypatch.chdir(tmp_path)
    write_half(tmp_path)
    meshes.forget()
    meshes.load("half.vtu")
    monkeypatch.setattr(meshio, "read", lambda *args: pytest.fail("read again"))
    source = {"name": "half", "file": "half.vtu", "dim": 3}
    info, surfaces = meshes.generate([MIRRORED, WHOLE], "whole", sources=[source])
    info = json.loads(info)
    assert info["dimension"] == {"points": 3, "cells": 3, "cell_type": "hexahedron"}
    assert info["solids"][0]["cells"] == 2 * 6 * 4 * 4
    # the bar of the golden cases, the points at x = 1.5 once
    assert info["solids"][0]["bounds"] == [[0, 0, 0], [3, 1, 1]]
    assert info["points"] == 13 * 5 * 5
    assert list(surfaces) == ["hexahedron"]
    # another scale is another mesh, of the kept read
    scaled = {**source, "scale": 2}
    info = json.loads(meshes.generate([MIRRORED], "other", sources=[scaled])[0])
    assert info["solids"][0]["bounds"] == [[0, 0, 0], [3, 2, 2]]


def test_a_mesh_of_a_file_is_read_by_the_worker_without_a_kept_read(
    tmp_path, monkeypatch
):
    # e.g. after another file was written (#438); an error is the state of the mesh
    monkeypatch.chdir(tmp_path)
    write_half(tmp_path)
    meshes.forget()
    source = {"name": "half", "file": "half.vtu", "tag": "material", "dim": 3}
    info = json.loads(meshes.generate([MIRRORED], "other", sources=[source])[0])
    assert info["solids"][0]["bounds"] == [[1.5, 0, 0], [3, 1, 1]]
    missing = {**source, "file": "missing.vtu"}
    meshes.forget()
    info = json.loads(meshes.generate([MIRRORED], "other", sources=[missing])[0])
    assert "missing.vtu" in info["error"]


SCRIPT = """import felupe as fem

mesh = {"bar": fem.Cube(b=(length, 1, 1), n=(4, 2, 2))}
"""


def test_a_mesh_of_a_script_is_moved_in_the_worker(tmp_path, monkeypatch):
    # the worker takes the kept run of the script with its parameters (#438)
    monkeypatch.chdir(tmp_path)
    (tmp_path / "bar.py").write_text(SCRIPT, encoding="utf-8")
    meshes.forget()
    meshes.make("bar.py", {"length": 3}, "bar")
    monkeypatch.setattr(meshes, "script_mesh", lambda *args: pytest.fail("run again"))
    moved = {**made("translate", "moved", move=1, axis="y"), "inputs": ["bar"]}
    source = {
        "name": "bar",
        "file": "bar.py",
        "parameters": {"length": 3},
        "item": "bar",
        "dim": 3,
    }
    info = json.loads(meshes.generate([moved], "moved", sources=[source])[0])
    assert info["solids"][0]["bounds"] == [[0, 1, 0], [3, 2, 1]]
    # exported like a made mesh
    data = meshes.export_generated([moved], "moved", "vtu", [source])
    (tmp_path / "moved.vtu").write_bytes(data)
    assert meshio.read(tmp_path / "moved.vtu").points[:, 1].min() == 1


def test_a_mirrored_half_of_a_file_is_checked_like_a_file(tmp_path):
    # the whole is a mesh of the model, its cells in one section (#438)
    write_half(tmp_path)
    document = json.loads((GOLDEN / "cube_made_by_tools" / "commands.json").read_text())
    document["commands"][1:2] = [HALF, MIRRORED, {**WHOLE, "name": "cube"}]
    assert errors(document) == []
    report = checks.check(document, tmp_path)
    assert report["ok"]
    assert report["cells"]["total"] == 2 * 6 * 4 * 4
    assert report["cells"]["unassigned"] == []


def test_a_profile_of_a_file_is_a_construction_mesh(tmp_path, monkeypatch):
    # its 2D cells in a 3D model, given by the cell type, revolved into a body (#438)
    shutil.copy(GOLDEN / "tube_revolved_profile" / "profile.vtu", tmp_path)
    document = json.loads(
        (GOLDEN / "tube_revolved_profile" / "commands.json").read_text()
    )
    profile, tube = document["commands"][:2]
    known = meshtools.dimensions([profile, tube])
    assert known["profile"] == {"points": 2, "cells": 2, "cell_type": "quad"}
    assert known["tube"] == {"points": 3, "cells": 3, "cell_type": "hexahedron"}
    # the checks take the tube, not the profile
    report = checks.check(document, tmp_path)
    assert report["ok"], report["messages"]
    assert report["cells"]["total"] == 6 * 2 * 24
    # the worker revolves the kept read
    monkeypatch.chdir(tmp_path)
    meshes.forget()
    info = json.loads(meshes.load("profile.vtu")[0])
    assert info["solids"][0]["bounds"] == [[0, 1, 0], [3, 2, 0]]
    source = {"name": "profile", "file": "profile.vtu", "cell_type": "quad", "dim": 3}
    info = json.loads(meshes.generate([tube], "tube", sources=[source])[0])
    assert info["dimension"] == known["tube"]
    assert info["solids"][0]["cells"] == 6 * 2 * 24
    np.testing.assert_allclose(info["solids"][0]["bounds"], [[0, -2, -2], [3, 2, 2]])
    # without the cell type, the file is a mesh of a 2D model
    source.pop("cell_type")
    info = json.loads(meshes.generate([tube], "tube", sources=[source])[0])
    assert "which are 2D cells" in info["error"]


# the cell tags of the meshes that a tool takes (#438): a profile of a file with the
# tag 1 at x < 1.5 and 2 beyond, and tools that keep the x of every cell
def step(name, tool, inputs, **parameters):
    """A mesh made by an operation of the tools."""
    return {**made(tool, name, **parameters), "inputs": inputs}


TAGGED = {
    "command": "mesh.import",
    "name": "profile",
    "file": "profile.vtu",
    "tag": "material",
    "cell_type": "quad",
}
BODY = step("body", "expand", ["profile"], n=3, z=1)
PLANES = [
    step("bottom", "embed", ["profile"], value=0),
    step("top", "embed", ["profile"], value=1),
]


def by_x(mesh):
    """The tag 1 of the cells at x < 1.5, else 2."""
    centers = np.asarray(mesh.points)[mesh.cells].mean(axis=1)
    return np.where(centers[:, 0] < 1.5, 1, 2)


def tagged_profile():
    """The profile of a file imported with a tag, like ``volume_cells()``."""
    profile = fem.Rectangle(a=(0, 1), b=(3, 2), n=(7, 3))
    profile.tags = by_x(profile)
    return profile


@pytest.mark.parametrize(
    "chain",
    [
        [BODY],
        [step("body", "revolve", ["profile"], n=4, phi=90, axis="x")],
        [step("body", "revolve", ["profile"], n=5, phi=360, axis="x")],
        [step("body", "embed", ["profile"], value=1)],
        [step("body", "translate", ["profile"], move=1, axis="y")],
        [*PLANES, step("body", "fill_between", ["bottom", "top"], n=3)],
        [BODY, step("other", "rotate", ["body"], angle_deg=30, axis="x")],
        [BODY, step("other", "mirror", ["body"], axis="y", value=1)],
        [BODY, step("other", "add_runouts", ["body"], values=[0.1, 0.2], axis="x")],
        [
            BODY,
            step("half", "mirror", ["body"], axis="y", value=1),
            step("other", "stack", ["body", "half"], decimals=10),
        ],
    ],
    ids=lambda chain: "-".join(c["tool"] for c in chain),
)
def test_the_tools_keep_the_cell_tags(chain):
    # kept by a tool that moves the points, repeated per layer by expand, revolve and
    # fill_between, concatenated by stack, like the cells
    commands = [TAGGED, *chain]
    name = chain[-1]["name"]
    assert meshtools.tag_names(commands)[name] == "material"
    made_mesh = meshtools.generate(commands, meshes={"profile": tagged_profile()})[name]
    np.testing.assert_array_equal(made_mesh.tags, by_x(made_mesh))


def test_the_tags_of_a_made_mesh_are_of_its_inputs():
    profile = {k: v for k, v in TAGGED.items() if k != "tag"}
    cube = made("Cube", "block", a=[0, 0, 0], b=[1, 1, 1], n=[2, 2, 2])
    stack = step("whole", "stack", ["body", "block"], decimals=10)
    # a primitive has no tags, and a stack has the tags of all of its meshes
    assert meshtools.tag_names([TAGGED, BODY, cube, stack]) == {
        "profile": "material",
        "body": "material",
    }
    assert meshtools.tag_names([profile, BODY]) == {}
    # the meshes of files and scripts of the worker are known by their specs
    assert meshtools.tag_names([BODY], {"profile": "gmsh:physical"}) == {
        "profile": "gmsh:physical",
        "body": "gmsh:physical",
    }
    # fill_between takes the tags of its first mesh
    assert meshtools.tag_inputs(step("x", "fill_between", ["a", "b"], n=2)) == ["a"]


def test_the_tags_of_a_made_mesh_in_the_script():
    document = {"schema_version": 5, "commands": [TAGGED, *PLANES, BODY]}
    script = codegen(document, evaluate=False)
    assert "def tags_of(mesh, *inputs, per_cell=False):" in script
    assert "body = profile.expand(n=3, z=1)\nbody.tags = tags_of(body, profile)\n" in (
        script
    )
    assert "bottom.tags = tags_of(bottom, profile)" in script
    # no helper and no line of tags without tags
    untagged = {k: v for k, v in TAGGED.items() if k != "tag"}
    script = codegen(
        {"schema_version": 5, "commands": [untagged, BODY]}, evaluate=False
    )
    assert "tags_of" not in script


def test_the_tags_of_a_tool_are_no_layers():
    profile = tagged_profile()
    message = "The 4 cells of the mesh are no layers of the 24 cells"
    with pytest.raises(ValueError, match=message):
        tags_of(fem.Rectangle(n=(3, 3)), profile, profile)


def test_a_mirrored_half_with_tags_in_the_worker(tmp_path, monkeypatch):
    # the summary and the export of a made mesh have the tags of its file (#438)
    half = fem.Cube(b=(3, 0.5, 1), n=(7, 2, 3))
    meshio.Mesh(
        half.points, [("hexahedron", half.cells)], cell_data={"material": [by_x(half)]}
    ).write(tmp_path / "half.vtu")
    monkeypatch.chdir(tmp_path)
    meshes.forget()
    tools = [
        step("other", "mirror", ["half"], axis="y", value=0.5),
        step("whole", "stack", ["half", "other"], decimals=10),
    ]
    source = {"name": "half", "file": "half.vtu", "tag": "material", "dim": 3}
    info, surfaces = meshes.generate(tools, "whole", sources=[source])
    [solid] = json.loads(info)["solids"]
    assert solid["tags"] == [
        {
            "name": "material",
            "values": [
                {"value": 1, "cells": 12, "volume": 1.5, "reversed": 0, "distorted": 0},
                {"value": 2, "cells": 12, "volume": 1.5, "reversed": 0, "distorted": 0},
            ],
        }
    ]
    assert list(surfaces["hexahedron"]["tags"]) == ["material"]
    exported = tmp_path / "whole.vtu"
    exported.write_bytes(meshes.export_generated(tools, "whole", sources=[source]))
    mesh = meshio.read(exported)
    np.testing.assert_array_equal(
        mesh.cell_data["material"][0],
        by_x(fem.Mesh(mesh.points, mesh.cells[0].data, "hexahedron")),
    )
    # without the tag of the file, the made mesh has none
    source.pop("tag")
    [solid] = json.loads(meshes.generate(tools, "whole", sources=[source])[0])["solids"]
    assert solid["tags"] == []


# an extrusion (#516): a square section in the xy-plane, a quarter of a circle in the
# yz-plane around the x-axis as its path
SECTION = [
    made("Rectangle", "flat", a=[1.5, 0.5], b=[2.5, 1.5], n=[3, 3]),
    step("section", "embed", ["flat"], value=0),
]
ARC = [
    made("Point", "point", a=2),
    step("point_2d", "embed", ["point"], value=1),
    step("arc", "revolve", ["point_2d"], n=7, phi=90, axis="x"),
]
END = [
    made("Rectangle", "small", a=[1.75, 0.75], b=[2.25, 1.25], n=[3, 3]),
    step("end", "embed", ["small"], value=0),
]
BAR = step("bar", "extrude", ["section", "arc"])
TAPER = step("bar", "extrude", ["section", "arc", "end"])


@pytest.mark.parametrize(
    ("chain", "cells", "points"),
    [
        ([*SECTION, *ARC, BAR], "hexahedron", 3),
        ([*SECTION, *ARC, *END, TAPER], "hexahedron", 3),
        # a line along a path: quads in a plane, 2D points of the line and the path
        (
            [
                made("Line", "bottom", a=0, b=1, n=3),
                step("line_2d", "embed", ["bottom"], value=0),
                step("upright", "rotate", ["line_2d"], angle_deg=90, axis="z"),
                made("Line", "ahead", a=0, b=3, n=5),
                step("path_2d", "embed", ["ahead"], value=0),
                step("sheet", "extrude", ["upright", "path_2d"]),
            ],
            "quad",
            2,
        ),
        # a section of 3D points with a path of 1D points: a straight bar
        (
            [
                made("Rectangle", "flat", a=[0, 0], b=[1, 1], n=[3, 3]),
                step("face", "embed", ["flat"], value=0),
                step("turned", "rotate", ["face"], angle_deg=90, axis="y"),
                made("Line", "path", a=0, b=3, n=5),
                step("bar", "extrude", ["turned", "path"]),
            ],
            "hexahedron",
            3,
        ),
    ],
    ids=["arc", "taper", "plane", "straight"],
)
def test_the_dimensions_of_an_extrusion_are_those_of_felupe(chain, cells, points):
    assert errors({"schema_version": 5, "commands": chain}) == []
    last = chain[-1]["name"]
    known = meshtools.dimensions(chain)
    assert (known[last]["cell_type"], known[last]["points"]) == (cells, points)
    assert meshtools.input_problems(chain[-1], known) == []
    mesh = meshtools.generate(chain)[last]
    assert mesh.cell_type == cells
    assert mesh.points.shape[1] == points


def test_an_extrusion_is_that_of_felupe():
    chain = [*SECTION, *ARC, *END, TAPER]
    made_by_tool = meshtools.generate(chain)["bar"]
    sections = meshtools.generate(chain)
    felupe = sections["section"].extrude(sections["arc"], sections["end"])
    assert np.array_equal(made_by_tool.cells, felupe.cells)
    assert np.allclose(made_by_tool.points, felupe.points)
    # the section is interpolated to the end section: a smaller square at the end
    last = made_by_tool.points[-9:]
    assert np.ptp(last[:, 0]) == pytest.approx(0.5)
    assert np.ptp(made_by_tool.points[:9, 0]) == pytest.approx(1.0)
    # the cells of the section repeat per layer, 4 cells of the section 6 times
    assert made_by_tool.ncells == 4 * 6


def test_the_lines_of_an_extrusion():
    script = codegen({"schema_version": 5, "commands": [*SECTION, *ARC, BAR]})
    assert "bar = section.extrude(arc)" in script
    script = codegen({"schema_version": 5, "commands": [*SECTION, *ARC, *END, TAPER]})
    assert "bar = section.extrude(arc, other_mesh=end)" in script


def test_the_inputs_of_an_extrusion():
    known = meshtools.dimensions([*SECTION, *ARC, *END])
    # a section and a path of the wrong cells
    block = {"points": 3, "cells": 3, "cell_type": "hexahedron"}
    face = known["section"]
    line = known["arc"]
    extrude = step("bar", "extrude", ["block", "face"])
    assert meshtools.input_problems(extrude, {"block": block, "face": face}) == [
        "extrude needs a section of line or quad cells; 'block' has hexahedron cells.",
        "extrude needs a path of line cells; 'face' has quad cells.",
    ]
    # an end section of other cells
    taper = step("bar", "extrude", ["face", "line", "block"])
    problems = meshtools.input_problems(
        taper, {"face": face, "line": line, "block": block}
    )
    assert problems == [
        "extrude needs an end section of the cells and points of the section: "
        "'face' quad cells with 3D points, 'block' hexahedron cells with 3D points."
    ]
    # a quad section and a path in the plane of 2D points
    flat = {"points": 2, "cells": 2, "cell_type": "quad"}
    way = {"points": 2, "cells": 1, "cell_type": "line"}
    problems = meshtools.input_problems(
        step("bar", "extrude", ["flat", "way"]), {"flat": flat, "way": way}
    )
    assert len(problems) == 1
    assert problems[0].startswith("extrude of 'flat' needs 3D points")
    # the dimensions are those of a mesh that does not fit: none
    assert "bar" not in meshtools.dimensions(
        [*SECTION, *ARC, step("bar", "extrude", ["arc", "section"])]
    )
    # a path of unknown cells of a file is a path of lines, unless it has 3D cells
    path = {"command": "mesh.import", "name": "path", "file": "path.vtu"}
    unknown = meshtools.dimensions(
        [*SECTION, path, step("bar", "extrude", ["section", "path"])]
    )
    assert "bar" not in unknown
    typed = {**path, "cell_type": "line"}
    known = meshtools.dimensions(
        [*SECTION, typed, step("bar", "extrude", ["section", "path"])]
    )
    assert known["bar"]["cell_type"] == "hexahedron"


def test_the_cell_tags_of_an_extrusion_are_those_of_its_section():
    command = step("bar", "extrude", ["section", "arc", "end"])
    assert meshtools.tag_inputs(command) == ["section"]
    # repeated per layer, like the cells of the section: the cells of a layer are
    # those of the section (4 of them, in 6 layers)
    section = fem.Rectangle(a=(1.5, 0.5), b=(2.5, 1.5), n=(3, 3))
    section.tags = np.arange(section.ncells)
    chain = [*SECTION, *ARC, BAR]
    sections = meshtools.generate(chain)
    bar = sections["bar"]
    bar.tags = tags_of(bar, section)
    assert np.array_equal(bar.tags, np.tile(section.tags, 6))


def test_the_worker_makes_an_extrusion_and_reports_a_tangent_section():
    info, surfaces = meshes.generate([*SECTION, *ARC, BAR], "bar")
    info = json.loads(info)
    assert info["dimension"]["cell_type"] == "hexahedron" and "error" not in info
    assert list(surfaces) == ["hexahedron"]
    # a section in the plane of its path: the error of FElupe is the state of the mesh
    along = made("Line", "along", a=0, b=3, n=5)
    tangent = step("bar", "extrude", ["section", "along"])
    info, surfaces = meshes.generate([*SECTION, along, tangent], "bar")
    assert "is tangent to the section" in json.loads(info)["error"] and surfaces == {}


# --- triangulate (#516) ---
FACE = made("Rectangle", "face", a=[0, 0], b=[3, 2], n=[4, 3])
BLOCK = made("Cube", "block", a=[0, 0, 0], b=[2, 1, 1], n=[3, 2, 2])
TRIANGLES = step("triangles", "triangulate", ["face"])
TETRAS = step("tetras", "triangulate", ["block"])


@pytest.mark.parametrize(
    ("chain", "dimension"),
    [
        ([FACE, TRIANGLES], (2, 2, "triangle")),
        ([BLOCK, TETRAS], (3, 3, "tetra")),
        # a quad in space, e.g. embedded
        (
            [FACE, step("plane", "embed", ["face"], value=1)]
            + [step("triangles", "triangulate", ["plane"])],
            (3, 2, "triangle"),
        ),
    ],
    ids=["quads", "hexahedrons", "quads-in-space"],
)
def test_the_dimensions_of_a_triangulation(chain, dimension):
    known = meshtools.dimensions(chain)
    last = chain[-1]["name"]
    points, cells, cell_type = dimension
    assert known[last] == {"points": points, "cells": cells, "cell_type": cell_type}
    # the same as of the mesh that the script makes
    mesh = meshtools.generate(chain)[last]
    assert (mesh.dim, mesh.cell_type) == (points, cell_type)


def test_a_triangulation_is_that_of_felupe():
    # the conforming mode of FElupe: the cells of a structured grid fit to each other
    made_meshes = meshtools.generate([FACE, TRIANGLES, BLOCK, TETRAS])
    for name, source in (("triangles", fem.Rectangle), ("tetras", fem.Cube)):
        args = (
            dict(a=(0, 0), b=(3, 2), n=(4, 3))
            if source is fem.Rectangle
            else dict(a=(0, 0, 0), b=(2, 1, 1), n=(3, 2, 2))
        )
        felupe = source(**args).triangulate(mode=3)
        assert made_meshes[name].cell_type == felupe.cell_type
        np.testing.assert_array_equal(made_meshes[name].cells, felupe.cells)
        np.testing.assert_allclose(made_meshes[name].points, felupe.points)
    # 2 triangles per quad (6 quads), 6 tetras per hexahedron (2 hexahedrons)
    assert len(made_meshes["triangles"].cells) == 2 * 6
    assert len(made_meshes["tetras"].cells) == 6 * 2


def test_the_line_of_a_triangulation():
    document = {"schema_version": 5, "commands": [FACE, TRIANGLES]}
    script = codegen(document, evaluate=False)
    assert "triangles = face.triangulate(mode=3)" in script


def test_the_inputs_of_a_triangulation():
    known = meshtools.dimensions([FACE, TRIANGLES, BLOCK, TETRAS])
    # triangles and tetras are no input, and a line is no cell to triangulate
    again = step("again", "triangulate", ["triangles"])
    assert meshtools.input_problems(again, known) == [
        "triangulate needs a mesh of quad or hexahedron cells; 'triangles' has "
        "triangle cells."
    ]
    line = made("Line", "line", a=0, b=1, n=3)
    known = meshtools.dimensions([line])
    assert meshtools.input_problems(step("x", "triangulate", ["line"]), known) == [
        "triangulate needs a mesh of quad or hexahedron cells; 'line' has line cells."
    ]


def test_the_cell_tags_of_a_triangulation_are_per_cell():
    command = TRIANGLES
    assert meshtools.tag_inputs(command) == ["face"]
    assert meshtools.tags_per_cell(command) and not meshtools.tags_per_cell(BODY)
    assert meshtools.tags_call({**command, "name": "triangles"}) == (
        "triangles.tags",
        "tags_of",
        ["triangles", "face", "per_cell=True"],
    )
    assert meshtools.tags_call(BODY)[2] == ["body", "profile"]
    # every triangle of a quad has the tag of the quad: the nearest cell center of the
    # grid of the quads is that of the cell it was made of
    for source in (
        fem.Rectangle(a=(0, 0), b=(3, 2), n=(4, 3)),
        fem.Cube(a=(0, 0, 0), b=(2, 1, 1), n=(3, 2, 2)),
    ):
        source.tags = np.arange(source.ncells)
        triangulated = source.triangulate(mode=3)
        triangulated.tags = tags_of(triangulated, source, per_cell=True)
        centers = source.points[source.cells].mean(axis=1)
        parts = triangulated.points[triangulated.cells].mean(axis=1)
        nearest = np.abs(parts[:, None] - centers[None]).max(axis=2).argmin(axis=1)
        np.testing.assert_array_equal(triangulated.tags, nearest)
    # a triangulation of a mesh with tags has the tag of it
    tagged = {k: v for k, v in TAGGED.items() if k != "cell_type"}
    assert meshtools.tag_names([tagged, step("t", "triangulate", ["profile"])]) == {
        "profile": "material",
        "t": "material",
    }


def test_the_worker_makes_a_triangulation():
    info, surfaces = meshes.generate([BLOCK, TETRAS], "tetras")
    info = json.loads(info)
    assert info["dimension"]["cell_type"] == "tetra" and "error" not in info
    assert list(surfaces) == ["tetra"]


# --- subdivide (#516) ---
FINE = step("fine", "subdivide", ["face"])


@pytest.mark.parametrize(
    ("chain", "dimension"),
    [
        ([FACE, FINE], (2, 2, "quad")),
        (
            [FACE, TRIANGLES, step("fine", "subdivide", ["triangles"])],
            (2, 2, "triangle"),
        ),
        ([BLOCK, step("fine", "subdivide", ["block"])], (3, 3, "hexahedron")),
        ([BLOCK, TETRAS, step("fine", "subdivide", ["tetras"])], (3, 3, "tetra")),
    ],
    ids=["quads", "triangles", "hexahedrons", "tetras"],
)
def test_the_dimensions_of_a_subdivision(chain, dimension):
    # the cell type and the dimensions are those of the mesh, as FElupe makes it
    points, cells, cell_type = dimension
    assert meshtools.dimensions(chain)["fine"] == {
        "points": points,
        "cells": cells,
        "cell_type": cell_type,
    }
    mesh = meshtools.generate(chain)["fine"]
    assert (mesh.dim, mesh.cell_type) == (points, cell_type)


def test_a_subdivision_is_that_of_felupe():
    made_meshes = meshtools.generate(
        [FACE, FINE, BLOCK, step("fine3", "subdivide", ["block"])]
    )
    for name, source in (
        ("fine", fem.Rectangle(a=(0, 0), b=(3, 2), n=(4, 3))),
        ("fine3", fem.Cube(a=(0, 0, 0), b=(2, 1, 1), n=(3, 2, 2))),
    ):
        felupe = source.subdivide()
        np.testing.assert_array_equal(made_meshes[name].cells, felupe.cells)
        np.testing.assert_allclose(made_meshes[name].points, felupe.points)
    # 4 quads per quad (6 quads), 8 hexahedrons per hexahedron (2 hexahedrons)
    assert len(made_meshes["fine"].cells) == 4 * 6
    assert len(made_meshes["fine3"].cells) == 8 * 2


def test_the_line_of_a_subdivision():
    script = codegen({"schema_version": 5, "commands": [FACE, FINE]}, evaluate=False)
    assert "fine = face.subdivide()" in script


def test_the_inputs_of_a_subdivision():
    line = made("Line", "line", a=0, b=1, n=3)
    known = meshtools.dimensions([line])
    assert meshtools.input_problems(step("x", "subdivide", ["line"]), known) == [
        "subdivide needs a mesh of quad, triangle, hexahedron or tetra cells; 'line' "
        "has line cells."
    ]
    # a mesh of a file of cells that are not known before the read: its dimension
    # is that of its cells, whichever cell type it has
    source = {"command": "mesh.import", "name": "part", "file": "part.vtu"}
    fine = step("fine", "subdivide", ["part"])
    known = meshtools.dimensions([source, fine])
    assert known["fine"] == {"points": 3, "cells": 3, "cell_type": None}
    assert meshtools.input_problems(fine, known) == []


def _parents(mesh, fine):
    """The cell of a mesh that every cell of its subdivision lies in, by the center
    of the cell: the nearest center of a grid, else the cell whose barycentric
    coordinates of the point are not negative (tetras)."""
    centers = fine.points[fine.cells].mean(axis=1)
    if mesh.cell_type != "tetra":
        parents = mesh.points[mesh.cells].mean(axis=1)
        distance = np.abs(centers[:, None] - parents[None]).max(axis=2)
        return distance.argmin(axis=1)
    found = []
    for x in centers:
        for i, cell in enumerate(mesh.points[mesh.cells]):
            b = np.linalg.solve((cell[1:] - cell[0]).T, x - cell[0])
            if (np.r_[1 - b.sum(), b] > -1e-9).all():
                found.append(i)
                break
    return np.array(found)


@pytest.mark.parametrize(
    "mesh",
    [
        fem.Rectangle(n=(4, 3)),
        fem.Cube(n=(3, 3, 2)),
        fem.Cube(n=(3, 2, 2)).triangulate(mode=3),
    ],
    ids=["quad", "hexahedron", "tetra"],
)
def test_the_cell_tags_of_a_subdivision_are_per_layer(mesh):
    command = step("fine", "subdivide", ["face"])
    assert meshtools.tag_inputs(command) == ["face"]
    assert not meshtools.tags_per_cell(command)
    mesh.tags = np.arange(mesh.ncells) * 10
    fine = mesh.subdivide()
    fine.tags = tags_of(fine, mesh)
    # every cell has the tag of the cell it was made of
    np.testing.assert_array_equal(fine.tags, mesh.tags[_parents(mesh, fine)])


def test_the_worker_makes_a_subdivision():
    info, surfaces = meshes.generate([FACE, FINE], "fine")
    info = json.loads(info)
    assert info["dimension"]["cell_type"] == "quad" and "error" not in info


# --- convert (#605) ---
QUADRATIC = step("quadratic", "convert", ["block"])
COMPLETE = step("quadratic", "convert", ["block"], midfaces=True)


@pytest.mark.parametrize(
    ("chain", "dimension"),
    [
        ([BLOCK, QUADRATIC], (3, 3, "hexahedron20")),
        ([BLOCK, COMPLETE], (3, 3, "hexahedron27")),
        ([BLOCK, TETRAS, step("quadratic", "convert", ["tetras"])], (3, 3, "tetra10")),
        ([FACE, step("quadratic", "convert", ["face"])], (2, 2, "quad8")),
        (
            [FACE, step("quadratic", "convert", ["face"], midfaces=True)],
            (2, 2, "quad9"),
        ),
        (
            [FACE, TRIANGLES, step("quadratic", "convert", ["triangles"])],
            (2, 2, "triangle6"),
        ),
    ],
    ids=["hexahedron20", "hexahedron27", "tetra10", "quad8", "quad9", "triangle6"],
)
def test_the_dimensions_of_a_conversion(chain, dimension):
    # the cell type and the dimensions are those of the mesh, as FElupe makes it
    points, cells, cell_type = dimension
    assert meshtools.dimensions(chain)["quadratic"] == {
        "points": points,
        "cells": cells,
        "cell_type": cell_type,
    }
    mesh = meshtools.generate(chain)["quadratic"]
    assert (mesh.dim, mesh.cell_type) == (points, cell_type)
    # the cells of the mesh, with their points at the middle of the edges
    assert mesh.ncells == meshtools.generate(chain[:-1])[chain[-1]["inputs"][0]].ncells


def test_a_conversion_is_that_of_felupe():
    made_meshes = meshtools.generate([BLOCK, QUADRATIC])
    felupe = fem.Cube(a=(0, 0, 0), b=(2, 1, 1), n=(3, 2, 2)).convert(order=2)
    np.testing.assert_array_equal(made_meshes["quadratic"].cells, felupe.cells)
    np.testing.assert_allclose(made_meshes["quadratic"].points, felupe.points)
    # 12 corners and a point at the middle of every edge: 20 edges of 2 hexahedrons
    # with a face in common
    assert made_meshes["quadratic"].npoints == 12 + 20


def test_the_lines_of_a_conversion():
    tetra10 = step("quadratic", "convert", ["tetras"])
    quad9 = step("quad9", "convert", ["face"], midfaces=True)
    commands = [BLOCK, QUADRATIC, step("lagrange", "convert", ["block"], midfaces=True)]
    script = codegen({"schema_version": 5, "commands": commands}, evaluate=False)
    assert "quadratic = block.convert(order=2)" in script
    assert (
        "lagrange = block.convert(order=2, calc_midfaces=True, calc_midvolumes=True)"
        in script
    )
    # the faces of quads, without a volume
    script = codegen({"schema_version": 5, "commands": [FACE, quad9]}, evaluate=False)
    assert "quad9 = face.convert(order=2, calc_midfaces=True)" in script
    commands = [BLOCK, TETRAS, tetra10]
    script = codegen({"schema_version": 5, "commands": commands}, evaluate=False)
    assert "quadratic = tetras.convert(order=2)" in script


def test_the_inputs_of_a_conversion():
    line = made("Line", "line", a=0, b=1, n=3)
    known = meshtools.dimensions([line])
    assert meshtools.input_problems(step("x", "convert", ["line"]), known) == [
        "convert needs a mesh of tetra, hexahedron, triangle or quad cells; 'line' "
        "has line cells."
    ]
    # tetrahedrons and triangles have no midfaces of the regions of the app
    command = step("quadratic", "convert", ["tetras"], midfaces=True)
    known = meshtools.dimensions([BLOCK, TETRAS, command])
    assert "quadratic" not in known
    assert meshtools.input_problems(command, known) == [
        "convert with midfaces needs a mesh of quad or hexahedron cells; 'tetras' "
        "has tetra cells."
    ]
    # quadratic cells are no input of a tool of linear cells, not even of convert
    again = step("again", "convert", ["quadratic"])
    fine = step("fine", "subdivide", ["quadratic"])
    known = meshtools.dimensions([BLOCK, QUADRATIC, again, fine])
    assert "again" not in known and "fine" not in known
    assert meshtools.input_problems(fine, known) == [
        "subdivide needs a mesh of quad, triangle, hexahedron or tetra cells; "
        "'quadratic' has hexahedron20 cells."
    ]
    # a mesh of a file of cells that are not known before the read: its dimension
    # is that of its cells, whichever cell type it has
    source = {"command": "mesh.import", "name": "part", "file": "part.vtu"}
    known = meshtools.dimensions([source, step("q", "convert", ["part"])])
    assert known["q"] == {"points": 3, "cells": 3, "cell_type": None}
    command = step("q", "convert", ["part"], midfaces=True)
    known = meshtools.dimensions([source, command])
    assert known["q"] == {"points": 3, "cells": 3, "cell_type": "hexahedron27"}
    assert meshtools.input_problems(command, known) == []


def test_the_cell_tags_of_a_conversion_are_those_of_its_mesh():
    command = step("quadratic", "convert", ["block"])
    assert meshtools.tag_inputs(command) == ["block"]
    mesh = fem.Cube(n=(3, 3, 2))
    mesh.tags = np.arange(mesh.ncells) * 10
    quadratic = mesh.convert(order=2)
    quadratic.tags = tags_of(quadratic, mesh)
    np.testing.assert_array_equal(quadratic.tags, mesh.tags)


def test_the_worker_makes_a_conversion():
    info, surfaces = meshes.generate(
        [BLOCK, TETRAS, step("q", "convert", ["tetras"])], "q"
    )
    info = json.loads(info)
    assert info["dimension"]["cell_type"] == "tetra10" and "error" not in info
    assert list(surfaces) == ["tetra10"]


# --- convert cells (#661) ---
LINEAR = {"quad": FACE, "triangle": TRIANGLES, "hexahedron": BLOCK, "tetra": TETRAS}
CHAINS = {"quad": [FACE], "triangle": [FACE, TRIANGLES], "hexahedron": [BLOCK]}
CHAINS["tetra"] = [BLOCK, TETRAS]
QUADRATIC_OF = {
    **dict.fromkeys(["quad8", "quad9"], "quad"),
    "triangle6": "triangle",
    **dict.fromkeys(["hexahedron20", "hexahedron27"], "hexahedron"),
    "tetra10": "tetra",
}
PAIRS = [
    (source, target)
    for source, targets in meshtools.tools()["convert_cells"]["x-dimension"][
        "conversions"
    ].items()
    for target in targets
]


def converted(name, mesh, cell_type):
    return step(name, "convert_cells", [mesh], cell_type=cell_type)


def chain_of(cell_type):
    """The commands of a mesh of a cell type: a linear one of the tools, or one
    converted from it."""
    linear = QUADRATIC_OF.get(cell_type, cell_type)
    chain = CHAINS[linear]
    if linear == cell_type:
        return chain, chain[-1]["name"]
    return [*chain, converted("source", chain[-1]["name"], cell_type)], "source"


def test_the_conversions_of_cells():
    assert len(PAIRS) == 16
    # every conversion goes both ways
    assert all((target, source) in PAIRS for source, target in PAIRS)
    assert meshtools.conversions("quad") == ["quad8", "quad9"]
    assert meshtools.conversions("tetra10") == ["tetra"]
    assert meshtools.conversions("line") == []


@pytest.mark.parametrize(("source", "target"), PAIRS, ids="-".join)
def test_a_conversion_of_cells(source, target):
    chain, name = chain_of(source)
    commands = [*chain, converted("made", name, target)]
    dimension = meshtools.dimensions(commands)["made"]
    dim = meshtools.CELLS[target]
    assert dimension == {"points": dim, "cells": dim, "cell_type": target}
    made_meshes = meshtools.generate(commands)
    mesh = made_meshes["made"]
    assert mesh.cell_type == target
    # the mesh of the cell type made the direct way: the same points and cells
    reference_chain, reference = chain_of(target)
    expected = meshtools.generate(reference_chain)[reference]
    np.testing.assert_allclose(mesh.points, expected.points)
    np.testing.assert_array_equal(mesh.cells, expected.cells)
    assert mesh.ncells == made_meshes[name].ncells


def test_a_round_trip_of_a_conversion_of_cells():
    commands = [
        BLOCK,
        converted("lagrange", "block", "hexahedron27"),
        converted("back", "lagrange", "hexahedron"),
    ]
    made_meshes = meshtools.generate(commands)
    np.testing.assert_array_equal(
        made_meshes["back"].points, made_meshes["block"].points
    )
    np.testing.assert_array_equal(made_meshes["back"].cells, made_meshes["block"].cells)


def test_a_trimmed_mesh_is_an_input_of_the_other_tools():
    # e.g. a mesh of tetra10 of Gmsh trimmed for a triangulation or a stack (#654)
    commands = [
        BLOCK,
        QUADRATIC,
        converted("linear", "quadratic", "hexahedron"),
        step("tetras", "triangulate", ["linear"]),
    ]
    known = meshtools.dimensions(commands)
    assert known["tetras"]["cell_type"] == "tetra"
    assert meshtools.input_problems(commands[-1], known) == []


def test_the_lines_of_a_conversion_of_cells():
    commands = [BLOCK, converted("lagrange", "block", "hexahedron27")]
    script = codegen({"schema_version": 5, "commands": commands}, evaluate=False)
    assert 'lagrange = convert_cells(block, cell_type="hexahedron27")' in script
    # the helper is a part of the script
    assert "def convert_cells(mesh, cell_type):" in script
    script = codegen({"schema_version": 5, "commands": [BLOCK]}, evaluate=False)
    assert "def convert_cells" not in script


def test_the_inputs_of_a_conversion_of_cells():
    command = converted("x", "block", "tetra10")
    known = meshtools.dimensions([BLOCK, command])
    assert "x" not in known
    assert meshtools.input_problems(command, known) == [
        "'block' has hexahedron cells, which convert to hexahedron20 or "
        "hexahedron27, not tetra10."
    ]
    line = made("Line", "line", a=0, b=1, n=3)
    command = converted("x", "line", "quad8")
    assert meshtools.input_problems(command, meshtools.dimensions([line])) == [
        "convert_cells to quad8 needs a mesh of quad or quad9 cells; 'line' has line "
        "cells."
    ]
    # a mesh of a file of cells that are not known before the read: the cell type is
    # the one it converts to, the read checks the one it has
    source = {"command": "mesh.import", "name": "part", "file": "part.msh"}
    command = converted("linear", "part", "tetra")
    known = meshtools.dimensions([source, command])
    assert known["linear"] == {"points": 3, "cells": 3, "cell_type": "tetra"}
    assert meshtools.input_problems(command, known) == []
    command = converted("lagrange", "part", "hexahedron27")
    known = meshtools.dimensions([source, command])
    assert known["lagrange"] == {"points": 3, "cells": 3, "cell_type": "hexahedron27"}
    command = converted("x", "part", "quad9")
    assert meshtools.input_problems(command, meshtools.dimensions([source])) == [
        "convert_cells to quad9 needs a mesh of quad or quad8 cells; 'part' has 3D "
        "cells."
    ]


@pytest.mark.parametrize("target", ["hexahedron27", "hexahedron"])
def test_the_cell_tags_of_a_conversion_of_cells(target):
    command = converted("made", "mesh", target)
    assert meshtools.tag_inputs(command) == ["mesh"]
    mesh = fem.Cube(n=(3, 3, 2))
    if target == "hexahedron":
        mesh = convert_cells(mesh, "hexahedron20")
    mesh.tags = np.arange(mesh.ncells) * 10
    made_mesh = convert_cells(mesh, target)
    made_mesh.tags = tags_of(made_mesh, mesh)
    np.testing.assert_array_equal(made_mesh.tags, mesh.tags)


def test_the_worker_makes_a_conversion_of_cells():
    commands = [BLOCK, TETRAS, step("q", "convert", ["tetras"])]
    info, surfaces = meshes.generate([*commands, converted("t", "q", "tetra")], "t")
    info = json.loads(info)
    assert info["dimension"]["cell_type"] == "tetra" and "error" not in info
    assert list(surfaces) == ["tetra"]
