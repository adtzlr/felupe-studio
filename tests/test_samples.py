"""The sample models of the app (app/samples, made by app/scripts/make_samples.py)
are valid project files and solve with FElupe."""

import json
import sys
from pathlib import Path

import felupe as fem
import numpy as np
import pytest

import felupe_studio
from felupe_studio import samples
from felupe_studio.commands import errors, file_names
from felupe_studio.expressions import resolve
from felupe_studio.project import dumps, loads
from felupe_studio.runner import run

APP = Path(__file__).parents[1] / "app"
SAMPLES = samples.read(APP / "samples")
IDS = [s.id for s in SAMPLES]


def folder_of(sample_id):
    """The folder of a sample by its id, e.g. app/samples/04_glued-plate (#350)."""
    return APP / "samples" / samples.find(SAMPLES, sample_id).folder


sys.path.insert(0, str(APP / "scripts"))

from make_samples import RUBBER, nominal_stress, thumbnail  # noqa: E402


def test_every_sample_describes_itself():
    "Every folder is a sample in the order of its prefix, with its sample.json."
    folders = sorted(p.name for p in (APP / "samples").iterdir() if p.is_dir())
    assert [s.folder for s in SAMPLES] == folders
    assert IDS[0] == "two-materials" and IDS[-1] == "third-medium-contact"
    for sample in SAMPLES:
        assert sample.title and sample.description and sample.topics
        assert sample.thumbnail


@pytest.mark.parametrize("sample", SAMPLES, ids=IDS)
def test_sample_solves(sample, monkeypatch):
    folder = APP / "samples" / sample.folder
    text = (folder / "model.felupe.json").read_text(encoding="utf-8")
    document = loads(text)
    # a canonical project file, as the app saves it
    assert dumps(document) == text
    assert errors(document) == []
    # the files of imported meshes, of scripts that make meshes (#182) and of
    # measurements (#679)
    files = file_names(document["commands"])
    assert files == list(sample.files)
    assert all((folder / name).is_file() for name in files)

    monkeypatch.chdir(folder)
    results = run(document)
    # every job (the engine mount has two, #241): the substeps of its steps and a
    # force; the values of expressions (#242), e.g.
    # the increments of the sandwich spring
    resolved = resolve(document)[0]["commands"]
    steps = {c["name"]: c for c in resolved if c["command"] == "step.add"}
    for job in (c for c in document["commands"] if c["command"] == "job.add"):
        result = results[job["name"]]
        num = sum(steps[name]["ramp"]["num"] + 1 for name in job["steps"])
        assert result["substeps"] == num
        force = np.array(result["y"])
        assert np.all(np.isfinite(force)) and np.abs(force[-1]).max() > 0


def test_shear_mount_has_nearly_square_cells():
    """The layers of the mount in shear (#602) are made by the mesh tools: cells
    along the length and round(cells * width / length) across the width (#599),
    through the soft layer and through a sheet."""
    folder = folder_of("shear-mount")
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    values = {"width": 30, "cells": 8, "cells_height": 5, "cells_sheet": 2}
    for c in document["commands"]:
        if c["command"] == "parameter.add" and c["name"] in values:
            c["value"] = values[c["name"]]
    assert errors(document) == []
    meshes = {
        c["name"]: [int(n) for n in c["parameters"]["n"]]
        for c in resolve(document)[0]["commands"]
        if c["command"] == "mesh.generate"
    }
    # 30 / 40 * 8 = 6 cells across the width
    assert meshes == {
        "bottom_mesh": [9, 7, 3],
        "soft_mesh": [9, 7, 6],
        "top_mesh": [9, 7, 3],
    }


def test_material_test_is_analytical(monkeypatch):
    "Uniaxial tension of the incompressible Neo-Hooke model: P = mu (λ - 1 / λ²)."
    folder = folder_of("material-test")
    monkeypatch.chdir(folder)
    results = run(loads((folder / "model.felupe.json").read_text()))["job"]
    stretch = 1 + np.array(results["x"])[:, 0]
    force = np.array(results["y"])[:, 0]
    # an eighth of a unit cube: the force is the nominal stress of the end face
    np.testing.assert_allclose(force, 0.5 * (stretch - 1 / stretch**2), rtol=2e-3)


