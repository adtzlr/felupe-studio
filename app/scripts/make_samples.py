"""Create the sample models of the app (``File ▸ Samples``, #32).

Every sample is a folder ``app/samples/NN_<id>`` (#350) with a project file
``model.felupe.json``, its mesh files, its picture ``thumbnail.svg`` and its
``sample.json`` (title, description and topics); the prefix ``NN_`` is the order of
the list below. The samples are committed; this script documents how they were made
and writes them again. Run it from the
repository root with ``python app/scripts/make_samples.py``.
``tests/test_samples.py`` solves every sample with FElupe.

Units: mm, N and MPa.
"""

import json
import os
import re
from pathlib import Path

import felupe as fem
import meshio
import numpy as np

from felupe_studio.codegen import codegen
from felupe_studio.commands import SCHEMA_VERSION
from felupe_studio.project import dumps

HERE = Path(__file__).parents[1] / "samples"
PALETTE = Path(__file__).parents[1] / "src" / "viewer" / "palette.ts"

# the samples of the app, in the order of the list
SAMPLES = [
    {
        "id": "two-materials",
        "title": "Bar of two materials",
        "description": "A bar of a Gmsh file, a stiff half of hexahedrons and a soft, "
        "nearly incompressible half of tetrahedrons, pulled at its clamped end.",
        "topics": [
            "Gmsh",
            "two cell types",
            "u and u-p-J",
            "force-displacement curve",
        ],
    },
    {
        "id": "material-test",
        "title": "Material test: uniaxial tension",
        "description": "An eighth of a cube with symmetry planes, made by the mesh "
        "tool Cube with one cell per axis by default, stretched to twice its length; "
        "the curve is the analytical one of the incompressible Neo-Hooke model. Two "
        "invented measurements of a rubber in uniaxial tension and compression, as "
        "CSV files of a test machine, to compare with the material and to fit it.",
        "topics": ["load case", "symmetry", "u-p-J", "mesh tools", "measurements"],
    },
    {
        "id": "shear-mount",
        "title": "Mount in shear",
        "description": "A hyperelastic layer bonded between two steel sheets, sheared "
        "by the top sheet by its height. The mesh tools make the layers from the "
        "length, the width, the height and the thickness of the sheets, with nearly "
        "square cells in the plane.",
        "topics": [
            "Mooney-Rivlin",
            "three sections",
            "shear load case",
            "mesh tools",
            "parameters",
        ],
    },
    {
        "id": "glued-plate",
        "title": "Hyperelastic block with a rigid plate",
        "description": "A hyperelastic block on a fixed base, its top face glued to a "
        "rigid plate that is moved sideways and tilted at the same time.",
        "topics": [
            "control points",
            "multi-point constraint",
            "rotation point",
            "ramps with their own values",
        ],
    },
    {
        "id": "sandwich-spring",
        "title": "Sandwich spring with parameters",
        "description": "Hyperelastic discs between steel sheets, sheared by the top "
        "sheet. A Python script makes the mesh from the radius, the number and the "
        "height of the layers, the thickness of the sheets and the fineness; the "
        "shear and the increments are expressions of the parameters.",
        "topics": [
            "parameters",
            "mesh script",
            "expressions",
            "point sets at bounds",
            "shear",
        ],
    },
    {
        "id": "sandwich-spring-axisymmetric",
        "title": "Axisymmetric sandwich spring",
        "description": "The hyperelastic discs between steel sheets as an axisymmetric "
        "model: the section in the xy-plane, x is the axis. The first sheet is "
        "pressed along the axis against the fixed last one; the force is the total "
        "over the circumference.",
        "topics": ["axisymmetric", "2D mesh script", "parameters", "compression"],
    },
    {
        "id": "plastic-plate",
        "title": "Elastic-plastic plate with a hole",
        "description": "A quarter of a steel plate with a hole and two symmetry "
        "planes, pulled beyond its yield stress and back to the start. A script makes "
        "the mesh from the radius of the hole, the width and the fineness. The stress "
        "at the hole yields first; the curve unloads elastically, crosses zero force "
        "at the remaining elongation and yields again in compression. The contour of "
        "the equivalent plastic strain shows the plastic zone.",
        "topics": ["plasticity", "unloading", "plane strain", "2D mesh script"],
    },
    {
        "id": "bushing-tools",
        "title": "Bushing made with mesh tools",
        "description": "A bushing of a hyperelastic material with the Mullins effect "
        "between two steel sleeves, its meshes made in the app with the mesh tools of "
        "FElupe: two lines filled between, with runouts, revolved about the axis, and "
        "the sleeves as revolved rectangles. Change a parameter and the meshes "
        "follow. The job cycle moves the inner sleeve by 6 mm and back, by 6 mm "
        "again, which needs less force (the Mullins effect), on to 9 mm and back; the "
        "job twist then moves it radially, twists and tilts it by a rigid connection.",
        "topics": [
            "mesh tools",
            "parameters",
            "Mullins effect",
            "load cycle",
            "rotation point",
        ],
    },
    {
        "id": "hyperelastic-spring",
        "title": "Hyperelastic spring with end stops",
        "description": "A half of a nearly incompressible hyperelastic spring bonded "
        "to two plates, compressed and then sheared by the lower plate. The plates "
        "are end stops, rigid planes in contact with the points on the outer surface "
        "with friction: the bulging spring touches the upper one and gets stiffer. "
        "In the shear, its inner cavity touches itself.",
        "topics": [
            "contacts",
            "rigid surfaces",
            "friction",
            "self contact",
            "three-field variation",
            "point set on the surface",
        ],
    },
    {
        "id": "mount-on-plate",
        "title": "Hyperelastic mount on a plate",
        "description": "A hyperelastic mount pressed onto a thin steel plate that is "
        "clamped at its edges, a quarter with two symmetry planes. The mount touches "
        "the plate by a contact between bodies with friction: the plate bends under "
        "it, and the bulging mount slides outwards on the plate.",
        "topics": [
            "contact between bodies",
            "friction",
            "mesh tools",
            "symmetry",
        ],
    },
    {
        "id": "engine-mount",
        "title": "Engine mount",
        "description": "An engine mount in plane strain: a soft body between an "
        "inner and an outer metal part, with cavities. The inner metal part is moved "
        "vertically and then horizontally, there and back, and the soft body touches "
        "itself across the cavities, with friction. The metal parts are rigid, all of "
        "their points move with boundaries.",
        "topics": [
            "plane strain",
            "contact between bodies",
            "friction",
            "rigid parts",
            "two jobs",
        ],
    },
    {
        "id": "third-medium-contact",
        "title": "Third medium contact",
        "description": "A frame of a soft hyperelastic material around a third "
        "medium, like Fig. 13 of Vorwerk, Schröder and Wriggers (2027). The middle of "
        "the upper beam is pressed down until it touches the lower beam and released "
        "again. The third medium fills the cavity: a mixed field θ of the displacement "
        "gradient stabilizes it (fem.ThirdMediumContactMixed), and it transfers the "
        "contact forces without a contact search.",
        "topics": [
            "third medium",
            "mixed field θ",
            "mesh tools",
            "there and back",
        ],
    },
]


def folder_of(sample):
    """The folder of a sample: its id with the prefix of its place in the list."""
    number = next(i for i, s in enumerate(SAMPLES, 1) if s["id"] == sample)
    return HERE / f"{number:02d}_{sample}"


def write(sample, commands, meshes):
    """Write the project file, the mesh files (name: meshio.Mesh, or the text of a
    script that makes meshes, #182), the picture and the description of a sample."""
    folder = folder_of(sample)
    folder.mkdir(parents=True, exist_ok=True)
    entry = next(s for s in SAMPLES if s["id"] == sample)
    description = {k: entry[k] for k in ("title", "description", "topics")}
    text = json.dumps(description, indent=2, ensure_ascii=False) + "\n"
    (folder / "sample.json").write_text(text, encoding="utf-8")
    for name, mesh in meshes.items():
        if isinstance(mesh, str):
            (folder / name).write_text(mesh, encoding="utf-8")
            continue
        kwargs = {"file_format": "gmsh22"} if name.endswith(".msh") else {}
        mesh.write(folder / name, binary=False, **kwargs)
    document = {"schema_version": SCHEMA_VERSION, "commands": commands}
    (folder / "model.felupe.json").write_text(dumps(document), encoding="utf-8")
    (folder / "thumbnail.svg").write_text(thumbnail(folder), encoding="utf-8")


# the corner points of the faces of the solid cells, numbered like meshio
FACES = {
    "hexahedron": [
        [0, 3, 2, 1],
        [4, 5, 6, 7],
        [0, 1, 5, 4],
        [1, 2, 6, 5],
        [2, 3, 7, 6],
        [3, 0, 4, 7],
    ],
    "tetra": [[0, 2, 1], [0, 1, 3], [1, 2, 3], [0, 3, 2]],
}
# quadratic cells and the MINI element (tetra5): the faces of their corner points
FACES["hexahedron20"] = FACES["hexahedron27"] = FACES["hexahedron"]
FACES["tetra5"] = FACES["tetra10"] = FACES["tetra"]
# the 2D cells of 2D models (#175) are faces in the xy-plane
FACES["quad"] = FACES["quad8"] = FACES["quad9"] = [[0, 1, 2, 3]]
FACES["triangle"] = FACES["triangle4"] = FACES["triangle6"] = [[0, 1, 2]]


