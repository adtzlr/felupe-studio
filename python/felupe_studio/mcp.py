"""An MCP server of FElupe Studio (#239, ADR 0012): AI agents build, check and solve
models with the tools of the Model Context Protocol, headless with CPython.

The project file is the shared state: the agent builds and solves a project in a
folder, and the user opens the saved ``*.felupe.json`` (or ``*.felupe.zip``) in the
web app. The tools are few and generic and follow the schema of the commands, like
the command line of the app: the agent adds, changes and deletes commands, and every
change returns the issues of the validation of the app (the shared cases), so it can
fix them.

Run it with ``felupe-studio-mcp`` (or ``python -m felupe_studio.mcp``), e.g. in
Claude Code: ``claude mcp add felupe-studio -- felupe-studio-mcp``. It needs the
optional dependency ``felupe-studio[mcp]`` (the Python SDK ``mcp``).

**Scripts** of meshes (``mesh.script``) and of materials (``material.script``, ADR
0025) run Python code with the rights of the user (in the browser, Pyodide is a
sandbox). The server runs a script only if it wrote it
(``write_file``) or copied it from a sample, unchanged since, or if it was started
with ``--allow-scripts``: a project from elsewhere may have a script that nobody
checked.
"""

import argparse
import contextlib
import hashlib
import json
import os
import shutil
import threading
import traceback
import zipfile
from pathlib import Path
from typing import Any, Literal

import anyio
from mcp.server.mcpserver import Context, MCPServer
from mcp.server.mcpserver.exceptions import ToolError

from . import __version__, checks, meshes, runner, scripts
from . import commands as commands_
from . import curves as curves_
from . import fit as fit_
from . import measurements as measurements_
from . import results as results_
from . import samples as samples_
from . import tables as tables_
from .capabilities import capability_errors
from .codegen import codegen
from .commands import SCHEMA_VERSION, file_names, script_names
from .expressions import parameter_values, resolve
from .project import ProjectError, dumps, loads


def _expression(material, key):
    """Whether a parameter of a material command is given by an expression."""
    owner = material.get("mullins", {}) if key.startswith("mullins.") else None
    value = (owner or material["parameters"]).get(key.split(".")[-1])
    values = value if isinstance(value, list) else [value]
    return any(isinstance(v, str) for v in values)


# the samples and the documentation of a clone of the repository, else of the
# package (its data, #275), or a folder of samples: FELUPE_STUDIO_SAMPLES
ROOT = Path(__file__).resolve().parents[2]
DATA = Path(__file__).resolve().parent / "data"


def _of_clone(path, data):
    """A path of a clone of the repository if it exists, else one of the package."""
    return path if path.exists() else data


DOCS = _of_clone(ROOT / "docs", DATA / "docs")

DOCUMENTS = {
    "guide": "The user guide",
    "commands": "The commands and their FElupe code",
    "reference": "The reference of the commands",
}

SUFFIX = ".felupe.json"
# the suffixes of the data files, like isData() of the app
DATA_SUFFIXES = (".csv", ".tsv", ".txt")
ARCHIVE = ".felupe.zip"

INSTRUCTIONS = """\
FElupe Studio models are command lists (JSON) that FElupe solves. Workflow: open a
sample (samples, open_sample) or start a project in a folder (new_project), add
commands in the order of their references (schema shows the commands and their
properties), fix the errors that every change returns, then solve and read the
results (curve, extremes of a quantity). Mesh files go into the folder of the
project; write mesh scripts and material scripts with write_file, and try them with
inspect_mesh and, once a material.script uses it, inspect_material. Tests of a
material are CSV files in the folder (measurement.import, inspect_measurement):
fit_material fits its parameters on them, material_curves shows its curves. The ramp
of a step may take its values from the columns of a CSV file in the folder
(ramp.table): inspect_table reads it with the step. Save the project: the user opens
the *.felupe.json in the web app FElupe Studio. Lengths, forces and stresses are in
the units of model.settings."""