def test_material_test_has_measurements(monkeypatch):
    """The invented measurements of the material test (#679): a dumbbell in tension
    (force and displacement, semicolon and decimal comma) and a button in compression
    (strain in % and stress), read as the stretches and the nominal stresses of the
    Yeoh rubber of make_samples.py. A fit of the Yeoh model on both gives its
    parameters back, one of the Neo-Hooke model of the sample about its μ."""
    from felupe_studio.fit import fit
    from felupe_studio.measurements import inspect

    folder = folder_of("material-test")
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    named = {c["name"]: c for c in document["commands"]}
    measurements = [named["tension_test"], named["compression_test"]]
    # the files of the measurements are next to the project
    monkeypatch.chdir(folder)
    tension, compression = (inspect(c["file"], c) for c in measurements)
    assert (tension["delimiter"], tension["decimal"]) == ("semicolon", "comma")
    assert tension["columns"] == ["Time (s)", "Displacement (mm)", "Force (N)"]
    assert (compression["delimiter"], compression["decimal"]) == ("comma", "point")
    assert compression["columns"] == ["Strain (%)", "Nominal stress (MPa)"]
    for info, end in [(tension, 3.0), (compression, 0.75)]:
        assert info["used"] == info["rows"] and "error" not in info
        stretch, stress = np.array(info["stretch"]), np.array(info["stress"])
        assert stretch[0] == 1 and stretch[-1] == pytest.approx(end)
        expected = nominal_stress(stretch, **RUBBER)
        assert np.all(abs(stress - expected) < 0.02 + 0.03 * abs(expected))

    yeoh = {
        "command": "material.add",
        "name": "yeoh",
        "model": "Yeoh",
        "parameters": {"C10": 0.5, "C20": 0, "C30": 0},
    }
    result = fit(yeoh, measurements)
    assert result["success"] and result["points"]["ux"] > 300
    for key, value in RUBBER.items():
        assert result["values"][key] == pytest.approx(value, rel=0.05)
    result = fit(named["hyperelastic"], measurements)
    assert result["values"]["mu"] == pytest.approx(0.5, rel=0.05)


def test_tutorial_of_a_load_cycle_with_the_mullins_effect(monkeypatch):
    """The tutorial *A load cycle with the Mullins effect* of the user guide (#347):
    the material test with a derived parameter, the Mullins effect and the steps
    stretch, release, stretch and further. The numbers are those of the guide."""
    from felupe_studio import results

    folder = folder_of("material-test")
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    commands = document["commands"]
    named = {c["name"]: c for c in commands}
    commands[:0] = [
        {"command": "parameter.add", "name": "peak", "value": 0.5}
        | {"quantity": "length", "min": 0.1, "max": 1},
        {"command": "parameter.add", "name": "final", "value": "2 * peak"}
        | {"quantity": "length"},
    ]
    named["hyperelastic"]["mullins"] = {"r": 2, "m": 0.05, "beta": 0.1}
    named["stretch"]["ramp"]["items"][0]["end"] = "peak"
    jobs = [c for c in commands if c["command"] == "job.add"]
    for name, start, end in [("release", "peak", 0), ("further", "peak", "final")]:
        item = {"target": "tension", "start": start, "end": end}
        step = {"command": "step.add", "name": name}
        commands.insert(
            commands.index(jobs[0]), step | {"ramp": {"num": 10, "items": [item]}}
        )
    jobs[0]["steps"] = ["stretch", "release", "stretch", "further"]
    assert errors(document) == []

    monkeypatch.chdir(folder)
    result = run(document)["job"]
    u, force = np.array(result["x"])[:, 0], np.array(result["y"])[:, 0]
    # the substeps of stretch (0-10), release (11-21), stretch (22-32), further (33-43)
    np.testing.assert_allclose(u[[5, 10, 27, 32, 43]], [0.25, 0.5, 0.25, 0.5, 1])
    assert round(force[5], 2) == 0.30 and round(force[27], 2) == 0.16
    assert round(force[10], 2) == round(force[32], 2) == 0.53
    assert force[43] == pytest.approx(0.5 * (2 - 1 / 2**2), rel=1e-3)

    def energy(substep):
        _, surfaces = results.scene("job", substep, "mullins_energy")
        return np.concatenate([np.frombuffer(s["values"], "<f4") for s in surfaces])

    # the scenes count the substeps from 0 (#656), like the curve; the same everywhere
    # in a homogeneous test
    peak = 0.5 / 2 * (1.5**2 + 2 / 1.5 - 3)
    for substep in (10, 21, 32):
        np.testing.assert_allclose(energy(substep), peak, rtol=1e-3)
    assert round(peak, 3) == 0.146
    np.testing.assert_allclose(energy(43), 0.5, rtol=1e-3)