def _view(azimuth=-55, elevation=20.264):
    """The camera basis (right, up, back) of the default view of the viewer."""
    az, el = np.radians(azimuth), np.radians(elevation)
    back = np.array([np.cos(el) * np.cos(az), np.cos(el) * np.sin(az), np.sin(el)])
    right = np.cross([0, 0, 1], back)
    right /= np.linalg.norm(right)
    return right, np.cross(back, right), back


def thumbnail(folder, width=160, height=100, margin=6):
    """An SVG picture of a sample (#127): the outer faces of its sections in the
    default view of the viewer and in their colors, with the edges of the cells.

    The model is built by the generated script without evaluating the jobs, so the
    picture shows exactly the sections of the app (cell sets, merged points)."""
    document = loads_project(folder)
    colors = re.findall(r'"(#[0-9a-f]{6})", //', PALETTE.read_text(encoding="utf-8"))
    namespace = {}
    cwd = os.getcwd()
    os.chdir(folder)
    try:
        exec(codegen(document, evaluate=False), namespace)
    finally:
        os.chdir(cwd)
    sections = [c for c in document["commands"] if c["command"] == "section.add"]
    faces = {}  # sorted corner points -> (corner points, cell center, color)
    planar = False
    for i, section in enumerate(sections):
        mesh = namespace[f"solid_{section['name']}"].field[0].region.mesh
        # the cells of a 2D model in the plane z = 0, seen from z (#175)
        if mesh.dim == 2:
            planar = True
            mesh = fem.Mesh(
                np.pad(mesh.points, ((0, 0), (0, 1))), mesh.cells, mesh.cell_type
            )
        for cell in mesh.cells:
            center = mesh.points[cell].mean(axis=0)
            for face in FACES[mesh.cell_type]:
                corners = cell[face]
                key = tuple(sorted(corners))
                if key in faces:
                    del faces[key]  # inner face, shared by two cells
                else:
                    faces[key] = (corners, center, colors[i % len(colors)], mesh)
    right, up, back = np.eye(3) if planar else _view()
    light = back + 0.5 * up - 0.3 * right
    light /= np.linalg.norm(light)
    polygons = []
    for corners, center, color, mesh in faces.values():
        x = mesh.points[corners]
        normal = np.cross(x[1] - x[0], x[2] - x[0])
        if not np.linalg.norm(normal):
            # by the diagonals of a quad with a collapsed edge (e.g. at an axis)
            normal = np.cross(x[2] - x[0], x[-1] - x[1])
        if not np.linalg.norm(normal):
            continue  # a face without area
        normal /= np.linalg.norm(normal)
        if planar:
            normal = back
        elif normal @ (x.mean(axis=0) - center) < 0:
            normal = -normal
        if normal @ back <= 1e-9:
            continue  # facing away from the camera
        shade = 0.5 + 0.5 * max(0.0, normal @ light)
        rgb = [int(color[k : k + 2], 16) for k in (1, 3, 5)]
        fill = "#" + "".join(f"{round(c * shade):02x}" for c in rgb)
        polygons.append((float(x.mean(axis=0) @ back), x @ right, -(x @ up), fill))
    polygons.sort(key=lambda p: p[0])
    xy = np.vstack([np.column_stack([p[1], p[2]]) for p in polygons])
    lower, upper = xy.min(axis=0), xy.max(axis=0)
    scale = min(
        (width - 2 * margin) / (upper - lower)[0],
        (height - 2 * margin) / (upper - lower)[1],
    )
    offset = (np.array([width, height]) - scale * (upper - lower)) / 2
    lines = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}">',
        '<g stroke="#000" stroke-opacity="0.55" stroke-width="0.4" '
        'stroke-linejoin="round">',
    ]
    for _, px, py, fill in polygons:
        points = scale * (np.column_stack([px, py]) - lower) + offset
        text = " ".join(f"{u:.1f},{v:.1f}" for u, v in points)
        lines.append(f'<polygon points="{text}" fill="{fill}"/>')
    lines += ["</g>", "</svg>", ""]
    return "\n".join(lines)


def loads_project(folder):
    """The command list of a sample."""
    return json.loads((folder / "model.felupe.json").read_text(encoding="utf-8"))


def shear_mount():
    """A hyperelastic block bonded between two steel sheets, sheared by the top sheet
    by the height of the block (#602). The mesh tool Cube makes the three layers from
    the parameters, the same points across the width and the length: ``cells`` along
    the length and ``round(cells * width / length)`` across the width, so that the
    cells are nearly square in the plane, ``cells_height`` through the soft layer and
    ``cells_sheet`` through a sheet. The meshes share the points of the faces
    between them. The defaults are those of the mesh file before."""
    across = [
        "cells + 1",
        "round(cells * width / length) + 1",
    ]
    commands = [
        {
            "command": "model.settings",
            "name": "settings",
            "units": {"length": "mm", "force": "N"},
        },
        parameter("length", 40, "Length", quantity="length", min=10, max=200, step=5),
        parameter("width", 40, "Width", quantity="length", min=10, max=200, step=5),
        parameter(
            "height",
            20,
            "Height of the soft layer",
            quantity="length",
            min=2,
            max=50,
            step=1,
        ),
        parameter(
            "sheet",
            5,
            "Thickness of a steel sheet",
            quantity="length",
            min=1,
            max=10,
            step=0.5,
        ),
        parameter(
            "cells", 8, "Number of cells along the length", integer=True, min=1, max=30
        ),
        parameter(
            "cells_height",
            4,
            "Number of cells through the soft layer",
            integer=True,
            min=1,
            max=20,
        ),
        parameter(
            "cells_sheet",
            1,
            "Number of cells through a sheet",
            integer=True,
            min=1,
            max=4,
        ),
        made(
            "bottom_mesh",
            "Cube",
            a=[0, 0, 0],
            b=["length", "width", "sheet"],
            n=[*across, "cells_sheet + 1"],
        ),
        made(
            "soft_mesh",
            "Cube",
            a=[0, 0, "sheet"],
            b=["length", "width", "sheet + height"],
            n=[*across, "cells_height + 1"],
        ),
        made(
            "top_mesh",
            "Cube",
            a=[0, 0, "sheet + height"],
            b=["length", "width", "2 * sheet + height"],
            n=[*across, "cells_sheet + 1"],
        ),
        {"command": "cellset.from_file", "name": "bottom_sheet", "mesh": "bottom_mesh"},
        {"command": "cellset.from_file", "name": "soft_layer", "mesh": "soft_mesh"},
        {"command": "cellset.from_file", "name": "top_sheet", "mesh": "top_mesh"},
        {
            "command": "material.add",
            "name": "steel",
            "model": "LinearElasticLargeStrain",
            "parameters": {"E": 210000, "nu": 0.3},
        },
        {
            "command": "material.add",
            "name": "hyperelastic",
            "model": "MooneyRivlin",
            "parameters": {"C10": 0.4, "C01": 0.1},
        },
        {
            "command": "section.add",
            "name": "bottom",
            "cellset": "bottom_sheet",
            "material": "steel",
            "formulation": "u",
        },
        {
            "command": "section.add",
            "name": "block",
            "cellset": "soft_layer",
            "material": "hyperelastic",
            "formulation": "u-p-J",
            "bulk": 2000,
        },
        {
            "command": "section.add",
            "name": "top",
            "cellset": "top_sheet",
            "material": "steel",
            "formulation": "u",
        },
        {
            "command": "loadcase.add",
            "name": "shear",
            "type": "shear",
            "axis": "x",
            "normal": "z",
            "symmetry": False,
        },
        {
            "command": "step.add",
            "name": "shearing",
            "ramp": {"num": 10, "items": [{"target": "shear", "end": "height"}]},
        },
        {"command": "job.add", "name": "job", "steps": ["shearing"], "curve": "shear"},
    ]
    write("shear-mount", commands, {})