# the descriptions of the tools that the agent bridge of felupe-studio serve has
# too, with the same names and answers (ADR 0015)
DESCRIPTIONS = {
    "schema": (
        "Without a command: all commands with their descriptions. With a command (e.g. "
        '"material.add"): its JSON schema with the definitions it references, to write '
        "valid commands."
    ),
    "samples": ("The samples of FElupe Studio: id, title, description and topics."),
    "list_commands": (
        "The commands of the model in their order, with its errors and notes."
    ),
    "add_command": (
        'Add a command (an object with "command" and "name" and the properties of its '
        "schema), at the end or before the command of a name. A command that does not "
        "fit its schema is not added. Returns the errors and notes of the model: "
        "references must name earlier commands."
    ),
    "update_command": (
        "Change properties of a command (null removes a property). A new "
        '"name" renames it, and the references to it follow.'
    ),
    "delete_command": ("Delete a command that no other command references."),
    "inspect_material": (
        "Run the file of a user-defined material of the model (material.script) once "
        "with the parameters of the model, changed by `parameters`, like a job: a "
        "script that makes a FElupe material `umat`, or a strain energy function or a "
        "strain-based function, evaluated at a deformation. Returns the type of the "
        "material and its number of state variables, or the error with the traceback "
        "of the file; of a function also the functions of the file with their "
        "arguments."
    ),
    "material_curves": (
        "The force-stretch curves of a hyperelastic material of the model "
        "(material.add of a hyperelastic model), with the values of its expressions: "
        "`incompressible` (without a bulk modulus) and per load case (ux uniaxial, ps "
        "planar shear, bx biaxial) the stretches l/L and the normal forces per "
        "undeformed area N/A, or its error. They cover the stretches of the "
        "measurements of the model. A time-dependent material is loaded and unloaded "
        "from the undeformed state in three consecutive cycles at a constant stretch "
        "`rate` per unit time (default 0.1), of the `amplitude` constant (default, "
        "each cycle up to `maximum` and down to `minimum`) or increasing (the cycle k "
        "up to 1 + k (maximum - 1) / 3 and down to 1 + k (minimum - 1) / 3, and the "
        "third one again), with "
        "the least stretch `minimum` (0 < minimum <= 1, default 0.7) and the largest "
        "`maximum` (>= 1, default 2.5), for all load cases; it answers the `loading` "
        "and the times of the stretches, and it is not fitted. An inelastic material "
        "(MORPH) is loaded in the same cycles without a rate and without times, and "
        "it is not fitted either."
    ),
    "inspect_measurement": (
        "Read the CSV file of a measurement of the model (measurement.import): the "
        "detected delimiter, decimal separator and header rows, the names of the "
        "columns, the number of rows and of used rows, and the points of its load "
        "case (stretch l/L and stress N/A, reduced to at most 200), or the error, "
        "e.g. a column that is not in the file."
    ),
    "inspect_table": (
        "Read the CSV file of the table of the ramp of a step (step.add with "
        "ramp.table) with the step and the values of its expressions: the detected "
        "delimiter, decimal separator and header rows, the names of the columns, "
        "the number of rows and of used rows, the used_columns of the step (of its "
        "items, then its time column) with their values (of at most 2000 rows, "
        "sampled gives their indices) and the values of the last row, or the error, "
        "e.g. a column that is not in the file."
    ),
    "fit_material": (
        "Fit the parameters of a hyperelastic material (material.add) on "
        "measurements of the model (their names, all by default) with optimize() of "
        "FElupe: least squares of the stresses at the measured stretches, absolute "
        "or `relative`. `fitted` are the keys of the fitted parameters, e.g. "
        '["C10", "C01"] or "mullins.r"; the others are held. By default the '
        "parameters of the model are fitted, the bulk modulus, lmbda, the Mullins "
        "effect and parameters given by an expression are held. Without a bulk "
        "modulus the fit is incompressible; without the Mullins effect it takes the "
        "loading branches of cyclic tests. Returns the fitted `values` and their "
        "standard deviations `std` by key, the root mean square `rms` of the "
        "residuals, the `points` by load case, `success` and `message`. With "
        "`apply`, the fitted values replace those of the material."
    ),
    "check": (
        "The checks that need the mesh data: cells in no or in two sections, "
        "hanging points of interfaces, and sections of cells that their formulation "
        "does not take."
    ),
    "script": ("The FElupe script of the model, as the app exports it."),
    "solve": (
        "Solve the jobs with FElupe, or only `job` with the jobs that it starts from "
        "(its `start`, and theirs). Returns per job that ran the "
        "substeps, the time and the curve: displacements x and forces y (x, y, z each, "
        "of a Cartesian constraint its directions 1, 2, 3, of a cylindrical constraint "
        "r, theta, z) per substep, and `points`: the same for every control point by "
        "its name (of a rotation point the rotations and the moments about z), also "
        "of a job without a curve boundary, and of every body of a contact between "
        "bodies (`body`: true): its mean displacement and the resultant contact "
        "force on it. With `job`, a job that it starts from does not run again if "
        "its end state is kept from a run before of the same model (`kept`: their "
        "names). A failure returns the message and the traceback."
    ),
    "results": (
        "The result of a quantity at a substep (counted from 0 over all steps of the "
        "job, the last one by default): its range, "
        "the minimum and the maximum with their section, node or cell and position, "
        "and the control points with their forces. Quantities: displacement, "
        "displacement_x/y/z, strain_max/mid/min, stress_max/mid/min, stress_mises, "
        "strain_11/22/33/12/23/13 (the logarithmic strain tensor along the material "
        "axes, with the engineering shear strains γ = 2 ε), stress_11/22/33/12/23/13 "
        "(the Cauchy stress tensor along the fixed axes), plastic_strain, "
        "mullins_energy (the largest strain energy density of the load history of the "
        "Mullins effect), contact_status (1 at the points in contact) and "
        "contact_pressure (the normal contact force per deformed area at "
        "the points), of a model with contacts; methods: cells (the means of the "
        "cells) or mean, project, topoints (at the points)."
    ),
}
"""The descriptions of the tools shared with :mod:`felupe_studio.bridge`."""