def test_glued_plate_moves_and_tilts(monkeypatch):
    "The plate of the glued plate is moved by 8 mm and tilted by 0.1 rad (#102)."
    from felupe_studio import results

    folder = folder_of("glued-plate")
    monkeypatch.chdir(folder)
    run(loads((folder / "model.felupe.json").read_text()))
    meta, _ = results.scene("job", results.substeps("job") - 1, "displacement")
    points = {p["name"]: p for p in json.loads(meta)["points"]}
    np.testing.assert_allclose(points["plate"]["displacement"], [8, 0, 0], atol=1e-8)
    np.testing.assert_allclose(points["tilt"]["displacement"], [0, 0.1, 0], atol=1e-8)
    assert points["tilt"]["rotation"]
    # the shear force and the moment that tilts the plate
    assert points["plate"]["force"][0] > 0
    assert abs(points["tilt"]["force"][1]) > 0


def test_mount_bends_the_plate_and_slides(monkeypatch):
    """The hyperelastic mount pressed onto a plate (#464), by a contact between
    bodies with friction (#462, #463): the plate bends under it, and the bulging
    mount slides outwards on the plate, except in its middle."""
    from felupe_studio import runner

    folder = folder_of("mount-on-plate")
    monkeypatch.chdir(folder)
    result = run(loads((folder / "model.felupe.json").read_text()))["job"]
    force = np.array(result["y"])[:, 2]
    # the gap of 0.2 mm is closed in the first substep, then the force increases
    assert np.all(np.diff(force) < 0) and round(force[-1]) == -98
    field = runner.LAST["field"][0]
    points, z = field.region.mesh.points, field.values[:, 2]
    center = np.isclose(points, [0, 0, 0]).all(axis=1)
    assert -0.24 < z[center][0] < -0.2
    contact = runner.LAST["contact"]
    sliding = sum(int(s.sum()) for s in contact.results.slip)
    assert 0 < sliding < contact.results.npoints_in_contact


def test_sandwich_spring_follows_its_parameters(monkeypatch):
    """The sandwich spring (#184) with 3 and 5 soft layers: the same project with
    another value of a parameter. The top follows the height of the stack (z ==
    max), and the shear is an expression of the parameters (#242), half of the height
    of the soft layers: the same shear strain of 0.5 and about the same force, G A /
    2."""
    folder = folder_of("sandwich-spring")
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    monkeypatch.chdir(folder)
    forces = {}
    for layers in (3, 5):
        for c in document["commands"]:
            if c["name"] == "layers":
                c["value"] = layers
        results = run(document)["job"]
        forces[layers] = np.array(results["y"])[-1, 0]
        assert np.array(results["x"])[-1, 0] == pytest.approx(0.5 * layers * 8)
        # 2 * cells increments
        assert results["substeps"] == 2 * 4 + 1
    # linear: 0.5 MPa * pi * 50² mm² * 0.5
    for force in forces.values():
        assert force == pytest.approx(0.5 * np.pi * 50**2 * 0.5, rel=0.05)
    # so the spring with 5 layers is softer by 3/5
    assert forces[3] / forces[5] == pytest.approx(1, rel=0.02)


def test_sandwich_spring_compressed_by_guide_z(monkeypatch):
    """The top sheet of the sandwich spring is guided in y and z by two boundaries,
    so a ramp of guide_z compresses the spring while it is sheared."""
    folder = folder_of("sandwich-spring")
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    for c in document["commands"]:
        if c["command"] == "step.add":
            c["ramp"] = {
                "num": 2,
                "items": [
                    {"target": "shear", "end": 2},
                    {"target": "guide_z", "end": -1},
                ],
            }
        if c["command"] == "job.add":
            c["curve"] = "guide_z"
    monkeypatch.chdir(folder)
    results = run(document)["job"]
    assert np.array(results["x"])[-1, 2] == pytest.approx(-1)
    # the force of the compression
    assert np.array(results["y"])[-1, 2] < 0