def glued_plate():
    """A hyperelastic block whose top face follows a rigid plate (#102): a multi-point
    constraint to a control point above the face, with a rotation point. The plate
    is moved in x by 8 mm and tilted about y by 0.1 rad in the same step."""
    mesh = fem.Cube(b=(40, 40, 20), n=(9, 9, 5))
    cells = meshio.Mesh(mesh.points, [("hexahedron", mesh.cells)])
    commands = [
        {
            "command": "model.settings",
            "name": "settings",
            "units": {"length": "mm", "force": "N"},
        },
        {"command": "mesh.import", "name": "block", "file": "block.vtu"},
        {"command": "cellset.from_file", "name": "all_cells", "mesh": "block"},
        {
            "command": "material.add",
            "name": "hyperelastic",
            "model": "MooneyRivlin",
            "parameters": {"C10": 0.4, "C01": 0.1},
        },
        {
            "command": "section.add",
            "name": "soft_block",
            "cellset": "all_cells",
            "material": "hyperelastic",
            "formulation": "u-p-J",
            "bulk": 2000,
        },
        {
            "command": "pointset.add",
            "name": "base",
            "select": {"axis": "z", "value": 0},
        },
        {
            "command": "pointset.add",
            "name": "top",
            "select": {"axis": "z", "value": 20},
        },
        # the center of the plate above the top face, and its rotation point beside
        # it (points at the same coordinates would be merged)
        {"command": "point.add", "name": "plate", "coordinates": [20, 20, 25]},
        {"command": "point.add", "name": "tilt", "coordinates": [20, 20, 30]},
        {
            "command": "boundary.add",
            "name": "fixed",
            "pointset": "base",
            "constrained": ["x", "y", "z"],
        },
        {
            "command": "boundary.add",
            "name": "shift",
            "pointset": "plate",
            "constrained": ["x"],
        },
        {
            "command": "boundary.add",
            "name": "hold",
            "pointset": "plate",
            "constrained": ["y", "z"],
        },
        {
            "command": "boundary.add",
            "name": "tilt_y",
            "pointset": "tilt",
            "constrained": ["y"],
        },
        {
            "command": "boundary.add",
            "name": "tilt_lock",
            "pointset": "tilt",
            "constrained": ["x", "z"],
        },
        {
            "command": "mpc.add",
            "name": "glue",
            "points": "top",
            "center": "plate",
            "constrained": ["x", "y", "z"],
            "rotation": "tilt",
        },
        {
            "command": "step.add",
            "name": "shift_and_tilt",
            "ramp": {
                "num": 8,
                "items": [
                    {"target": "shift", "end": 8},
                    {"target": "tilt_y", "end": 0.1},
                ],
            },
        },
        {
            "command": "job.add",
            "name": "job",
            "steps": ["shift_and_tilt"],
            "curve": "shift",
        },
    ]
    write("glued-plate", commands, {"block.vtu": cells})


# the script of the mesh of the sandwich spring (#184), run with the parameters
SANDWICH_SPRING = '''"""A sandwich spring: hyperelastic discs between steel sheets.

FElupe Studio runs this script with the parameters of the model as variables:
radius, layers, height, sheet, cells and cells_height. It makes a dict of two meshes
on the same points, the soft and the metal one, from the bottom: a sheet, then a
soft layer and a sheet per layer.
"""

import felupe as fem
import numpy as np

# the parameters of the model, or these values if the script runs alone
radius = globals().get("radius", 50)
layers = globals().get("layers", 3)
height = globals().get("height", 8)
sheet = globals().get("sheet", 2)
cells = globals().get("cells", 4)
cells_height = globals().get("cells_height", 2)

disc = fem.Circle(radius=radius, n=cells)

# the thickness and the number of cells through it of every layer, from the bottom:
# one cell through a sheet
thickness = [sheet] + [height, sheet] * layers
divisions = [1] + [cells_height, 1] * layers
bottom = np.concatenate([[0], np.cumsum(thickness)[:-1]])
parts = [
    disc.expand(n=n + 1, z=t).translate(z, axis=2)
    for t, n, z in zip(thickness, divisions, bottom, strict=True)
]

# all layers on the same points, merged at the faces between them
stack = fem.MeshContainer(parts, merge=True, decimals=8)
mesh = {
    "soft": fem.MeshContainer(stack.meshes[1::2]).stack(),
    "metal": fem.MeshContainer(stack.meshes[0::2]).stack(),
}
'''


def sandwich_spring():
    """Hyperelastic discs between steel sheets (#184), made by a script with parameters
    (#180, #182): the base sheet fixed, the top sheet sheared by half of the height of
    the soft layers (an expression of the parameters, #242: 12 mm, a shear strain of
    0.5), in two increments per cell of the radius. The bottom and the top are point
    sets at the bounds of the meshes (#181), so they follow the number and the height
    of the layers."""

    def parameter(name, value, description, **options):
        return {
            "command": "parameter.add",
            "name": name,
            "value": value,
            **options,
            "description": description,
        }

    commands = [
        {
            "command": "model.settings",
            "name": "settings",
            "units": {"length": "mm", "force": "N"},
        },
        parameter(
            "radius",
            50,
            "Radius of the discs",
            quantity="length",
            min=20,
            max=100,
            step=5,
        ),
        parameter("layers", 3, "Number of soft layers", integer=True, min=1, max=6),
        parameter(
            "height",
            8,
            "Height of a soft layer",
            quantity="length",
            min=2,
            max=20,
            step=1,
        ),
        parameter(
            "sheet",
            2,
            "Thickness of a steel sheet",
            quantity="length",
            min=1,
            max=5,
            step=0.5,
        ),
        parameter(
            "cells",
            4,
            "Fineness of the discs (n of fem.Circle)",
            integer=True,
            min=2,
            max=8,
        ),
        parameter(
            "cells_height",
            2,
            "Number of cells through a soft layer",
            integer=True,
            min=1,
            max=8,
        ),
        {
            "command": "mesh.script",
            "name": "soft_mesh",
            "file": "sandwich_spring.py",
            "item": "soft",
        },
        {
            "command": "mesh.script",
            "name": "metal_mesh",
            "file": "sandwich_spring.py",
            "item": "metal",
        },
        {"command": "cellset.from_file", "name": "soft_cells", "mesh": "soft_mesh"},
        {"command": "cellset.from_file", "name": "metal_cells", "mesh": "metal_mesh"},
        {
            "command": "material.add",
            "name": "hyperelastic",
            "model": "NeoHooke",
            "parameters": {"mu": 0.5},
        },
        {
            "command": "material.add",
            "name": "steel",
            "model": "LinearElasticLargeStrain",
            "parameters": {"E": 210000, "nu": 0.3},
        },
        {
            "command": "section.add",
            "name": "soft_layers",
            "cellset": "soft_cells",
            "material": "hyperelastic",
            "formulation": "u-p-J",
            "bulk": 1000,
        },
        {
            "command": "section.add",
            "name": "steel_sheets",
            "cellset": "metal_cells",
            "material": "steel",
            "formulation": "u",
        },
        {
            "command": "pointset.add",
            "name": "base",
            "select": {"bound": "min", "axis": "z"},
        },
        {
            "command": "pointset.add",
            "name": "top",
            "select": {"bound": "max", "axis": "z"},
        },
        {
            "command": "boundary.add",
            "name": "fixed",
            "pointset": "base",
            "constrained": ["x", "y", "z"],
        },
        {
            "command": "boundary.add",
            "name": "shear",
            "pointset": "top",
            "constrained": ["x"],
        },
        # the top sheet is guided in y and z, by two boundaries, so that a ramp of
        # guide_z may compress the spring as well
        {
            "command": "boundary.add",
            "name": "guide_y",
            "pointset": "top",
            "constrained": ["y"],
        },
        {
            "command": "boundary.add",
            "name": "guide_z",
            "pointset": "top",
            "constrained": ["z"],
        },
        {
            "command": "step.add",
            "name": "shearing",
            "ramp": {
                "num": "2 * cells",
                "items": [{"target": "shear", "end": "0.5 * layers * height"}],
            },
        },
        {"command": "job.add", "name": "job", "steps": ["shearing"], "curve": "shear"},
    ]
    write("sandwich-spring", commands, {"sandwich_spring.py": SANDWICH_SPRING})


# the script of the mesh of the axisymmetric sandwich spring (#175)
SANDWICH_SPRING_2D = '''"""A sandwich spring as an axisymmetric model.

The section of hyperelastic discs between steel sheets in the xy-plane: x is the axis of
rotation, y the radius. FElupe Studio runs this script with the parameters of the
model as variables: radius, layers, height, sheet, cells and cells_height. It makes
a dict of two meshes on the same points, the soft and the metal one, along the
axis: a sheet, then a soft layer and a sheet per layer.
"""

import felupe as fem
import numpy as np

# the parameters of the model, or these values if the script runs alone
radius = globals().get("radius", 50)
layers = globals().get("layers", 1)
height = globals().get("height", 20)
sheet = globals().get("sheet", 2)
cells = globals().get("cells", 20)
cells_height = globals().get("cells_height", 8)

# the thickness and the number of cells through it of every layer, along the axis:
# one cell through a sheet
thickness = [sheet] + [height, sheet] * layers
divisions = [1] + [cells_height, 1] * layers
start = np.concatenate([[0], np.cumsum(thickness)[:-1]])
parts = [
    fem.Rectangle(a=(x, 0), b=(x + t, radius), n=(n + 1, cells + 1))
    for t, n, x in zip(thickness, divisions, start, strict=True)
]

# all layers on the same points, merged at the edges between them
stack = fem.MeshContainer(parts, merge=True, decimals=8)
mesh = {
    "soft": fem.MeshContainer(stack.meshes[1::2]).stack(),
    "metal": fem.MeshContainer(stack.meshes[0::2]).stack(),
}
'''


def parameter(name, value, description, **options):
    """A parameter of a sample (#180)."""
    return {
        "command": "parameter.add",
        "name": name,
        "value": value,
        **options,
        "description": description,
    }