def _samples_folder():
    """The folder of the samples (#350), or None."""
    folder = os.environ.get("FELUPE_STUDIO_SAMPLES")
    if folder:
        folder = Path(folder).expanduser()
    else:
        folder = _of_clone(ROOT / "app" / "samples", DATA / "samples")
    return folder if folder.is_dir() else None


def _samples():
    """The folder of the samples and its samples, checked (#350)."""
    source = _samples_folder()
    if source is None:
        return None, []
    try:
        return source, samples_.read(source)
    except samples_.SamplesError as error:
        raise ToolError(f"The samples of {source}: {error}") from error


def _digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class Session:
    """The project of the server: its command list, its folder and its file, the
    scripts that may run, and the results of its last solve."""

    def __init__(self, allow_scripts=False):
        self.allow_scripts = allow_scripts
        self.folder = None
        self.path = None
        self.document = {"schema_version": SCHEMA_VERSION, "commands": []}
        # the scripts that the server wrote or copied: path -> SHA-256
        self.trusted = {}
        self.solved = None
        self.lock = threading.Lock()

    # the project

    @property
    def commands(self):
        return self.document["commands"]

    def _need_folder(self):
        if self.folder is None:
            raise ToolError(
                "No project: open a sample (open_sample), a project (open_project) "
                "or start one (new_project)."
            )
        return self.folder

    def _file(self, name):
        """A file of the project folder: a relative path inside of it."""
        folder = self._need_folder()
        path = (folder / name).resolve()
        if path != folder and folder not in path.parents:
            raise ToolError(f"'{name}' is not a file in the project folder.")
        return path

    def summary(self):
        return {
            "folder": str(self.folder) if self.folder else None,
            "project": str(self.path) if self.path else None,
            "commands": len(self.commands),
            **self.issues(),
        }

    def issues(self):
        """The errors and notes of the validation, like the issues of the app."""
        return {
            "errors": self.errors(),
            "notes": commands_.notes(self.commands),
        }

    def errors(self):
        """The errors of the model, else the jobs whose linear solver this Python
        does not have (#308)."""
        errors = commands_.errors(self.document)
        if errors:
            return errors
        return capability_errors(resolve(self.document)[0]["commands"])

    def new_project(self, folder, name="model"):
        folder = Path(folder).expanduser().resolve()
        folder.mkdir(parents=True, exist_ok=True)
        self.folder = folder
        self.path = folder / f"{name}{SUFFIX}"
        self.document = {"schema_version": SCHEMA_VERSION, "commands": []}
        self.trusted = {}
        self.solved = None
        return self.summary()

    def open_project(self, path, folder=None):
        path = Path(path).expanduser().resolve()
        if not path.is_file():
            raise ToolError(f"No such file: {path}")
        if path.name.endswith(ARCHIVE):
            # an archive: unpacked into a folder (by default beside it)
            stem = path.name.removesuffix(ARCHIVE)
            target = Path(folder or path.parent / stem).expanduser().resolve()
            target.mkdir(parents=True, exist_ok=True)
            with zipfile.ZipFile(path) as archive:
                for info in archive.infolist():
                    name = Path(info.filename)
                    if name.is_absolute() or ".." in name.parts:
                        raise ToolError(f"The archive has an unsafe path: {name}")
                archive.extractall(target)
            projects = sorted(target.glob(f"*{SUFFIX}"))
            if not projects:
                raise ToolError(f"The archive has no project file (*{SUFFIX}).")
            path = projects[0]
        try:
            document = loads(path.read_text(encoding="utf-8"))
        except ProjectError as error:
            raise ToolError(str(error)) from error
        self.folder = path.parent
        self.path = path
        self.document = document
        self.trusted = {}
        self.solved = None
        return self.summary()

    def open_sample(self, sample, folder):
        source, samples = _samples()
        found = samples_.find(samples, sample)
        if found is None:
            available = ", ".join(s.id for s in samples) or "none"
            raise ToolError(
                f"No sample '{sample}'. Samples: {available} (the samples of the "
                "package or of a clone of the repository of FElupe Studio, or of the "
                "folder of FELUPE_STUDIO_SAMPLES)."
            )
        folder = Path(folder).expanduser().resolve()
        if folder.exists() and any(folder.iterdir()):
            raise ToolError(f"The folder {folder} is not empty.")
        folder.mkdir(parents=True, exist_ok=True)
        origin = source / found.folder
        # only the files of the project: e.g. not the __pycache__ of a mesh script,
        # which pip compiles in an installed package (#275)
        for name in found.files:
            shutil.copy(origin / name, folder / name)
            if name.endswith(".py"):
                # the scripts of the samples are those of the app, or of the folder
                # that the user chose (#350)
                self.trusted[(folder / name).resolve()] = _digest(origin / name)
        trusted = self.trusted
        project = folder / f"{sample}{SUFFIX}"
        shutil.copy(origin / samples_.PROJECT, project)
        summary = self.open_project(project)
        self.trusted = trusted
        return summary

    def samples(self):
        keys = ("id", "title", "description", "topics")
        return [{k: s.as_dict()[k] for k in keys} for s in _samples()[1]]

    def save_project(self, path=None, archive=False):
        self._need_folder()
        path = Path(path).expanduser().resolve() if path else self.path
        archive = archive or path.name.endswith(ARCHIVE)
        if archive and not path.name.endswith(ARCHIVE):
            path = path.parent / (path.name.removesuffix(SUFFIX) + ARCHIVE)
        if not archive and not path.name.endswith(SUFFIX):
            path = path.parent / (path.name + SUFFIX)
        text = dumps(self.document)
        files = self._project_files()
        path.parent.mkdir(parents=True, exist_ok=True)
        if archive:
            stem = path.name.removesuffix(ARCHIVE)
            with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as zipped:
                zipped.writestr(f"{stem}{SUFFIX}", text)
                for name in files:
                    zipped.write(self.folder / name, name)
            return {"saved": str(path), "files": files}
        # a project file in another folder: its mesh files go with it
        for name in files:
            if path.parent != self.folder:
                (path.parent / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy(self.folder / name, path.parent / name)
        path.write_text(text, encoding="utf-8")
        if path.parent != self.folder:
            for name in files:
                source = (self.folder / name).resolve()
                if source in self.trusted:
                    self.trusted[(path.parent / name).resolve()] = self.trusted[source]
        self.folder, self.path = path.parent, path
        return {"saved": str(path), "files": files}

    def _project_files(self):
        """The mesh files and the scripts of the commands that exist."""
        return [n for n in file_names(self.commands) if (self.folder / n).is_file()]

    # the commands

    def find(self, name):
        for i, cmd in enumerate(self.commands):
            if cmd["name"] == name:
                return i, cmd
        raise ToolError(f"No command named '{name}'.")

    def _check(self, document, index):
        """The errors of the schema of the command at an index (rejected)."""
        prefix = f"commands/{index}"
        return [
            m
            for m in commands_.schema_errors(document)
            if m == prefix or m.startswith(prefix + ":") or m.startswith(prefix + "/")
        ]

    def add_command(self, command, before=None):
        self._need_folder()
        if not isinstance(command, dict) or "command" not in command:
            raise ToolError("A command is an object with 'command' and 'name'.")
        index = len(self.commands) if before is None else self.find(before)[0]
        if any(c["name"] == command.get("name") for c in self.commands):
            # like the agent bridge of the app (#258)
            raise ToolError(
                f"Not added: there is already an object '{command.get('name')}'."
            )
        commands = [*self.commands[:index], command, *self.commands[index:]]
        document = {**self.document, "commands": commands}
        rejected = self._check(document, index)
        if rejected:
            raise ToolError("Not added: " + " ".join(rejected))
        self.document = document
        self.solved = None
        return {"added": command.get("name"), "index": index, **self.issues()}

    def update_command(self, name, changes):
        index, old = self.find(name)
        command = {**old, **changes}
        command = {k: v for k, v in command.items() if v is not None}
        new = command.get("name", name)
        if new != name and any(c["name"] == new for c in self.commands):
            raise ToolError(f"Not changed: there is already an object '{new}'.")
        commands = list(self.commands)
        commands[index] = command
        if new != name:
            # the references to it follow, like a rename in the app
            commands = [
                commands_.rename_references(c, name, new) if i != index else c
                for i, c in enumerate(commands)
            ]
        document = {**self.document, "commands": commands}
        rejected = self._check(document, index)
        if rejected:
            raise ToolError("Not changed: " + " ".join(rejected))
        self.document = document
        self.solved = None
        return {"updated": new, "index": index, **self.issues()}

    def delete_command(self, name):
        index, _ = self.find(name)
        users = [
            c["name"]
            for c in self.commands
            if any(ref == name for _, ref in commands_.references(c))
        ]
        if users:
            raise ToolError(
                f"'{name}' is used by {', '.join(users)}: change or delete them first."
            )
        del self.commands[index]
        self.solved = None
        return {"deleted": name, **self.issues()}

    # files and meshes

    def write_file(self, name, content):
        path = self._file(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        if path.suffix == ".py":
            self.trusted[path] = _digest(path)
        return {"written": name, "bytes": len(content.encode("utf-8"))}

    def _scripts(self):
        """The scripts of the meshes and of the materials of the project."""
        return script_names(self.commands)

    def _may_run(self, names):
        """Raise unless the scripts may run (see the docstring of the module)."""
        if self.allow_scripts:
            return
        for name in names:
            path = self._file(name)
            if not path.is_file():
                continue
            if self.trusted.get(path) != _digest(path):
                raise ToolError(
                    f"The script '{name}' runs Python code, and this server did "
                    "not write it (or it changed since). Check it, then write it with "
                    "write_file, or start the server with --allow-scripts."
                )

    def parameters(self):
        # also the derived parameters, with the values of their expressions (ADR 0021)
        return parameter_values(self.commands)

    def inspect_mesh(self, file, item=None, parameters=None):
        path = self._file(file)
        if not path.is_file():
            raise ToolError(f"No file '{file}' in the project folder.")
        if path.suffix != ".py":
            return meshes.inspect(path)
        self._may_run([file])
        values = {**self.parameters(), **(parameters or {})}
        with contextlib.chdir(self.folder):
            info, _ = meshes.make(path, values, item)
        return json.loads(info)

    def inspect_material(self, material, parameters=None):
        scripted = [c for c in self.commands if c["command"] == "material.script"]
        command = next((c for c in scripted if c["name"] == material), None)
        if command is None:
            names = ", ".join(c["name"] for c in scripted) or "none"
            raise ToolError(
                f"No user-defined material '{material}' (material.script). "
                f"User-defined materials: {names}."
            )
        file = command["file"]
        if not self._file(file).is_file():
            raise ToolError(f"No file '{file}' in the project folder.")
        self._may_run([file])
        # the parameters of the model, changed by the call: the values of the
        # script, and of the expressions of the arguments of a function (#424)
        changed = parameters or {}
        commands = [
            {"command": "parameter.add", "name": c["name"], "value": changed[c["name"]]}
            if c["command"] == "parameter.add" and c["name"] in changed
            else c
            for c in self.commands
        ]
        values = parameter_values(commands)
        # the listed parameters of a constitutive model of a file, like a job
        names = command.get("parameters", list(values))
        values = {name: values[name] for name in names if name in values}
        resolved, _ = resolve({**self.document, "commands": commands})
        command = next(c for c in resolved["commands"] if c["name"] == material)
        # the numbers of the values, not their expressions
        command = json.loads(json.dumps(command))
        with contextlib.chdir(self.folder):
            return scripts.inspect_material(file, values, command)

    # the materials and their measurements (#650, ADR 0029)

    def _resolved(self, name, kind):
        """A command of a kind with the values of its expressions, or a ToolError."""
        _, command = self.find(name)
        if command["command"] != kind:
            raise ToolError(f"'{name}' is not a {kind}.")
        resolved, problems = resolve(self.document)
        index = self.commands.index(command)
        problems = [p for p in problems if p.startswith(f"commands/{index}:")]
        if problems:
            raise ToolError(" ".join(problems))
        # the numbers of the values, not their expressions
        return json.loads(json.dumps(resolved["commands"][index]))

    def _material(self, name):
        material = self._resolved(name, "material.add")
        if not curves_.has_curves(material):
            raise ToolError(
                f"'{name}' has no force-stretch curves: only a hyperelastic, "
                "viscoelastic or inelastic model of the registry has them."
            )
        return material

    def _measurements(self, names=None):
        """The measurements of names, by default all of the model, with the values
        of their expressions."""
        if names is None:
            names = [
                c["name"] for c in self.commands if c["command"] == "measurement.import"
            ]
        measurements = [self._resolved(n, "measurement.import") for n in names]
        for measurement in measurements:
            if not self._file(measurement["file"]).is_file():
                raise ToolError(
                    f"No file '{measurement['file']}' of the measurement "
                    f"'{measurement['name']}' in the project folder."
                )
        return measurements

    def inspect_measurement(self, measurement):
        (command,) = self._measurements([measurement])
        with contextlib.chdir(self.folder):
            return measurements_.inspect(command["file"], command)

    def inspect_table(self, step):
        _, given = self.find(step)
        if given["command"] != "step.add" or "table" not in given.get("ramp", {}):
            raise ToolError(f"'{step}' is not a step with a table.")
        command = self._resolved(step, "step.add")
        file = command["ramp"]["table"]["file"]
        if not self._file(file).is_file():
            raise ToolError(
                f"No file '{file}' of the step '{step}' in the project folder."
            )
        # a CSV file like those of the app (isData), not a mesh file or a script
        if Path(file).suffix.lower() not in DATA_SUFFIXES:
            raise ToolError(f"'{file}' is not a CSV file.")
        return tables_.inspect(self._file(file), command)

    def _ranges(self):
        """The stretches of the read measurements by load case, like the chart."""
        stretches = {}
        for command in self._measurements():
            with contextlib.chdir(self.folder):
                info = measurements_.inspect(command["file"], command)
            stretches.setdefault(command["load_case"], []).extend(
                info.get("stretch", [])
            )
        ranges = {key: [min(v), max(v)] for key, v in stretches.items() if v}
        return ranges or None

    def material_curves(self, material, loading=None):
        command = self._material(material)
        runner.load_tensortrax()
        try:
            ranges = self._ranges()
        except ToolError:
            ranges = None
        try:
            return curves_.curves(command, ranges=ranges, loading=loading)
        except ValueError as error:  # e.g. a stretch rate of zero
            raise ToolError(str(error)) from None

    def fit_material(
        self, material, measurements=None, fitted=None, relative=False, apply=False
    ):
        command = self._material(material)
        chosen = self._measurements(measurements)
        _, original = self.find(material)
        if fitted is None:
            # the parameters of the model, not those of expressions (#646)
            fitted = [k for k in fit_.defaults(command) if not _expression(original, k)]
        if apply:
            given = [k for k in fitted if _expression(original, k)]
            if given:
                raise ToolError(
                    f"Not applied: {', '.join(given)} of '{material}' is given by "
                    "an expression; fit without it, or set its parameter."
                )
        runner.load_tensortrax()
        with contextlib.chdir(self.folder):
            try:
                result = fit_.fit(command, chosen, fitted, relative)
            except ValueError as error:
                raise ToolError(str(error)) from None
        if not apply:
            return {**result, "applied": False}
        changed = fit_.fitted_material(original, result["values"])
        changes = {"parameters": changed["parameters"]}
        if "mullins" in changed:
            changes["mullins"] = changed["mullins"]
        answer = self.update_command(material, changes)
        return {**result, "applied": True, **answer}

    def check(self):
        self._need_folder()
        self._may_run(self._scripts())
        with contextlib.chdir(self.folder):
            return checks.check(self.document, self.folder)

    def script(self):
        try:
            return codegen(self.document)
        except commands_.ValidationError as error:
            raise ToolError("The project has errors: " + str(error)) from error

    # solve and results

    def solve(self, job=None, report=lambda event: None):
        self._need_folder()
        errors = self.errors()
        if errors:
            raise ToolError("Fix the errors first: " + " ".join(errors))
        self._may_run(self._scripts())
        document = self.document
        jobs = [c["name"] for c in self.commands if c["command"] == "job.add"]
        if not jobs:
            raise ToolError("The project has no job (job.add).")
        if job is not None and job not in jobs:
            raise ToolError(f"No job '{job}'. Jobs: {', '.join(jobs)}.")
        # the warnings of the run, e.g. of a contact between bodies (#462) or of the
        # reversed cells of a cell set (#594)
        warned = []
        # the jobs that did not run, as the chosen job starts from their kept end
        # states (#576)
        kept = []

        def reporter(event):
            if event["event"] == "warning":
                warned.append(event["message"])
            if event["event"] == "start":
                kept.extend(event.get("kept", []))
            report(event)

        with self.lock, contextlib.chdir(self.folder):
            try:
                # a job with the jobs that it starts from (#572, #574)
                chosen = None if job is None else [job]
                results = runner.run(document, reporter, jobs=chosen)
            except Exception as error:
                trace = traceback.format_exc(limit=-6)
                self.solved = None
                raise ToolError(
                    f"The job failed: {type(error).__name__}: {error}\n{trace}"
                ) from error
        self.solved = results
        solved = {
            name: {
                "substeps": r["substeps"],
                "time": round(r["time"], 3),
                **({"curve": _curve(r)} if "x" in r else {}),
                **({"points": r["points"]} if "points" in r else {}),
            }
            for name, r in results.items()
        }
        extra = {"kept": kept} if kept else {}
        extra |= {"warnings": warned} if warned else {}
        return {**solved, **extra}

    def _need_results(self, job):
        if not self.solved:
            raise ToolError("No results: solve the project first.")
        if job not in self.solved:
            raise ToolError(f"No results of job '{job}': {', '.join(self.solved)}.")

    def results(self, job, quantity="stress_mises", substep=None, method="cells"):
        self._need_results(job)
        if quantity not in results_.QUANTITIES:
            raise ToolError(
                f"Unknown quantity '{quantity}': {', '.join(results_.QUANTITIES)}."
            )
        count = results_.substeps(job)
        substep = count - 1 if substep is None else substep
        if not 0 <= substep < count:
            raise ToolError(f"Job '{job}' has the substeps 0 to {count - 1}.")
        try:
            meta, _ = results_.scene(job, substep, quantity, method)
        except ValueError as error:
            raise ToolError(str(error)) from error
        meta = json.loads(meta)
        # the range of all sections; the range of chosen sections is the app's (#377)
        meta.pop("sections", None)
        return {"job": job, "substep": substep, "substeps": count, **meta}

    def export(self, job, file_format, path, substep=None, method="cells", data=None):
        self._need_results(job)
        target = Path(path).expanduser()
        target = target if target.is_absolute() else self._file(path)
        target.parent.mkdir(parents=True, exist_ok=True)
        unknown = set(data or ()) - set(results_.EXPORT_NAMES)
        if unknown:
            raise ToolError(
                f"Unknown data '{min(unknown)}': {', '.join(results_.EXPORT_NAMES)}."
            )
        # the name of the files, also of those in the ZIP archive of an XDMF file
        stem = target.name.removesuffix(".zip").removesuffix(f".{file_format}")
        if file_format == "xdmf" and target.suffix != ".zip":
            # the XDMF file and the HDF5 file of its data next to it (#659)
            files = results_.export_files(job, file_format, substep, method, stem, data)
            for name, content in files.items():
                (target.parent / name).write_bytes(content)
            return {
                "written": str(target.parent / f"{stem}.xdmf"),
                "files": [str(target.parent / name) for name in files],
                "bytes": sum(len(content) for content in files.values()),
            }
        content = results_.export(job, file_format, substep, method, stem, data)
        target.write_bytes(content)
        return {"written": str(target), "bytes": len(content)}


def _curve(result):
    """The curve of a job: the displacements and forces (x, y, z, of a Cartesian
    constraint its directions 1, 2, 3, #421, of a cylindrical constraint r, theta, z,
    #422) per substep."""
    return {"x": result["x"], "y": result["y"]}


def schema(command=None):
    """The commands with their descriptions, or the schema of one command with the
    definitions it references."""
    document = commands_.schema()
    definitions = document["$defs"]

    def resolve(ref):
        return ref.removeprefix("#/$defs/")

    entries = [resolve(r["$ref"]) for r in definitions["Command"]["oneOf"]]
    by_command = {}
    for key in entries:
        node = definitions[key]
        variants = [resolve(v["$ref"]) for v in node.get("oneOf", [])]
        name = (
            node["properties"]["command"]["const"]
            if "properties" in node
            else definitions[variants[0]]["properties"]["command"]["const"]
        )
        by_command[name] = key
    if command is None:
        return {
            "schema_version": SCHEMA_VERSION,
            "commands": [
                {
                    "command": name,
                    "kind": commands_.KINDS.get(name),
                    "description": definitions[key].get("description", ""),
                }
                for name, key in by_command.items()
            ],
            "note": "schema(command) gives the properties of a command.",
        }
    if command not in by_command:
        raise ToolError(f"Unknown command '{command}': {', '.join(by_command)}.")
    # the definition with all definitions it references
    key = by_command[command]
    needed, todo = {}, [key]
    while todo:
        name = todo.pop()
        if name in needed:
            continue
        needed[name] = definitions[name]
        text = json.dumps(definitions[name])
        for part in text.split('"$ref": "#/$defs/')[1:]:
            todo.append(part.split('"', 1)[0])
    return {"$ref": f"#/$defs/{key}", "$defs": needed}


# the tools of the server are its nested functions, each of them small (#313)
def server(session=None):  # noqa: C901
    """The MCP server of a session (a new one by default)."""
    session = session or Session()
    mcp = MCPServer("felupe-studio", instructions=INSTRUCTIONS, version=__version__)

    @mcp.tool(name="schema", description=DESCRIPTIONS["schema"])
    def schema_tool(command: str | None = None) -> dict[str, Any]:
        return schema(command)

    @mcp.tool(description=DESCRIPTIONS["samples"])
    def samples() -> list[dict[str, Any]]:
        return session.samples()

    @mcp.tool()
    def open_sample(sample: str, folder: str) -> dict[str, Any]:
        """Copy a sample (its id) into a new, empty folder and open it as the
        project. Returns the project and its issues."""
        return session.open_sample(sample, folder)

    @mcp.tool()
    def new_project(folder: str, name: str = "model") -> dict[str, Any]:
        """Start an empty project in a folder (created if needed), saved as
        <name>.felupe.json. Mesh files and scripts go into this folder."""
        return session.new_project(folder, name)

    @mcp.tool()
    def open_project(path: str, folder: str | None = None) -> dict[str, Any]:
        """Open a project file (*.felupe.json, its mesh files beside it) or an
        archive (*.felupe.zip, unpacked into a folder, by default beside it)."""
        return session.open_project(path, folder)

    @mcp.tool()
    def save_project(path: str | None = None, archive: bool = False) -> dict[str, Any]:
        """Save the project (by default to its file): a project file, or an archive
        (*.felupe.zip) with its mesh files and scripts. The web app FElupe Studio
        opens both."""
        return session.save_project(path, archive)

    @mcp.tool(description=DESCRIPTIONS["list_commands"])
    def list_commands() -> dict[str, Any]:
        return {"commands": session.commands, **session.summary()}

    @mcp.tool(description=DESCRIPTIONS["add_command"])
    def add_command(
        command: dict[str, Any], before: str | None = None
    ) -> dict[str, Any]:
        return session.add_command(command, before)

    @mcp.tool(description=DESCRIPTIONS["update_command"])
    def update_command(name: str, changes: dict[str, Any]) -> dict[str, Any]:
        return session.update_command(name, changes)

    @mcp.tool(description=DESCRIPTIONS["delete_command"])
    def delete_command(name: str) -> dict[str, Any]:
        return session.delete_command(name)

    @mcp.tool()
    def write_file(name: str, content: str) -> dict[str, Any]:
        """Write a text file into the project folder, e.g. a mesh script (a Python
        script that makes a FElupe mesh `mesh`, or a dict of meshes, with the
        parameters of the model as variables), a material script (a Python script
        that makes a FElupe material `umat`, with the parameters of the model as
        variables, or defines a strain energy function or a strain-based function)
        or a mesh file in a text format."""
        return session.write_file(name, content)

    @mcp.tool()
    def inspect_mesh(
        file: str, item: str | None = None, parameters: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        """The cells, bounds and tags of a mesh file of the project folder, or of
        the mesh of a mesh script (an item of its dict of meshes, with the
        parameters of the model, changed by `parameters`)."""
        return session.inspect_mesh(file, item, parameters)

    @mcp.tool(description=DESCRIPTIONS["inspect_material"])
    def inspect_material(
        material: str, parameters: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        return session.inspect_material(material, parameters)

    @mcp.tool(description=DESCRIPTIONS["material_curves"])
    def material_curves(
        material: str,
        rate: float | None = None,
        amplitude: Literal["constant", "increasing"] | None = None,
        minimum: float | None = None,
        maximum: float | None = None,
    ) -> dict[str, Any]:
        loading = {
            "rate": rate,
            "amplitude": amplitude,
            "minimum": minimum,
            "maximum": maximum,
        }
        return session.material_curves(material, loading)

    @mcp.tool(description=DESCRIPTIONS["inspect_measurement"])
    def inspect_measurement(measurement: str) -> dict[str, Any]:
        return session.inspect_measurement(measurement)

    @mcp.tool(description=DESCRIPTIONS["inspect_table"])
    def inspect_table(step: str) -> dict[str, Any]:
        return session.inspect_table(step)

    @mcp.tool(description=DESCRIPTIONS["fit_material"])
    def fit_material(
        material: str,
        measurements: list[str] | None = None,
        fitted: list[str] | None = None,
        relative: bool = False,
        apply: bool = False,
    ) -> dict[str, Any]:
        return session.fit_material(material, measurements, fitted, relative, apply)

    @mcp.tool(description=DESCRIPTIONS["check"])
    def check() -> dict[str, Any]:
        return session.check()

    @mcp.tool(description=DESCRIPTIONS["script"])
    def script() -> str:
        return session.script()

    @mcp.tool(description=DESCRIPTIONS["solve"])
    async def solve(ctx: Context, job: str | None = None) -> dict[str, Any]:
        state = {"done": 0, "total": None, "jobs": [], "finished": 0}

        def report(event):
            # the converged substeps of all jobs, as the progress of the call
            if event["event"] == "start":
                state["jobs"] = event["jobs"]
                state["total"] = sum(sum(s) for s in event["substeps"].values())
            elif event["event"] == "finished":
                state["finished"] += 1
            elif event["event"] == "converged":
                state["done"] += 1
                job = state["jobs"][min(state["finished"], len(state["jobs"]) - 1)]
                message = f"{job}: {state['done']} of {state['total']} substeps"
                anyio.from_thread.run(
                    ctx.report_progress, state["done"], state["total"], message
                )

        return await anyio.to_thread.run_sync(lambda: session.solve(job, report))

    @mcp.tool(description=DESCRIPTIONS["results"])
    def results(
        job: str,
        quantity: str = "stress_mises",
        substep: int | None = None,
        method: str = "cells",
    ) -> dict[str, Any]:
        return session.results(job, quantity, substep, method)

    @mcp.tool()
    def export(
        job: str,
        format: str,
        path: str,
        substep: int | None = None,
        method: str = "cells",
        data: list[str] | None = None,
    ) -> dict[str, Any]:
        """Export the results of a job: vtu (a substep, counted from 0, the last one by
        default), xdmf (all substeps: the .xdmf file and the .h5 file of its data next
        to it, or both in a ZIP archive for a path ending in .zip) or csv (the curve
        and the control points), to a path (relative to the project folder). The data
        of vtu and xdmf beside the displacements: strain and stress (the principal
        values), mises, plastic, mullins, contact and pressure (all of them that the
        model has by default), strain_tensor (ε, not γ) and stress_tensor."""
        return session.export(job, format, path, substep, method, data)

    # the documentation of a clone of the repository, or of the package (#275)
    def reader(path):
        return lambda: path.read_text(encoding="utf-8")

    for name, title in DOCUMENTS.items():
        path = DOCS / f"{name}.md"
        if path.is_file():
            mcp.resource(
                f"felupe-studio://docs/{name}",
                name=name,
                description=f"{title} of FElupe Studio (Markdown)",
                mime_type="text/markdown",
            )(reader(path))
    return mcp


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="felupe-studio-mcp",
        description="The MCP server of FElupe Studio (stdio).",
    )
    parser.add_argument(
        "--allow-scripts",
        action="store_true",
        help="run the mesh and material scripts of opened projects without asking",
    )
    parser.add_argument("--project", help="a project file to open at the start")
    args = parser.parse_args(argv)
    try:
        _samples()  # a folder of samples that breaks the rules fails at once (#350)
    except ToolError as error:
        parser.exit(2, f"felupe-studio-mcp: {error}\n")
    session = Session(allow_scripts=args.allow_scripts)
    if args.project:
        session.open_project(args.project)
    server(session).run("stdio")


if __name__ == "__main__":
    main()