@pytest.mark.parametrize(
    "sample, script",
    [
        ("sandwich-spring", "sandwich_spring.py"),
        ("sandwich-spring-axisymmetric", "sandwich_spring_2d.py"),
    ],
)
def test_sandwich_springs_have_cells_through_the_soft_layers(sample, script):
    """The parameter cells_height of the sandwich springs is the number of cells
    through a soft layer; a sheet keeps one cell through its thickness."""
    import runpy

    folder = folder_of(sample)
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    names = [c["name"] for c in document["commands"] if c["command"] == "parameter.add"]
    assert "cells_height" in names
    counts = {}
    for n in (1, 3):
        meshes = runpy.run_path(
            str(folder / script), init_globals={"cells_height": n, "layers": 2}
        )["mesh"]
        counts[n] = (len(meshes["soft"].cells), len(meshes["metal"].cells))
    assert counts[3][0] == 3 * counts[1][0]
    assert counts[3][1] == counts[1][1]


def test_axisymmetric_sandwich_spring_follows_its_parameters(monkeypatch):
    """The axisymmetric sandwich spring (#175) with 3 and 5 soft layers, pressed by
    0.04 mm: the first sheet follows the stack (x == min), the stiffness of the
    stack of bonded layers is inversely proportional to the number of layers."""
    folder = folder_of("sandwich-spring-axisymmetric")
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    monkeypatch.chdir(folder)
    forces = {}
    for c in document["commands"]:
        if c["command"] == "step.add":
            c["ramp"] = {"num": 1, "items": [{"target": "press", "end": 0.04}]}
    for layers in (3, 5):
        for c in document["commands"]:
            if c["name"] == "layers":
                c["value"] = layers
        results = run(document)["job"]
        forces[layers] = np.array(results["y"])[-1, 0]
        assert np.array(results["x"])[-1, 0] == pytest.approx(0.04)
    assert forces[3] / forces[5] == pytest.approx(5 / 3, rel=0.02)


def test_plate_with_hole_concentrates_the_stress(monkeypatch):
    """The plate with a hole in plane strain (#175), linear elastic: the largest
    principal stress is at the top of the hole (x = 0, y = radius), more than twice
    the mean stress of the end (the force per unit thickness over the width) in the
    cell there."""
    from felupe_studio import results

    folder = folder_of("plastic-plate")
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    commands = []
    for c in document["commands"]:
        if c["command"] == "material.add":
            c["model"] = "LinearElasticSmallStrain"
            c["parameters"] = {"E": 210000, "nu": 0.3}
        if c["command"] == "step.add":
            if c["name"] != "loading":
                continue
            c["ramp"] = {"num": 1, "items": [{"target": "pull", "end": 0.01}]}
        if c["command"] == "job.add":
            c["steps"] = ["loading"]
        commands.append(c)
    document["commands"] = commands
    monkeypatch.chdir(folder)
    force = np.array(run(document)["job"]["y"])[-1, 0]
    meta, _ = results.scene("job", 1, "stress_max")
    # the center of the cell at the top of the hole
    top = json.loads(meta)["extremes"]["max"]
    assert top["position"][0] == pytest.approx(0, abs=1)
    assert top["position"][1] == pytest.approx(10, abs=2)
    assert top["value"] / (force / 40) > 2


def test_plastic_plate_unloads_elastically(monkeypatch):
    """The elastic-plastic plate with a hole (#269): the first substep is elastic,
    with the stiffness of the same plate of the linear elastic material of small
    strains (#259); the unloading has the same stiffness and crosses zero force at a
    remaining elongation; the equivalent plastic strain is largest at the top of the
    hole (x = 0, y = radius)."""
    from felupe_studio import results

    folder = folder_of("plastic-plate")
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    monkeypatch.chdir(folder)
    result = run(document)["job"]
    u, force = np.array(result["x"])[:, 0], np.array(result["y"])[:, 0]
    meta, _ = results.scene("job", results.substeps("job") - 1, "plastic_strain")
    extremes = json.loads(meta)["extremes"]
    # projected to the points, it is clipped at zero (#274)
    meta, _ = results.scene(
        "job", results.substeps("job") - 1, "plastic_strain", "project"
    )
    projected = json.loads(meta)["extremes"]

    for c in document["commands"]:
        if c["command"] == "material.add":
            c["model"] = "LinearElasticSmallStrain"
            c["parameters"] = {"E": 210000, "nu": 0.3}
    elastic = run(document)["job"]
    stiffness = np.array(elastic["y"])[1, 0] / np.array(elastic["x"])[1, 0]

    assert force[1] / u[1] == pytest.approx(stiffness, rel=1e-8)
    # the curve bends over: yielding at the hole, then across the net section
    assert force[10] < 0.5 * stiffness * u[10]
    # unloading (the substeps of the second step, from its start)
    unloading = slice(11, None)
    slope = np.diff(force[unloading]) / np.diff(u[unloading])
    assert slope[0] == pytest.approx(stiffness, rel=0.01)
    remaining = np.interp(0, force[unloading][::-1], u[unloading][::-1])
    assert 0.04 < remaining < 0.07
    # yields again in compression before the end: softer than at the start
    assert slope[-1] < 0.5 * stiffness
    assert extremes["min"]["value"] == 0  # elastic far from the hole
    assert projected["min"]["value"] == 0
    assert projected["max"]["value"] > extremes["max"]["value"]
    top = extremes["max"]
    assert top["value"] > 0.005
    assert top["position"][0] == pytest.approx(0, abs=2)
    assert top["position"][1] == pytest.approx(10, abs=2)