def sandwich_spring_axisymmetric():
    """The sandwich spring of #184 as an axisymmetric model (#175): the section of
    the hyperelastic discs and the steel sheets in the xy-plane, made by a script with
    the same parameters. The first sheet (x == min) is pressed by 4 mm along the axis
    against the fixed last sheet (x == max); the axis is a symmetry plane y = 0."""
    commands = [
        {
            "command": "model.settings",
            "name": "settings",
            "analysis": "axisymmetric",
            "units": {"length": "mm", "force": "N"},
        },
        parameter(
            "radius",
            50,
            "Radius of the discs",
            quantity="length",
            min=20,
            max=400,
            step=5,
        ),
        parameter("layers", 1, "Number of soft layers", integer=True, min=1, max=6),
        parameter(
            "height",
            20,
            "Height of a soft layer",
            quantity="length",
            min=2,
            max=50,
            step=1,
        ),
        parameter(
            "sheet",
            2,
            "Thickness of a steel sheet",
            quantity="length",
            min=1,
            max=5,
            step=0.5,
        ),
        parameter(
            "cells",
            20,
            "Number of cells along the radius",
            integer=True,
            min=4,
            max=30,
        ),
        parameter(
            "cells_height",
            8,
            "Number of cells through a soft layer",
            integer=True,
            min=1,
            max=12,
        ),
        {
            "command": "mesh.script",
            "name": "soft_mesh",
            "file": "sandwich_spring_2d.py",
            "item": "soft",
        },
        {
            "command": "mesh.script",
            "name": "metal_mesh",
            "file": "sandwich_spring_2d.py",
            "item": "metal",
        },
        {"command": "cellset.from_file", "name": "soft_cells", "mesh": "soft_mesh"},
        {"command": "cellset.from_file", "name": "metal_cells", "mesh": "metal_mesh"},
        {
            "command": "material.add",
            "name": "hyperelastic",
            "model": "NeoHooke",
            "parameters": {"mu": 0.5},
        },
        {
            "command": "material.add",
            "name": "steel",
            "model": "LinearElasticLargeStrain",
            "parameters": {"E": 210000, "nu": 0.3},
        },
        {
            "command": "section.add",
            "name": "soft_layers",
            "cellset": "soft_cells",
            "material": "hyperelastic",
            "formulation": "u-p-J",
            "bulk": 1000,
        },
        {
            "command": "section.add",
            "name": "steel_sheets",
            "cellset": "metal_cells",
            "material": "steel",
            "formulation": "u",
        },
        {
            "command": "pointset.add",
            "name": "first",
            "select": {"bound": "min", "axis": "x"},
        },
        {
            "command": "pointset.add",
            "name": "last",
            "select": {"bound": "max", "axis": "x"},
        },
        {"command": "symmetry.add", "name": "axis", "axes": ["y"]},
        {
            "command": "boundary.add",
            "name": "fixed",
            "pointset": "last",
            "constrained": ["x", "y"],
        },
        {
            "command": "boundary.add",
            "name": "press",
            "pointset": "first",
            "constrained": ["x"],
        },
        {
            "command": "boundary.add",
            "name": "guide",
            "pointset": "first",
            "constrained": ["y"],
        },
        {
            "command": "step.add",
            "name": "pressing",
            "ramp": {"num": 8, "items": [{"target": "press", "end": 4}]},
        },
        {"command": "job.add", "name": "job", "steps": ["pressing"], "curve": "press"},
    ]
    write(
        "sandwich-spring-axisymmetric",
        commands,
        {"sandwich_spring_2d.py": SANDWICH_SPRING_2D},
    )


# the script of the mesh of the plate with a hole (#175)
PLATE_WITH_HOLE = '''"""A quarter of a plate with a hole, in the xy-plane.

FElupe Studio runs this script with the parameters of the model as variables: the
radius of the hole, the half width of the square plate and the fineness. The
quarter is made of two patches between the arc of the hole and the edges x = width
and y = width, which meet at 45 degrees.
"""

import felupe as fem
import numpy as np

# the parameters of the model, or these values if the script runs alone
radius = globals().get("radius", 10)
width = globals().get("width", 40)
cells = globals().get("cells", 8)


def patch(start, end, edge):
    """The cells between the arc of the hole and an edge of the plate."""
    phi = np.linspace(start, end, cells + 1)
    arc = fem.mesh.Line(n=cells + 1)
    arc.update(points=radius * np.column_stack([np.cos(phi), np.sin(phi)]))
    outer = fem.mesh.Line(n=cells + 1)
    outer.update(points=edge(phi))
    return fem.mesh.fill_between(arc, outer, n=cells + 1)


right = patch(
    0,
    np.pi / 4,
    lambda phi: np.column_stack([np.full_like(phi, width), width * np.tan(phi)]),
)
top = patch(
    np.pi / 4,
    np.pi / 2,
    lambda phi: np.column_stack(
        [width * np.cos(phi) / np.sin(phi), np.full_like(phi, width)]
    ),
)
mesh = fem.MeshContainer([right, top], merge=True, decimals=8).stack()
'''


def plate_with_hole():
    """The model settings, the parameters, the mesh and the cell set of a quarter of a
    plate with a hole in plane strain (#175), made by a script with parameters: the
    radius of the hole, the half width of the plate and the fineness."""
    return [
        {
            "command": "model.settings",
            "name": "settings",
            "analysis": "plane-strain",
            "units": {"length": "mm", "force": "N"},
        },
        parameter(
            "radius",
            10,
            "Radius of the hole",
            quantity="length",
            min=2,
            max=30,
            step=1,
        ),
        parameter(
            "width",
            40,
            "Half width of the plate",
            quantity="length",
            min=35,
            max=100,
            step=5,
        ),
        parameter(
            "cells", 8, "Number of cells along an edge", integer=True, min=3, max=20
        ),
        {
            "command": "mesh.script",
            "name": "plate_mesh",
            "file": "plate_with_hole.py",
        },
        {"command": "cellset.from_file", "name": "plate_cells", "mesh": "plate_mesh"},
    ]


def plastic_plate():
    """A quarter of a plate with a hole in steel (#269) in plane strain, made by a
    script (#175): symmetry planes x = 0 and y = 0, elastic-plastic with isotropic
    hardening (strain-based, small strain), the end pulled by 0.1 mm beyond the yield
    stress and back to the start. The stress at the hole yields first; the unloading
    is elastic, crosses zero force at the remaining elongation and yields again in
    compression. The force is per unit thickness. The job cuts back a substep that
    does not converge: the Newton iterations of the spreading yield zone are sensitive
    to the round-off, and in Pyodide the tenth substep of the loading did not
    converge."""
    commands = plate_with_hole() + [
        {
            "command": "material.add",
            "name": "steel",
            "model": "LinearElasticPlasticIsotropicHardening",
            "parameters": {"E": 210000, "nu": 0.3, "sigma_y": 250, "K": 1000},
        },
        {
            "command": "section.add",
            "name": "plate",
            "cellset": "plate_cells",
            "material": "steel",
            "formulation": "u",
        },
        {"command": "symmetry.add", "name": "quarter", "axes": ["x", "y"]},
        {
            "command": "pointset.add",
            "name": "end",
            "select": {"bound": "max", "axis": "x"},
        },
        {
            "command": "boundary.add",
            "name": "pull",
            "pointset": "end",
            "constrained": ["x"],
        },
        {
            "command": "step.add",
            "name": "loading",
            "ramp": {"num": 10, "items": [{"target": "pull", "end": 0.1}]},
        },
        {
            "command": "step.add",
            "name": "unloading",
            "ramp": {
                "num": 10,
                "items": [{"target": "pull", "start": 0.1, "end": 0}],
            },
        },
        {
            "command": "job.add",
            "name": "job",
            "steps": ["loading", "unloading"],
            "curve": "pull",
            "cutback": {},
        },
    ]
    write("plastic-plate", commands, {"plate_with_hole.py": PLATE_WITH_HOLE})


