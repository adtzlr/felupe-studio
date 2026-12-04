"""The end states of jobs that other jobs start from, kept across the runs of a model
(#576).

*Solve this job* runs a job with the jobs that it starts from (#574). While a later
job is set up, the jobs that it starts from stay the same, and they are often the
expensive part, e.g. an assembly or a load cycle. The runner keeps the lean state
(:func:`felupe_studio._helpers.state_of`) at the end of every job that another job
starts from, by a key of everything that the job depends on (:func:`keys_of`), and a
later run of a chosen job starts from a kept state instead of running the job again.

The states are kept in the Python process that ran the jobs, e.g. the worker of the app:
they are lost when it is restarted (*Cancel*, a reload). The least recently used state
is dropped first if the states need more than :data:`BUDGET` bytes, and a state that
alone needs more is not kept.
"""

import ast
import copy
import hashlib
import json
import types
from collections import OrderedDict
from pathlib import Path
from typing import NamedTuple

import numpy as np
from scipy import sparse

from .commands import file_names, script_names
from .jobs import with_starts

# the memory for the kept states in bytes
BUDGET = 512 * 2**20

# the kept states by their keys, the least recently used first
KEPT = OrderedDict()


class Kept(NamedTuple):
    """A kept state: the copy of the objects of the model (without its steps and
    jobs), the boundaries of the last step for the plugin of the boundaries that steps
    switch on (``BoundarySwitch``, #393; None without the plugin) and its size in
    bytes."""

    state: tuple
    last: frozenset | None
    size: int


def keys_of(commands, names, folder="."):
    """Return the keys of the states at the end of jobs by their names: a hash of the
    commands of the model (all but the steps and the jobs), of the chain of jobs that
    the job starts from (#572) with the steps that they use, and of the files of the
    model. A change of another job or of a step that the chain does not use keeps the
    key. None if a file of the model is missing.

    Examples
    --------
    >>> model = [{"command": "material.add", "name": "rubber", "model": "NeoHooke",
    ...           "parameters": {"mu": 1.0}}]
    >>> jobs = [
    ...     {"command": "step.add", "name": "load"},
    ...     {"command": "step.add", "name": "twist"},
    ...     {"command": "job.add", "name": "cycle", "steps": ["load"]},
    ...     {"command": "job.add", "name": "twist", "steps": ["twist"],
    ...      "start": "cycle"},
    ... ]
    >>> changed = jobs[:1] + [{**jobs[1], "ramp": {"num": 4}}] + jobs[2:]
    >>> before = keys_of(model + jobs, ["cycle", "twist"])
    >>> after = keys_of(model + changed, ["cycle", "twist"])
    >>> before["cycle"] == after["cycle"], before["twist"] == after["twist"]
    (True, False)
    """
    files = {}
    for file in file_names(commands):
        try:
            files[file] = hashlib.sha256((Path(folder) / file).read_bytes()).hexdigest()
        except OSError:
            return dict.fromkeys(names)
    # a script may read the other files of its folder, like the runs of the scripts
    # of meshes (run_script)
    folders = {}
    for file in script_names(commands):
        directory = (Path(folder) / file).resolve().parent
        folders[str(directory)] = [
            (p.name, p.stat().st_size, p.stat().st_mtime_ns)
            for p in sorted(directory.iterdir())
            if p.is_file()
        ]
    model = [c for c in commands if c["command"] not in ("step.add", "job.add")]
    jobs = [c for c in commands if c["command"] == "job.add"]
    keys = {}
    for name in names:
        chain = with_starts(jobs, [name])
        used = {step for job in chain for step in job.get("steps", [])}
        steps = [
            c for c in commands if c["command"] == "step.add" and c["name"] in used
        ]
        text = json.dumps([model, steps, chain, files, folders], sort_keys=True)
        keys[name] = hashlib.sha256(text.encode()).hexdigest()
    return keys


def defined(source):
    """Return the names that a script assigns at its top level, e.g. the steps and the
    jobs of the end of the script of a model.

    Examples
    --------
    >>> sorted(defined("a = 1\\nb, c = 2, 3\\nprint(a)"))
    ['a', 'b', 'c']
    """
    names = set()
    for node in ast.parse(source).body:
        targets = getattr(node, "targets", None) or [getattr(node, "target", None)]
        for target in targets:
            if target is not None:
                names |= {n.id for n in ast.walk(target) if isinstance(n, ast.Name)}
    return names


def size_of(state):
    """Return the size of a state in bytes: of its arrays (also of the sparse
    matrices), without the meshes and the regions that it shares with the model."""
    objects, shared = state
    seen = set(shared)
    stack = list(objects.values())
    atoms = (str, bytes, int, float, complex, bool, type(None), type, types.ModuleType)
    atoms += (types.FunctionType, types.BuiltinFunctionType, types.MethodType)
    size = 0
    while stack:
        value = stack.pop()
        if id(value) in seen or isinstance(value, atoms):
            continue
        seen.add(id(value))
        if isinstance(value, np.ndarray):
            # a view counts as the array that it views, once
            base = value
            while isinstance(base.base, np.ndarray):
                base = base.base
            if base is value or id(base) not in seen:
                seen.add(id(base))
                size += base.nbytes
        elif sparse.issparse(value):
            stack += [getattr(value, a, None) for a in ("data", "indices", "indptr")]
            stack += [getattr(value, a, None) for a in ("row", "col", "offsets")]
        elif isinstance(value, dict):
            stack += value.values()
        elif isinstance(value, (list, tuple, set, frozenset)):
            stack += value
        else:
            stack += getattr(value, "__dict__", {}).values()
            stack += [
                getattr(value, slot, None)
                for cls in type(value).__mro__
                for slot in getattr(cls, "__slots__", ())
                if isinstance(slot, str)
            ]
    return size


def keep(key, state, last=None):
    """Keep the state at the end of a job by its key, and drop the least recently used
    states if the kept states need more than :data:`BUDGET`. Return the size of the
    state in bytes, and whether it is kept: a state that alone needs more is not."""
    KEPT.pop(key, None)
    size = size_of(state)
    if size > BUDGET:
        return size, False
    KEPT[key] = Kept(state, None if last is None else frozenset(last), size)
    while sum(kept.size for kept in KEPT.values()) > BUDGET:
        KEPT.popitem(last=False)
    return size, True


def kept(key):
    """Return the kept state of a key (as recently used), or None."""
    if key is None or key not in KEPT:
        return None
    KEPT.move_to_end(key)
    return KEPT[key]


def forget():
    """Drop all kept states."""
    KEPT.clear()


def renewed(key, kept, namespace):
    """Return a kept state with the meshes and the regions of a new run of the same
    model, those of the names of its namespace, and keep it by its key instead of the
    state with those of the run that made it (if still kept), so that these are not
    kept twice."""
    objects, shared = kept.state
    memo = {}
    for name, value in objects.items():
        new = namespace.get(name)
        if id(value) in shared and type(new) is type(value):
            memo[id(value)] = new
    for ident, value in shared.items():
        memo.setdefault(ident, value)
    shared = {id(value): value for value in memo.values()}
    kept = kept._replace(state=(copy.deepcopy(objects, memo), shared))
    if key in KEPT:
        KEPT[key] = kept
    return kept