def bushing(cycle=True, twist=True, mullins=True):
    """The project of the bushing made with the mesh tools (#556): with or without
    its jobs and the Mullins effect of its soft body."""
    folder = folder_of("bushing-tools")
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    keep = {"cycle": cycle, "twist": twist}
    commands = []
    for c in document["commands"]:
        if c["command"] == "job.add" and not keep[c["name"]]:
            continue
        if c["command"] == "job.add" and not keep.get(c.get("start"), True):
            # without the job that it starts from: from the undeformed model (#572)
            c.pop("start")
        if c["command"] == "material.add" and not mullins:
            c.pop("mullins", None)
        commands.append(c)
    document["commands"] = commands
    return document


def test_bushing_matches_ex05(monkeypatch):
    """The bushing (#185) with a rigid connection of the inner sleeve, its meshes
    made with the mesh tools (#314) and its soft body without the Mullins effect,
    compared with the example ex05 of FElupe on the same meshes, which prescribes the
    rotated positions of the inner sleeve: the moments of the torsion and the
    tilt."""
    import felupe as fem

    from felupe_studio import meshtools

    document = bushing(cycle=False, mullins=False)
    monkeypatch.chdir(folder_of("bushing-tools"))
    results = run(document)
    torsion, tilt = np.array(results["twist"]["y"])[-1, :2]

    # ex05, with the meshes of the tools and as many substeps
    resolved = resolve(document)[0]["commands"]
    values = {
        c["name"]: c["value"] for c in resolved if c["command"] == "parameter.add"
    }
    made = meshtools.generate(resolved, values)
    sleeves = fem.MeshContainer(
        [made["inner_sleeve"], made["outer_sleeve"]], merge=True, decimals=8
    ).stack()
    meshes = fem.MeshContainer([made["soft_mesh"], sleeves], merge=True, decimals=8)
    regions = [fem.RegionHexahedron(m) for m in meshes]
    fields = [fem.Field(r, dim=3).as_container() for r in regions]
    field = fem.FieldContainer(fields).merge()
    solids = [
        fem.SolidBodyNearlyIncompressible(fem.NeoHooke(mu=1), fields[0], bulk=5000),
        fem.SolidBody(fem.LinearElasticLargeStrain(E=2.1e5, nu=0.3), fields[1]),
    ]
    x, y, z = field.region.mesh.points.T
    boundaries = fem.BoundaryDict(
        inner=fem.Boundary(field[0], mask=np.isclose(np.hypot(y, z), 25)),
        outer=fem.Boundary(field[0], mask=np.isclose(np.hypot(y, z), 65)),
    )
    inner = field.region.mesh.points[boundaries["inner"].points]
    move = []
    for progress in fem.math.linsteps([0, 1], num=6):
        rotated = fem.math.rotate_points(inner, 30 * progress, axis=0)
        rotated = fem.math.rotate_points(rotated, -5 * progress, axis=1)
        move.append([0, 0, 8 * progress] + rotated - inner)
    step = fem.Step(solids, ramp={boundaries["inner"]: move}, boundaries=boundaries)
    fem.Job([step]).evaluate(x0=field, tol=0.01, verbose=0)
    forces = sum(s.assemble.vector() for s in solids).toarray().reshape(-1, 3)
    points = boundaries["inner"].points
    deformed = inner + field[0].values[points]
    moment = np.cross(deformed - [0, 0, 8], forces[points]).sum(axis=0)

    # the same torsion; the tilt differs by the order of the two rotations of ex05
    assert torsion == pytest.approx(moment[0], rel=0.002)
    assert tilt == pytest.approx(moment[1], rel=0.01)