def bushing():
    """The commands of a bushing with steel sleeves like the example ex05 of FElupe
    (#185), its meshes made by the script ``bushing.py`` with parameters (#182), a
    sample up to #556 (``bushing_tools`` makes its meshes with mesh tools). The
    outside of the outer sleeve (r = 65) is fixed; the inside of the inner sleeve
    (r = 25), point sets on cylinders (#181), is connected to a control point at the
    axis with a rotation point: moved by 8 mm in z, twisted by 30° about x and tilted
    by -5° about y. The multiplier of the constraint is large compared with the
    steel: the moment of the torsion is within 0.1 % of ex05, which prescribes the
    rotated positions."""

    def parameter(name, value, description, **options):
        return {
            "command": "parameter.add",
            "name": name,
            "value": value,
            **options,
            "description": description,
        }

    length = {"quantity": "length"}
    commands = [
        {
            "command": "model.settings",
            "name": "settings",
            "units": {"length": "mm", "force": "N"},
        },
        parameter(
            "inner_length",
            100,
            "Length of the inner sleeve",
            **length,
            min=60,
            max=140,
            step=10,
        ),
        parameter(
            "outer_length",
            60,
            "Length of the outer sleeve",
            **length,
            min=30,
            max=100,
            step=10,
        ),
        parameter(
            "sleeve", 5, "Thickness of the sleeves", **length, min=2, max=10, step=1
        ),
        parameter(
            "runout",
            0.2,
            "Runout of the free faces of the soft body",
            min=0,
            max=0.4,
            step=0.05,
        ),
        parameter(
            "cells_axial", 5, "Cells along the axis", integer=True, min=2, max=20
        ),
        parameter(
            "cells_radial",
            7,
            "Cells through the soft body",
            integer=True,
            min=2,
            max=20,
        ),
        parameter(
            "cells_around", 18, "Cells around the axis", integer=True, min=8, max=72
        ),
        {
            "command": "mesh.script",
            "name": "soft_mesh",
            "file": "bushing.py",
            "item": "soft",
        },
        {
            "command": "mesh.script",
            "name": "metal_mesh",
            "file": "bushing.py",
            "item": "metal",
        },
        {"command": "cellset.from_file", "name": "soft_cells", "mesh": "soft_mesh"},
        {"command": "cellset.from_file", "name": "metal_cells", "mesh": "metal_mesh"},
        {
            "command": "material.add",
            "name": "hyperelastic",
            "model": "NeoHooke",
            "parameters": {"mu": 1},
        },
        {
            "command": "material.add",
            "name": "steel",
            "model": "LinearElasticLargeStrain",
            "parameters": {"E": 210000, "nu": 0.3},
        },
        {
            "command": "section.add",
            "name": "soft_body",
            "cellset": "soft_cells",
            "material": "hyperelastic",
            "formulation": "u-p-J",
            "bulk": 5000,
        },
        {
            "command": "section.add",
            "name": "sleeves",
            "cellset": "metal_cells",
            "material": "steel",
            "formulation": "u",
        },
        {
            "command": "pointset.add",
            "name": "inner",
            "select": {"radius": 25, "axis": "x"},
        },
        {
            "command": "pointset.add",
            "name": "outer",
            "select": {"radius": 65, "axis": "x"},
        },
        # the center of the inner sleeve at the axis, and its rotation point beside
        {"command": "point.add", "name": "center", "coordinates": [0, 0, 0]},
        {"command": "point.add", "name": "turn", "coordinates": [0, 0, 10]},
        {
            "command": "mpc.add",
            "name": "connect",
            "points": "inner",
            "center": "center",
            "constrained": ["x", "y", "z"],
            "multiplier": 100000,
            "rotation": "turn",
        },
        {
            "command": "boundary.add",
            "name": "fixed",
            "pointset": "outer",
            "constrained": ["x", "y", "z"],
        },
        {
            "command": "boundary.add",
            "name": "radial",
            "pointset": "center",
            "constrained": ["z"],
        },
        {
            "command": "boundary.add",
            "name": "hold",
            "pointset": "center",
            "constrained": ["x", "y"],
        },
        {
            "command": "boundary.add",
            "name": "torsion",
            "pointset": "turn",
            "constrained": ["x"],
        },
        {
            "command": "boundary.add",
            "name": "cardanic",
            "pointset": "turn",
            "constrained": ["y"],
        },
        {
            "command": "boundary.add",
            "name": "lock",
            "pointset": "turn",
            "constrained": ["z"],
        },
        {
            "command": "step.add",
            "name": "loading",
            "ramp": {
                "num": 6,
                "items": [
                    {"target": "radial", "end": 8},
                    {"target": "torsion", "end": 0.5236},
                    {"target": "cardanic", "end": -0.0873},
                ],
            },
        },
        {"command": "job.add", "name": "job", "steps": ["loading"], "curve": "torsion"},
    ]
    return commands


def made(name, tool, inputs=None, **parameters):
    """A mesh made by a tool of FElupe (ADR 0019)."""
    command = {"command": "mesh.generate", "name": name, "tool": tool}
    if inputs:
        command["inputs"] = inputs
    return {**command, "parameters": parameters}


def bushing_tools():
    """The bushing like the example ex05 of FElupe (#185), its meshes made by the mesh
    tools of FElupe in the app (#314, ADR 0019) instead of a script: the section of
    the soft body between two lines embedded in the xy-plane, with runouts, revolved
    about the x axis, and the sleeves as revolved rectangles, two meshes of one
    material.

    The soft body is a hyperelastic material with the Mullins effect (#346,
    Ogden-Roxburgh), in two jobs (#556). The job ``cycle`` is a radial load cycle of the
    inner sleeve: by 6 mm and back (the steps ``load`` and ``unload``), by 6 mm again
    (``load`` repeated, #331), which needs less force up to 6 mm, e.g. 45 % less at
    3 mm, on to 9 mm (``further``), on the curve of the first loading again, and back to
    the start (``release``). The rotation point is held there, so the sleeve is moved
    radially only. The job ``twist`` then moves the inner sleeve by 8 mm in z, twists it
    by 30° about x and tilts it by -5° about y, like ex05, in the softened soft body."""
    commands = bushing()
    first = next(i for i, c in enumerate(commands) if c["command"] == "mesh.script")
    around = {"n": "cells_around + 1", "phi": 360, "axis": "x"}
    axial = "cells_axial + 1"
    meshes = [
        # the section of the soft body: from the inner sleeve (r = 25 + sleeve) to
        # the outer one (r = 65 - sleeve), with runouts of its free faces
        made("bottom", "Line", a="-inner_length / 2", b="inner_length / 2", n=axial),
        made("bottom_plane", "embed", ["bottom"], value="25 + sleeve"),
        made("top", "Line", a="-outer_length / 2", b="outer_length / 2", n=axial),
        made("top_plane", "embed", ["top"], value="65 - sleeve"),
        made(
            "section",
            "fill_between",
            ["bottom_plane", "top_plane"],
            n="cells_radial + 1",
        ),
        made(
            "runouts",
            "add_runouts",
            ["section"],
            values=["runout"],
            axis="y",
            centerpoint=[0, 45],
            normalize=True,
        ),
        made("soft_mesh", "revolve", ["runouts"], **around),
        # the sleeves: rectangles of two cells through their thickness, revolved
        made(
            "inner_section",
            "Rectangle",
            a=["-inner_length / 2", 25],
            b=["inner_length / 2", "25 + sleeve"],
            n=[axial, 3],
        ),
        made("inner_sleeve", "revolve", ["inner_section"], **around),
        made(
            "outer_section",
            "Rectangle",
            a=["-outer_length / 2", "65 - sleeve"],
            b=["outer_length / 2", 65],
            n=[axial, 3],
        ),
        made("outer_sleeve", "revolve", ["outer_section"], **around),
    ]
    cells = [
        {"command": "cellset.from_file", "name": "soft_cells", "mesh": "soft_mesh"},
        {"command": "cellset.from_file", "name": "inner_cells", "mesh": "inner_sleeve"},
        {"command": "cellset.from_file", "name": "outer_cells", "mesh": "outer_sleeve"},
    ]
    rest = []
    for c in commands[first:]:
        if c["command"] in ("mesh.script", "cellset.from_file", "step.add", "job.add"):
            continue
        if c["name"] == "sleeves":
            continue
        if c["name"] == "hyperelastic":
            c = {**c, "mullins": {"r": 2, "m": 0.05, "beta": 0.1}}
        rest.append(c)
    sections = [
        {
            "command": "section.add",
            "name": name,
            "cellset": cellset,
            "material": "steel",
            "formulation": "u",
        }
        for name, cellset in (
            ("inner_steel", "inner_cells"),
            ("outer_steel", "outer_cells"),
        )
    ]
    body = next(i for i, c in enumerate(rest) if c["name"] == "soft_body")
    rest[body + 1 : body + 1] = sections

    def step(name, start, end, num):
        item = {"target": "radial", "start": start, "end": end}
        return {
            "command": "step.add",
            "name": name,
            "ramp": {"num": num, "items": [item]},
        }

    rest += [
        step("load", 0, 6, 6),
        step("unload", 6, 0, 6),
        step("further", 6, 9, 3),
        step("release", 9, 0, 6),
        {
            "command": "step.add",
            "name": "loading",
            "ramp": {
                "num": 6,
                "items": [
                    {"target": "radial", "end": 8},
                    {"target": "torsion", "end": 0.5236},
                    {"target": "cardanic", "end": -0.0873},
                ],
            },
        },
        {
            "command": "job.add",
            "name": "cycle",
            "steps": ["load", "unload", "load", "further", "release"],
            "curve": "radial",
        },
        {
            "command": "job.add",
            "name": "twist",
            # in the softened soft body: from the end of the load cycle (#572)
            "start": "cycle",
            "steps": ["loading"],
            "curve": "torsion",
        },
    ]
    write("bushing-tools", [*commands[:first], *meshes, *cells, *rest], {})