def test_bushing_softens_after_its_first_loading(monkeypatch):
    """The bushing with the Mullins effect (#346) in its radial load cycle: loaded to
    6 mm, unloaded, loaded to 6 mm again, further to 9 mm and back (#556). The
    reloading follows the unloading (pseudo-elastic), needs less force below 6 mm,
    has the force of the first loading at 6 mm and is on the curve of the first
    loading above it, like the bushing loaded to 9 mm without the cycle. The maximum
    strain energy density stays when it is unloaded and is zero in the sleeves. The
    twist after the cycle needs less moment than without the Mullins effect."""
    from felupe_studio import results

    document = bushing()
    monkeypatch.chdir(folder_of("bushing-tools"))
    result = run(document)
    u, force = np.array(result["cycle"]["x"])[:, 2], np.array(result["cycle"]["y"])
    force = force[:, 2]
    # the substeps of load (0-6), unload (7-13), load (14-20), further (21-24) and
    # release (25-31)
    np.testing.assert_allclose(u[[3, 6, 10, 17, 20, 24, 31]], [3, 6, 3, 3, 6, 9, 0])
    assert force[17] < 0.6 * force[3]
    assert force[17] == pytest.approx(force[10], rel=1e-3)
    assert force[20] == pytest.approx(force[6], rel=1e-3)
    assert abs(force[31]) < 1e-3 * force[24]

    def energy(substep, section):
        _, surfaces = results.scene("cycle", substep, "mullins_energy")
        values = {s["name"]: np.frombuffer(s["values"], "<f4") for s in surfaces}
        return values[section]

    peak = energy(6, "soft_body").max()
    assert peak > 0
    assert energy(13, "soft_body").max() == pytest.approx(peak, rel=1e-6)
    assert energy(24, "soft_body").max() > 1.5 * peak
    assert np.all(energy(24, "inner_steel") == 0)

    elastic = run(bushing(cycle=False, mullins=False))["twist"]
    twisted = np.array(result["twist"]["y"])[-1, 0]
    assert 0 < twisted < np.array(elastic["y"])[-1, 0]

    once = bushing(twist=False)
    for c in once["commands"]:
        if c["command"] == "job.add":
            c["steps"] = ["load", "further"]
    once = np.array(run(once)["cycle"]["y"])[:, 2]
    np.testing.assert_allclose(force[21:25], once[7:], rtol=1e-3)


def spring(folder, tol=None, maxiter=None, self_contact=True):
    """The results of the job of the hyperelastic spring, optionally with another
    tolerance and number of iterations, or without its self contact."""
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    commands = []
    for cmd in document["commands"]:
        if cmd["command"] == "bodycontact.add" and not self_contact:
            continue
        if cmd["command"] == "job.add" and tol is not None:
            cmd.update(tol=tol, maxiter=maxiter)
        commands.append(cmd)
    document["commands"] = commands
    return run(document)["job"]


def test_hyperelastic_spring_matches_ex06(monkeypatch):
    """The hyperelastic spring with end stops (#222), compared with the example ex06
    of FElupe on the same mesh, nearly incompressible in the three-field variation
    and with the self contact of its cavity (#698): the forces of the lower plate
    (the bonded face and the contact of the end stop) in z and x. Both with a tight
    tolerance: with the loose one of the sample (0.1), the forces would depend on
    the round-off of the iterations."""
    import felupe as fem
    from felupe_contact import SolidBodyContact

    folder = folder_of("hyperelastic-spring")
    monkeypatch.chdir(folder)
    results = spring(folder, tol=1e-6, maxiter=16)
    x, y = np.array(results["x"]), np.array(results["y"])

    # ex06, with as many substeps and the same tolerance
    mesh = fem.mesh.read("spring.vtu")[0]
    faces = fem.RegionHexahedronBoundary(mesh).mesh_faces().cells
    surface = np.isin(np.arange(mesh.npoints), np.unique(faces))
    # the cavity: 35 mm from the axis up to z = 40, from [0, 0, 40] above
    radius = np.hypot(mesh.x, mesh.y)
    distance = np.hypot(radius, mesh.z - np.minimum(mesh.z, 40))
    cavity = surface & (np.abs(distance - 35) < 1e-3)
    assert cavity.sum() == 232
    mesh.add_points([[0, 0, mesh.z.min()], [0, 0, mesh.z.max() + 0.1]])
    surface, cavity = np.r_[surface, False, False], np.r_[cavity, False, False]
    region = fem.RegionHexahedron(mesh)
    field = fem.FieldsMixed(region, n=3)
    boundaries = fem.dof.symmetry(field[0], axes=(0, 1, 0))
    boundaries["fixed-contact"] = fem.Boundary(field[0], fz=mesh.z.max())
    boundaries["fixed"] = fem.Boundary(field[0], fz=mesh.z.max() - 0.1)
    boundaries["move-x"] = fem.Boundary(field[0], fz=mesh.z.min(), skip=(0, 1, 1))
    boundaries["move-y"] = fem.Boundary(field[0], fz=mesh.z.min(), skip=(1, 0, 1))
    boundaries["move-z"] = fem.Boundary(field[0], fz=mesh.z.min(), skip=(1, 1, 0))
    umat = fem.ThreeFieldVariation(fem.NeoHookeCompressible(mu=1, lmbda=50))
    solid = fem.SolidBody(umat, field)
    stops = [
        fem.ContactRigidPlane(
            field,
            points=np.flatnonzero(surface),
            centerpoint=center,
            normal=normal,
            friction=0.5,
            items=[solid],
        )
        for center, normal in [(-2, [0, 0, 1]), (-1, [0, 0, -1])]
    ]
    self_contact = SolidBodyContact(
        solid, mask=cavity, mask_primary=cavity, self_contact=True, friction=0.5
    )
    steps = [
        fem.Step(
            items=[solid, *stops, self_contact],
            ramp={boundaries[move]: end * fem.math.linsteps([0, 1], num=num)},
            boundaries=boundaries,
        )
        for move, end, num in [("move-z", 40, 4), ("move-x", 60, 6)]
    ]
    job = fem.CharacteristicCurve(steps=steps, boundary=boundaries["move-z"])
    job.evaluate(tol=1e-6, maxiter=16)
    np.testing.assert_allclose(x, np.array(job.x), atol=1e-8)
    # the forces of up to 22 kN, 1e-3 N for the zeros of the lateral force
    np.testing.assert_allclose(
        y[:, [0, 2]], np.array(job.y)[:, [0, 2]], rtol=1e-6, atol=1e-3
    )
    # the end stops stiffen the spring
    assert y[4, 2] / y[2, 2] > 2.5


def test_hyperelastic_spring_touches_itself(monkeypatch):
    """The inner cavity of the hyperelastic spring touches itself in the shear
    (#698): the self contact has points in contact at its end, and the forces differ
    from those without it only from there on."""
    from felupe_studio import runner

    folder = folder_of("hyperelastic-spring")
    monkeypatch.chdir(folder)
    touching = np.array(spring(folder)["y"])
    assert runner.LAST["self_contact"].results.npoints_in_contact > 0
    free = np.array(spring(folder, self_contact=False)["y"])
    # the substeps of the compression (0-4) and of the shear (5-11)
    np.testing.assert_allclose(touching[:9], free[:9], rtol=1e-6, atol=1e-3)
    assert not np.allclose(touching[9:], free[9:], rtol=1e-3)


@pytest.mark.parametrize("sample", SAMPLES, ids=IDS)
def test_thumbnail_is_up_to_date(sample):
    "The picture of a sample (#127) is made from its project by make_samples.py."
    folder = APP / "samples" / sample.folder
    svg = (folder / "thumbnail.svg").read_text(encoding="utf-8")
    assert svg == thumbnail(folder), "Run python app/scripts/make_samples.py."
    assert svg.startswith('<svg xmlns="http://www.w3.org/2000/svg"')
    # at least the three faces of the cube of the material test, one cell (#598)
    assert svg.count("<polygon") >= 3