def cavity_points(mesh):
    """The points of the inner cavity of the hyperelastic spring (#698), as a list of
    coordinates rounded to 12 digits like the points picked in the app: the points
    on the surface of the cells at a distance of 35 mm from the axis up to z = 40 and
    from the center [0, 0, 40] of its spherical cap above."""
    points = mesh.points
    radius = np.hypot(points[:, 0], points[:, 1])
    distance = np.hypot(radius, points[:, 2] - np.minimum(points[:, 2], 40))
    cells = mesh.cells_dict["hexahedron"]
    faces = np.sort(cells[:, FACES["hexahedron"]].reshape(-1, 4), axis=1)
    unique, counts = np.unique(faces, axis=0, return_counts=True)
    surface = np.unique(unique[counts == 1])
    cavity = surface[np.abs(distance[surface] - 35) < 1e-3]
    return [[float(f"{v:.12g}") for v in points[i]] for i in cavity]


def hyperelastic_spring():
    """A hyperelastic spring with end stops like the example ex06 of FElupe (#222):
    a half of the spring (a symmetry plane y = 0) bonded to two steel plates, the top
    one fixed, the bottom one moved by 40 mm in z and then by 60 mm in x. The plates
    are end stops: rigid planes with friction, whose contacts take the points on the
    outer surface. The bulging spring touches the upper plate.

    The spring is nearly incompressible (#698): compressible Neo-Hooke with
    lmbda = 50 in the three-field variation, which takes the volumetric part of the
    material as it is (u-p-J would add another one). In the shear, its inner cavity
    touches itself: a contact of the section with itself (felupe-contact) on the
    points of the cavity, with friction. The job has the loose tolerance 0.1 with at
    most 6 iterations per substep.

    The reference point of the lower plane is on the plane z = 0 of the point set
    *bottom*, so the boundaries of the bottom face move the plane too, and the curve
    is the force of the whole lower plate (bonded face and end stop), like the
    boundary ``move-z`` of ex06. The upper plane is 0.1 mm above the top face (its
    reference point would be the node at the center of the top face) and fixed.

    The mesh ``spring.vtu`` is the mesh of ex06 with flipped cells (their volumes
    were negative), ``mesh.flip()`` of FElupe."""
    folder = folder_of("hyperelastic-spring")
    mesh = meshio.read(folder / "spring.vtu")
    commands = [
        {
            "command": "model.settings",
            "name": "settings",
            "units": {"length": "mm", "force": "N"},
        },
        {"command": "mesh.import", "name": "spring", "file": "spring.vtu"},
        {"command": "cellset.from_file", "name": "all_cells", "mesh": "spring"},
        {
            "command": "material.add",
            "name": "hyperelastic",
            "model": "NeoHookeCompressible",
            "parameters": {"mu": 1, "lmbda": 50},
        },
        {
            "command": "section.add",
            "name": "soft_spring",
            "cellset": "all_cells",
            "material": "hyperelastic",
            "formulation": "u-p-J-three-field",
        },
        {"command": "symmetry.add", "name": "symmetry", "axes": ["y"]},
        {
            "command": "pointset.add",
            "name": "top",
            "select": {"axis": "z", "value": 120},
        },
        {
            "command": "pointset.add",
            "name": "bottom",
            "select": {"axis": "z", "value": 0},
        },
        {"command": "pointset.add", "name": "outer", "select": {"surface": True}},
        {
            "command": "pointset.add",
            "name": "surface",
            "select": {"points": cavity_points(mesh)},
        },
        {
            "command": "rigid.add",
            "name": "upper_plate",
            "coordinates": [0, 0, 120.1],
            "shape": {"normal": [0, 0, -1]},
        },
        {
            "command": "rigid.add",
            "name": "lower_plate",
            "coordinates": [0, 0, 0],
            "shape": {"normal": [0, 0, 1]},
        },
        {
            "command": "boundary.add",
            "name": "fixed",
            "pointset": "top",
            "constrained": ["x", "y", "z"],
        },
        {
            "command": "boundary.add",
            "name": "stop",
            "pointset": "upper_plate",
            "constrained": ["x", "y", "z"],
        },
        {
            "command": "boundary.add",
            "name": "axial",
            "pointset": "bottom",
            "constrained": ["z"],
        },
        {
            "command": "boundary.add",
            "name": "lateral",
            "pointset": "bottom",
            "constrained": ["x"],
        },
        {
            "command": "boundary.add",
            "name": "guide",
            "pointset": "bottom",
            "constrained": ["y"],
        },
        {
            "command": "contact.add",
            "name": "upper_stop",
            "points": "outer",
            "surface": "upper_plate",
            "friction": 0.5,
        },
        {
            "command": "contact.add",
            "name": "lower_stop",
            "points": "outer",
            "surface": "lower_plate",
            "friction": 0.5,
        },
        {
            "command": "bodycontact.add",
            "name": "self_contact",
            "section": "soft_spring",
            "points": "surface",
            "points_primary": "surface",
            "self_contact": True,
            "friction": 0.5,
        },
        {
            "command": "step.add",
            "name": "compression",
            "ramp": {"num": 4, "items": [{"target": "axial", "end": 40}]},
        },
        {
            "command": "step.add",
            "name": "shear",
            "ramp": {"num": 6, "items": [{"target": "lateral", "end": 60}]},
        },
        {
            "command": "job.add",
            "name": "job",
            "steps": ["compression", "shear"],
            "curve": "axial",
            "tol": 0.1,
            "maxiter": 6,
        },
    ]
    write("hyperelastic-spring", commands, {"spring.vtu": mesh})


def mount_on_plate():
    """A hyperelastic mount pressed onto a plate that bends (#464): a contact between
    bodies (felupe-contact, #462) with friction (#463), the meshes made by the mesh
    tools. A quarter of a steel plate of 80 x 80 x 1 mm, clamped at its edges, and of
    a mount of a diameter of 20 mm and a height of 12 mm, 0.2 mm above the plate
    (meshes that touch would share their points). The top of the mount is held in
    x and y and pressed down by 3 mm after the gap is closed, in 6 substeps; the
    curve is the force of the quarter. The bulging mount slides outwards on the plate
    (Coulomb friction of 0.3), by up to 0.44 mm at its rim, and only its middle
    sticks; the plate bends by about 0.23 mm."""
    thickness, gap, height = 1, 0.2, 12
    bottom = thickness + gap
    commands = [
        {
            "command": "model.settings",
            "name": "settings",
            "units": {"length": "mm", "force": "N"},
        },
        made("plate_mesh", "Cube", a=[0, 0, 0], b=[40, 40, thickness], n=[17, 17, 3]),
        made("profile", "Circle", radius=10, centerpoint=[0, 0], n=5, sections=[0]),
        made("cylinder", "expand", ["profile"], n=7, z=height),
        made("mount_mesh", "translate", ["cylinder"], move=bottom, axis="z"),
        {"command": "cellset.from_file", "name": "plate_cells", "mesh": "plate_mesh"},
        {
            "command": "cellset.from_file",
            "name": "mount_cells",
            "mesh": "mount_mesh",
        },
        {
            "command": "material.add",
            "name": "steel",
            "model": "LinearElasticLargeStrain",
            "parameters": {"E": 210000, "nu": 0.3},
        },
        {
            "command": "material.add",
            "name": "hyperelastic",
            "model": "NeoHooke",
            "parameters": {"mu": 1},
        },
        {
            "command": "section.add",
            "name": "plate",
            "cellset": "plate_cells",
            "material": "steel",
            "formulation": "u",
        },
        {
            "command": "section.add",
            "name": "mount",
            "cellset": "mount_cells",
            "material": "hyperelastic",
            "formulation": "u-p-J",
            "bulk": 5000,
        },
        {"command": "symmetry.add", "name": "symmetry", "axes": ["x", "y"]},
        {
            "command": "pointset.add",
            "name": "edge_x",
            "select": {"axis": "x", "value": 40},
        },
        {
            "command": "pointset.add",
            "name": "edge_y",
            "select": {"axis": "y", "value": 40},
        },
        {
            "command": "pointset.add",
            "name": "plate_top",
            "select": {"axis": "z", "value": thickness},
        },
        {
            "command": "pointset.add",
            "name": "mount_bottom",
            "select": {"axis": "z", "value": bottom},
        },
        {
            "command": "pointset.add",
            "name": "top",
            "select": {"axis": "z", "value": bottom + height},
        },
        {
            "command": "boundary.add",
            "name": "clamped_x",
            "pointset": "edge_x",
            "constrained": ["x", "y", "z"],
        },
        {
            "command": "boundary.add",
            "name": "clamped_y",
            "pointset": "edge_y",
            "constrained": ["x", "y", "z"],
        },
        {
            "command": "boundary.add",
            "name": "held",
            "pointset": "top",
            "constrained": ["x", "y"],
        },
        {
            "command": "boundary.add",
            "name": "press",
            "pointset": "top",
            "constrained": ["z"],
        },
        {
            "command": "bodycontact.add",
            "name": "contact",
            "section": "mount",
            "primary": "plate",
            "points": "mount_bottom",
            "points_primary": "plate_top",
            "friction": 0.3,
        },
        {
            "command": "step.add",
            "name": "pressing",
            "ramp": {"num": 6, "items": [{"target": "press", "end": -3 - gap}]},
        },
        {
            "command": "job.add",
            "name": "job",
            "steps": ["pressing"],
            "curve": "press",
            "cutback": {},
        },
    ]
    write("mount-on-plate", commands, {})


def two_materials():
    """A bar of a Gmsh file (#560): a stiff half of hexahedrons (x < 15) and a soft,
    nearly incompressible half of tetrahedrons (x > 15), one mesh per type of
    cells, pulled at its clamped end."""
    mesh = fem.Cube(b=(30, 10, 10), n=(13, 5, 5))
    centers = mesh.points[mesh.cells].mean(axis=1)
    left = mesh.cells[centers[:, 0] < 15]
    right = fem.Mesh(
        mesh.points, mesh.cells[centers[:, 0] > 15], "hexahedron"
    ).triangulate()
    blocks = [("hexahedron", left), ("tetra", right.cells)]
    cells = meshio.Mesh(
        mesh.points,
        blocks,
        cell_data={
            "gmsh:physical": [
                np.full(len(c), i + 1) for i, (_, c) in enumerate(blocks)
            ],
            "gmsh:geometrical": [
                np.full(len(c), i + 1) for i, (_, c) in enumerate(blocks)
            ],
        },
    )
    commands = [
        {
            "command": "mesh.import",
            "name": "bar_hexahedron",
            "file": "bar.msh",
            "cell_type": "hexahedron",
        },
        {
            "command": "mesh.import",
            "name": "bar_tetra",
            "file": "bar.msh",
            "cell_type": "tetra",
        },
        {"command": "cellset.from_file", "name": "stiff", "mesh": "bar_hexahedron"},
        {"command": "cellset.from_file", "name": "soft", "mesh": "bar_tetra"},
        {
            "command": "material.add",
            "name": "elastic",
            "model": "LinearElasticLargeStrain",
            "parameters": {"E": 100, "nu": 0.3},
        },
        {
            "command": "material.add",
            "name": "hyperelastic",
            "model": "NeoHooke",
            "parameters": {"mu": 1},
        },
        {
            "command": "section.add",
            "name": "stiff_half",
            "cellset": "stiff",
            "material": "elastic",
            "formulation": "u",
        },
        {
            "command": "section.add",
            "name": "soft_half",
            "cellset": "soft",
            "material": "hyperelastic",
            "formulation": "u-p-J",
            "bulk": 5000,
        },
        {
            "command": "pointset.add",
            "name": "left",
            "select": {"axis": "x", "value": 0},
        },
        {
            "command": "pointset.add",
            "name": "right",
            "select": {"axis": "x", "value": 30},
        },
        {
            "command": "boundary.add",
            "name": "fixed",
            "pointset": "left",
            "constrained": ["x", "y", "z"],
        },
        {
            "command": "boundary.add",
            "name": "clamp",
            "pointset": "right",
            "constrained": ["y", "z"],
        },
        {
            "command": "boundary.add",
            "name": "pull",
            "pointset": "right",
            "constrained": ["x"],
        },
        {
            "command": "step.add",
            "name": "tension",
            "ramp": {"num": 10, "items": [{"target": "pull", "end": 15}]},
        },
        {"command": "job.add", "name": "job", "steps": ["tension"], "curve": "pull"},
    ]
    write("two-materials", commands, {"bar.msh": cells})


# the invented rubber of the measurements of the material test: an incompressible
# Yeoh model, with the initial shear modulus 2 C10 = 0.5 MPa of the Neo-Hooke model of
# the sample; no data of a real test or of a publication
RUBBER = {"C10": 0.25, "C20": -0.01, "C30": 0.0015}


def nominal_stress(stretch, C10, C20, C30):
    """The normal force per undeformed area of the incompressible Yeoh model in
    uniaxial tension or compression."""
    I1 = stretch**2 + 2 / stretch
    dW = C10 + 2 * C20 * (I1 - 3) + 3 * C30 * (I1 - 3) ** 2
    return 2 * (stretch - 1 / stretch**2) * dW


def material_test_measurements(seed=646):
    """Two invented measurements of the rubber :data:`RUBBER` (#679), with a little
    noise of a fixed seed, as CSV files of a test machine (ADR 0029):

    * ``tension.csv``: a dumbbell of the gauge length 20 mm and the cross section
      4 mm x 2 mm, pulled at 500 mm/min to 200 % strain and recorded at 50 Hz; the
      time, the displacement of the gauge length and the force in N, with header
      rows, a semicolon and a decimal comma (an export of Excel in German);
    * ``compression.csv``: a lubricated button compressed at 10 mm/min of its
      height of 12.5 mm to 25 % strain and recorded at 20 Hz; the strain in % and the
      nominal stress in MPa, negative in compression, with a comma and a decimal
      point.
    """
    rng = np.random.default_rng(seed)
    gauge, area = 20, 4 * 2
    # 40 mm in 4.8 s
    time = np.linspace(0, 4.8, 241)
    displacement = 500 / 60 * time
    force = area * nominal_stress(1 + displacement / gauge, **RUBBER)
    force += rng.normal(0, 0.02 + 0.005 * np.abs(force))
    rows = ["Specimen;dumbbell, invented example data", "Gauge length;20 mm"]
    rows += ["Cross section;4 mm x 2 mm", "Time;Displacement;Force", "s;mm;N"]
    rows += [
        f"{t:.2f};{u:.3f};{f:.2f}"
        for t, u, f in zip(time, displacement, force, strict=True)
    ]
    tension = "\n".join(rows).replace(".", ",")
    # 3.125 mm of the height of 12.5 mm in 18.75 s
    time = np.linspace(0, 18.75, 376)
    strain = 0.0 - 10 / 60 * time / 12.5
    stress = nominal_stress(1 + strain, **RUBBER)
    stress += rng.normal(0, 0.003 + 0.005 * np.abs(stress))
    rows = ["Strain (%),Nominal stress (MPa)"]
    rows += [f"{100 * e:.3f},{s:.4f}" for e, s in zip(strain, stress, strict=True)]
    compression = "\n".join(rows)
    return {"tension.csv": tension + "\n", "compression.csv": compression + "\n"}


def material_test():
    """An eighth of a cube in uniaxial tension (load case with symmetry planes), made
    by the mesh tool Cube with the number of cells per axis as a parameter: one cell
    by default, enough for the homogeneous test. Two invented measurements in
    uniaxial tension and compression (:func:`material_test_measurements`) to compare
    with the material and to fit it (#679)."""
    commands = [
        parameter("cells", 1, "Number of cells per axis", integer=True, min=1, max=10),
        made(
            "cube",
            "Cube",
            a=[0, 0, 0],
            b=[1, 1, 1],
            n=["cells + 1", "cells + 1", "cells + 1"],
        ),
        {"command": "cellset.from_file", "name": "all_cells", "mesh": "cube"},
        {
            "command": "material.add",
            "name": "hyperelastic",
            "model": "NeoHooke",
            "parameters": {"mu": 0.5},
        },
        # a dumbbell: the displacement of the gauge length and the force
        {
            "command": "measurement.import",
            "name": "tension_test",
            "file": "tension.csv",
            "load_case": "ux",
            "x_column": 2,
            "x_quantity": "displacement",
            "gauge_length": 20,
            "y_column": 3,
            "y_quantity": "force",
            "area": 8,
        },
        # a button: the strain in % and the nominal stress
        {
            "command": "measurement.import",
            "name": "compression_test",
            "file": "compression.csv",
            "load_case": "ux",
            "x_column": 1,
            "x_quantity": "strain_percent",
            "y_column": 2,
            "y_quantity": "stress",
        },
        {
            "command": "section.add",
            "name": "specimen",
            "cellset": "all_cells",
            "material": "hyperelastic",
            "formulation": "u-p-J",
            "bulk": 5000,
        },
        {"command": "loadcase.add", "name": "tension", "type": "uniaxial", "axis": "x"},
        {
            "command": "step.add",
            "name": "stretch",
            "ramp": {"num": 10, "items": [{"target": "tension", "end": 1}]},
        },
        # a tight tolerance for the comparison with the analytical curve
        {
            "command": "job.add",
            "name": "job",
            "steps": ["stretch"],
            "curve": "tension",
            "tol": 1e-6,
        },
    ]
    write("material-test", commands, material_test_measurements())


# the meshes of the example ex07 of FElupe (its VTK files, #241)
EX07 = Path(__file__).parent / "ex07"