def ex07():
    """The vertical force of the engine mount of the example ex07 of FElupe over the
    vertical displacement of its inner metal part (with FElupe's tolerance), without
    its air and with the soft body of the sample (#556): compressible Neo-Hooke with
    the displacements only. The soft body does not touch itself when it is moved up."""
    folder = APP / "scripts" / "ex07"
    meshes = fem.MeshContainer(
        [
            fem.mesh.read(folder / f"mesh-{name}.vtk", dim=2)[0]
            for name in ("metal", "rubber")
        ],
        merge=True,
    )
    mesh = meshes.stack()
    radius = np.linalg.norm(mesh.points, axis=1)
    regions = [fem.RegionQuad(m) for m in meshes]
    fields = [fem.FieldPlaneStrain(r, dim=2).as_container() for r in regions]
    field = fem.FieldContainer(fields).merge()
    metal = np.isin(np.arange(mesh.npoints), np.unique(meshes[0].cells))
    inner = np.logical_and(metal, radius <= 45)
    outer = np.logical_and(metal, radius > 45)
    boundaries = dict(
        fixed=fem.Boundary(field[0], mask=outer),
        u_x=fem.Boundary(field[0], mask=inner, skip=(0, 1)),
        u_y=fem.Boundary(field[0], mask=inner, skip=(1, 0)),
    )
    soft = fem.SolidBody(fem.NeoHookeCompressible(mu=1, lmbda=20), fields[1])
    ramp = {boundaries["u_y"]: fem.math.linsteps([0, 3], num=3)}
    step = fem.Step(items=[soft], ramp=ramp, boundaries=boundaries)
    job = fem.CharacteristicCurve(steps=[step], boundary=boundaries["u_y"])
    job.evaluate(verbose=0)
    return np.array(job.x)[:, 1], np.array(job.y)[:, 1]


def test_engine_mount_like_ex07(monkeypatch):
    # the vertical force of the sample (with FElupe's tolerance) is the one of the
    # example ex07 of FElupe (#241) without its air (#556): rigid metal parts, whose
    # points (of their sections) are moved by boundaries
    folder = folder_of("engine-mount")
    x, y = ex07()
    monkeypatch.chdir(folder)
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    commands = []
    for cmd in document["commands"]:
        if cmd["command"] == "job.add" and cmd["name"] == "horizontal":
            continue
        if cmd["command"] == "job.add":
            cmd["tol"] = 1.49e-8
        commands.append(cmd)
    document["commands"] = commands
    results = run(document)["vertical"]
    np.testing.assert_allclose(np.array(results["x"])[:, 1], x)
    np.testing.assert_allclose(np.array(results["y"])[:, 1], y, rtol=1e-8)
    assert y[-1] == pytest.approx(17.764, rel=1e-4)


def test_engine_mount_touches_itself(monkeypatch):
    """The arms of the soft body of the engine mount touch the soft body beside them at
    ±8 mm, with friction (#556): the horizontal force is larger than without the
    contact there, and equal on the way back."""
    folder = folder_of("engine-mount")
    monkeypatch.chdir(folder)
    document = loads((folder / "model.felupe.json").read_text(encoding="utf-8"))
    touching = np.array(run(document)["horizontal"]["y"])[:, 0]
    document["commands"] = [
        c for c in document["commands"] if c["command"] != "bodycontact.add"
    ]
    free = np.array(run(document)["horizontal"]["y"])[:, 0]
    # the substeps of there (0-8), back (9-25) and home (26-34)
    assert touching[8] > free[8] and touching[25] < free[25]
    np.testing.assert_allclose(touching[2], free[2], rtol=1e-6)


CASES = json.loads(
    (Path(__file__).parent / "data" / "sample_folder_cases.json").read_text("utf-8")
)


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_folder_of_samples(case, tmp_path):
    "The shared cases of a folder of samples (#350), also of the build of the app."
    for name, text in case["files"].items():
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text(text, encoding="utf-8")
    if "error" not in case:
        assert [s.as_dict() for s in samples.read(tmp_path)] == case["samples"]
        return
    with pytest.raises(samples.SamplesError) as error:
        samples.read(tmp_path)
    expected = case["error"].replace("{version}", felupe_studio.__version__)
    if case.get("prefix"):
        assert str(error.value).startswith(expected), str(error.value)
    else:
        assert str(error.value) == expected


def test_a_folder_that_does_not_exist(tmp_path):
    with pytest.raises(samples.SamplesError, match="does not exist"):
        samples.read(tmp_path / "missing")
    assert samples.folder_of(APP / "samples", "glued-plate").name == "04_glued-plate"
    assert samples.folder_of(APP / "samples", "unknown") is None