def engine_mount():
    """The engine mount of the example ex07 of FElupe (#241), in plane strain: a soft
    body between an inner and an outer metal part. The meshes of the metal and the
    soft body are those of ex07; the cells of the metal are tagged as the inner (1) and
    the outer part (2) by the radius of their centers.
    Instead of the air of ex07 in its cavities (a third medium), the soft body touches
    itself across them: a contact between bodies of the soft body with friction
    (μ = 0.3, #556). Its pieces are bodies of their own, joined by the metal parts
    only, so it needs no self-contact of a body with itself. The soft body is a
    compressible Neo-Hooke material (μ = 1 MPa, λ = 20 MPa) with the displacements
    only (#556), so the job takes as many substeps as ex07.

    The metal parts are rigid: all of their points (the point sets of their sections)
    are moved by boundaries, like in ex07, so their stiffness does not matter. The job
    `vertical` moves the inner part by 3 mm in y, the job `horizontal` then by 8 mm in
    x, there and back, like ex07; the arms of the soft body touch the soft body beside
    them at ±8 mm. The forces are per unit thickness (ex07 plots them for a thickness
    of 100 mm)."""
    meshes = {}
    # the soft body is the mesh "rubber" of ex07
    for name, source in (("metal", "metal"), ("soft", "rubber")):
        mesh = meshio.read(EX07 / f"mesh-{source}.vtk")
        points = np.zeros((len(mesh.points), 3))
        points[:, :2] = mesh.points[:, :2]
        cells = mesh.get_cells_type("quad")
        cell_data = {}
        if name == "metal":
            radius = np.linalg.norm(points[cells].mean(axis=1), axis=1)
            cell_data = {"part": [np.where(radius <= 45, 1, 2)]}
        meshes[f"{name}.vtu"] = meshio.Mesh(
            points, [("quad", cells)], cell_data=cell_data
        )

    def section(name, cellset, material, formulation, **kwargs):
        return {
            "command": "section.add",
            "name": name,
            "cellset": cellset,
            "material": material,
            "formulation": formulation,
            **kwargs,
        }

    def boundary(name, pointset, constrained):
        return {
            "command": "boundary.add",
            "name": name,
            "pointset": pointset,
            "constrained": constrained,
        }

    def step(name, target, start, end, num):
        item = {"target": target, "start": start, "end": end}
        return {
            "command": "step.add",
            "name": name,
            "ramp": {"num": num, "items": [item]},
        }

    commands = [
        {
            "command": "model.settings",
            "name": "settings",
            "analysis": "plane-strain",
            "units": {"length": "mm", "force": "N"},
        },
        {
            "command": "mesh.import",
            "name": "metal",
            "file": "metal.vtu",
            "tag": "part",
        },
        {"command": "mesh.import", "name": "soft", "file": "soft.vtu"},
        {
            "command": "cellset.from_tag",
            "name": "inner_cells",
            "mesh": "metal",
            "value": 1,
        },
        {
            "command": "cellset.from_tag",
            "name": "outer_cells",
            "mesh": "metal",
            "value": 2,
        },
        {"command": "cellset.from_file", "name": "soft_cells", "mesh": "soft"},
        {
            "command": "material.add",
            "name": "hyperelastic",
            "model": "NeoHookeCompressible",
            "parameters": {"mu": 1, "lmbda": 20},
        },
        {
            "command": "material.add",
            "name": "steel",
            "model": "LinearElasticLargeStrain",
            "parameters": {"E": 210000, "nu": 0.3},
        },
        section("soft_body", "soft_cells", "hyperelastic", "u"),
        section("inner_metal", "inner_cells", "steel", "u"),
        section("outer_metal", "outer_cells", "steel", "u"),
        {
            "command": "pointset.add",
            "name": "inner",
            "select": {"section": "inner_metal"},
        },
        {
            "command": "pointset.add",
            "name": "outer",
            "select": {"section": "outer_metal"},
        },
        boundary("fixed", "outer", ["x", "y"]),
        boundary("move_x", "inner", ["x"]),
        boundary("move_y", "inner", ["y"]),
        # the soft body on itself across the cavities, with friction
        {
            "command": "bodycontact.add",
            "name": "soft_contact",
            "section": "soft_body",
            "friction": 0.3,
        },
        step("up", "move_y", 0, 3, 3),
        step("there", "move_x", 0, 8, 8),
        step("back", "move_x", 8, -8, 16),
        step("home", "move_x", -8, 0, 8),
        {"command": "job.add", "name": "vertical", "steps": ["up"], "curve": "move_y"},
        {
            "command": "job.add",
            "name": "horizontal",
            # from the vertical shift (#572)
            "start": "vertical",
            "steps": ["there", "back", "home"],
            "curve": "move_x",
        },
    ]
    write("engine-mount", commands, meshes)


def third_medium_contact():
    """The third medium contact of Fig. 13 of M. Vorwerk, J. Schröder and P. Wriggers,
    "A mixed finite element formulation for stabilized third medium contact", CMAME
    463 (2027), 119416, with the parameters of the paper in mm, N and MPa: a frame of
    2 x 0.5 mm with beams of 0.1 mm, 0.3 mm thick, around a third medium, linear
    hexahedrons of an edge length of 0.1 mm made by the mesh tools. The height is z
    and the thickness y (the paper rotates its meshes about x).

    The frame is a Neo-Hooke material (μ = 10 MPa, K = 20 MPa); the third medium is the
    same material with the logarithmic volumetric part K/2 ln(J)² (#708), scaled by
    γ = 1e-5, with the mixed field θ of the displacement gradient (``u-theta``,
    fem.ThirdMediumContactMixed) and the parameters α_r = 1e-4 and p_r = 1e-2. The lower
    left edge is fixed, the lower right edge slides in x and the middle of the upper
    beam is pressed down by 1 mm and released again, 25 substeps each: the upper beam
    touches the lower beam through the third medium, and the force rises steeply.
    """
    length, height, thickness, frame, edge = 2, 0.5, 0.3, 0.1, 0.1

    def cells(size):
        return 1 + round(size / edge)

    def edge_points(x, z):
        layers = round(thickness / edge) + 1
        return [[x, round(i * edge, 10), z] for i in range(layers)]

    def cube(name, a, b):
        n = [cells(upper - lower) for lower, upper in zip(a, b, strict=True)]
        return made(name, "Cube", a=a, b=b, n=n)

    def pointset(name, points):
        return {"command": "pointset.add", "name": name, "select": {"points": points}}

    def boundary(name, pointset, constrained):
        return {
            "command": "boundary.add",
            "name": name,
            "pointset": pointset,
            "constrained": constrained,
        }

    def step(name, start, end):
        item = {"target": "move", "start": start, "end": end}
        return {
            "command": "step.add",
            "name": name,
            "ramp": {"num": 25, "items": [item]},
        }

    beam = height - frame
    commands = [
        {
            "command": "model.settings",
            "name": "settings",
            "units": {"length": "mm", "force": "N"},
        },
        parameter("gamma", 1e-5, "Scaling of the strain energy of the third medium"),
        parameter("alpha_r", 1e-4, "Regularization of the gradient of θ"),
        parameter("p_r", 1e-2, "Penalty of the constraint θ = F - 1"),
        cube("medium_mesh", [frame, 0, frame], [length - frame, thickness, beam]),
        cube("lower", [0, 0, 0], [length, thickness, frame]),
        made("upper", "translate", ["lower"], move=beam, axis="z"),
        cube("left", [0, 0, frame], [frame, thickness, beam]),
        made("right", "translate", ["left"], move=length - frame, axis="x"),
        made("frame_mesh", "stack", ["lower", "upper", "left", "right"], decimals=8),
        {"command": "mesh.merge", "name": "merge", "decimals": 8},
        {
            "command": "cellset.from_file",
            "name": "medium_cells",
            "mesh": "medium_mesh",
        },
        {"command": "cellset.from_file", "name": "frame_cells", "mesh": "frame_mesh"},
        {
            "command": "material.add",
            "name": "hyperelastic",
            "model": "NeoHooke",
            "parameters": {"mu": 10, "bulk": 20},
        },
        # the third medium with the logarithmic volumetric part of the paper (#708)
        {
            "command": "material.add",
            "name": "medium_material",
            "model": "NeoHooke",
            "parameters": {"mu": 10, "bulk": 20},
            "volumetric": "log",
        },
        {
            "command": "section.add",
            "name": "frame",
            "cellset": "frame_cells",
            "material": "hyperelastic",
            "formulation": "u",
        },
        {
            "command": "section.add",
            "name": "medium",
            "cellset": "medium_cells",
            "material": "medium_material",
            "formulation": "u-theta",
            "gamma": "gamma",
            "alpha_r": "alpha_r",
            "p_r": "p_r",
        },
        pointset("left_edge", edge_points(0, 0)),
        pointset("right_edge", edge_points(length, 0)),
        pointset("top_middle", edge_points(length / 2, height)),
        boundary("fixed", "left_edge", ["x", "y", "z"]),
        boundary("sliding", "right_edge", ["y", "z"]),
        boundary("move", "top_middle", ["z"]),
        step("press", 0, -1),
        step("release", -1, 0),
        {
            "command": "job.add",
            "name": "job",
            "steps": ["press", "release"],
            "curve": "move",
        },
    ]
    write("third-medium-contact", commands, {})


def main():
    shear_mount()
    two_materials()
    material_test()
    glued_plate()
    sandwich_spring()
    sandwich_spring_axisymmetric()
    plastic_plate()
    bushing_tools()
    hyperelastic_spring()
    mount_on_plate()
    engine_mount()
    third_medium_contact()


if __name__ == "__main__":
    main()
