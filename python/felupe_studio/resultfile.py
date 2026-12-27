"""The results of a job read back from a file (#414, ADR 0023): the XDMF time series of
:func:`felupe_studio.results.export`, which the app shows like the results of a run.

The file has the points that the cells use, the cells of the sections and, per
substep (a time of the file), the displacements at the points and the strains, the
stresses and the state variables at the cells, also at the points if they were
exported at the points (#231), and the contact status (#669) and the contact pressure
(#719) at the points of a model with contacts: then every section has its own points,
with its own values at a point of two sections. meshio reads the cells of neighbouring
sections of the same cell type as one block, so the cell data ``Section``, the index of
the section of every cell, tells them apart.

The names of the sections, the units of the model and the node of the model of
every point are the ``Information`` of the export
(:data:`felupe_studio.results.INFORMATION`), which ParaView ignores. With the nodes,
the points of every section are those of the model again, so its scenes are those
of the run. A file without it, e.g. of FElupe Studio 0.10, has the sections
``Section 0``, ``Section 1``, … (the values of ``Section``, as in ParaView), no units
and the points of the file as the nodes.

A file of another writer, e.g. of the ``XDMFWriterPlugin`` of FElupe (#659), may
have neither: every block of cells is a section then, and a file without the point
data ``Displacement`` has no displacements (zero ones for the scenes). Its data may
be kept in HDF5 files next to it (meshio's default), which are read with the file
with h5py, imported only then.

Further point and cell data of a file, e.g. a damage or the ``Logarithmic Strain``
and the ``Deformation Gradient`` of FElupe, are quantities of the file too (#659):
``data:<name>`` of a scalar, else ``data:<name>:<component>``, e.g.
``data:Deformation Gradient:12`` or the magnitude of a vector
``data:Velocity:magnitude`` (see :func:`components`). Their values are those of
the file, at the points or at the cells.
"""

import io
import json
import os
import tempfile
import xml.etree.ElementTree as ET
import zipfile

import numpy as np

from . import results
from .analysis import CELLS_3D

# the kinds of the principal values: the maximum, the middle and the minimum one
PRINCIPAL = ("strain", "stress")

# the names of the point and cell data of a file that are no further data (#659)
KNOWN = ("Displacement", "Section")

# the names of the components of further data by their number of columns (#659)
VOIGT = results.COMPONENTS
VOIGT_2D = ("11", "22", "12")
TENSOR = ("11", "12", "13", "21", "22", "23", "31", "32", "33")
TENSOR_2D = ("11", "12", "21", "22")

# the strain of FElupe in Voigt notation, with the engineering shear strains γ (#720)
ENGINEERING_STRAIN = "data:Logarithmic Strain"


def components(columns, at, planar, kind=None):
    """Return the components of further data of a number of columns (#659): their
    names and columns, None of a scalar or of the magnitude of a vector.

    A scalar has one column, a vector at the points two or three (x, y and its
    magnitude; of a 2D model without z, which meshio pads), as has a vector of a 3D
    model at the cells; three columns at the cells of a 2D model and six columns are
    the Voigt notation of FElupe (11, 22, 33, 12, 23, 13; γ12, … of the strain of
    FElupe, :data:`ENGINEERING_STRAIN`), four and nine columns the tensors of 2D and 3D
    models row by row (11, 12, …), and any other number of columns is given by the index
    of the column.

    Examples
    --------
    >>> components(1, "cell", False)
    [(None, 0)]
    >>> components(3, "point", True)
    [('magnitude', None), ('x', 0), ('y', 1)]
    >>> components(3, "cell", True)
    [('11', 0), ('22', 1), ('12', 2)]
    >>> components(3, "cell", True, "data:Logarithmic Strain")
    [('11', 0), ('22', 1), ('γ12', 2)]
    >>> components(5, "cell", False)[:2]
    [('0', 0), ('1', 1)]
    """
    if columns == 1:
        return [(None, 0)]
    vector = columns == 2 or (columns == 3 and (at == "point" or not planar))
    if vector:
        axes = "xy" if planar or columns == 2 else "xyz"
        return [("magnitude", None)] + [(axis, i) for i, axis in enumerate(axes)]
    names = {3: VOIGT_2D, 4: TENSOR_2D, 6: VOIGT, 9: TENSOR}.get(columns)
    names = names or [str(i) for i in range(columns)]
    if kind == ENGINEERING_STRAIN and names in (VOIGT, VOIGT_2D):
        names = [name if name[0] == name[1] else f"γ{name}" for name in names]
    return [(name, i) for i, name in enumerate(names)]


def data_label(quantity):
    """Return the label of a quantity of further data (#659), e.g. ``Deformation
    Gradient 12`` of ``data:Deformation Gradient:12``.

    Examples
    --------
    >>> data_label("data:Damage")
    'Damage'
    >>> data_label("data:Velocity:magnitude")
    'Velocity (magnitude)'
    """
    name, _, component = quantity.removeprefix("data:").rpartition(":")
    if not name:
        return component
    return f"{name} (magnitude)" if component == "magnitude" else f"{name} {component}"


def load(name, data, files=None):
    """Read the results of an XDMF file and show them instead of the results of the
    last run (:func:`felupe_studio.results.show`).

    Parameters
    ----------
    name : str
        The name of the file; without its extension, the name of the job.
    data : bytes
        The content of the file.
    files : dict of bytes, optional
        The content of the files of its data (HDF5) by their names (#659).

    Returns
    -------
    str
        The JSON text of the description of the results, see
        :attr:`ResultFile.description`.
    """
    file = read(name, data, files)
    results.show(file)
    return json.dumps(file.description)


def read(name, data, files=None):
    """Return the results of an XDMF file (:class:`ResultFile`), of its name, its
    content and the content of the files of its data (HDF5) by their names. The
    file may also be a ZIP archive of the XDMF file and the files of its data, as
    :func:`felupe_studio.results.export` writes it (#659)."""
    import meshio

    files = {os.path.basename(key): value for key, value in (files or {}).items()}
    archive = None
    if zipfile.is_zipfile(io.BytesIO(data)):
        archive, (name, data), members = name, *_unzip(name, data)
        files = {**members, **files}
    try:
        root = ET.fromstring(data)
    except ET.ParseError as error:
        raise ValueError(f"{name} is not an XDMF time series.") from error
    references = _hdf_references(root)
    needed = sorted(set(references.values()))
    missing = [file for file in needed if file not in files]
    if missing:
        raise ValueError(
            f"{name} keeps its data in {_names(missing)}: choose "
            f"{'it' if len(missing) == 1 else 'them'} together with {name}."
        )
    if references:
        try:
            import h5py  # noqa: F401
        except ImportError as error:
            raise ValueError(
                f"{name} keeps its data in {_names(needed)} (HDF5), which "
                "needs the Python package h5py, a dependency of felupe-studio: "
                "pip install h5py."
            ) from error
    # the data files next to the file, which refers to them by their names
    for item, file in references.items():
        item.text = f"{file}:{item.text.strip().split(':', 1)[1]}"

    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, "results.xdmf")
        ET.ElementTree(root).write(path)
        for file in needed:
            with open(os.path.join(folder, file), "wb") as stream:
                stream.write(files[file])
        try:
            with meshio.xdmf.TimeSeriesReader(path) as reader:
                points, blocks = reader.read_points_cells()
                steps = [reader.read_data(k)[1:] for k in range(reader.num_steps)]
                information = _information(reader.domain)
        except (ET.ParseError, meshio.ReadError) as error:
            raise ValueError(f"{name} is not an XDMF time series.") from error
        except (OSError, KeyError) as error:
            raise ValueError(
                f"The data of {name} are not in {_names(needed)}."
            ) from error
    return ResultFile(name, points, blocks, steps, information, file=archive)


def _unzip(name, data):
    """Return the name and the content of the XDMF file of a ZIP archive, and the
    content of its other files by their names."""
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        members = {
            os.path.basename(info.filename): archive.read(info)
            for info in archive.infolist()
            if not info.is_dir()
        }
    xdmf = [member for member in members if member.lower().endswith(".xdmf")]
    if len(xdmf) != 1:
        raise ValueError(
            f"{name} has {len(xdmf) or 'no'} XDMF file{'' if len(xdmf) == 1 else 's'}"
            ", not one."
        )
    return (xdmf[0], members.pop(xdmf[0])), members


def _hdf_references(root):
    """Return the name of the HDF5 file of every data item of a file which keeps its
    data in one, by the data item."""
    return {
        item: os.path.basename(item.text.strip().split(":", 1)[0])
        for item in root.iter("DataItem")
        if item.get("Format") == "HDF" and item.text and ":" in item.text
    }


def _names(names):
    """Return names as text, e.g. ``a.h5 and b.h5``."""
    return " and ".join([", ".join(names[:-1]), names[-1]] if len(names) > 1 else names)


def _information(domain):
    """Return the information of the export of the domain of a file (empty without
    it)."""
    for element in domain.findall("Information"):
        if element.get("Name") == results.INFORMATION:
            return json.loads(element.get("Value", "{}"))
    return {}


def _numeric(values):
    """Whether values are numbers (no text), e.g. further data of a file."""
    return np.issubdtype(np.asarray(values).dtype, np.number)


def _columns(values, kind=None):
    """Return values with a component per column, also of scalars, and of the tensors
    of an export the components of the contours (#720)."""
    values = np.asarray(values)
    if kind in results.TENSORS:
        return results.tensor_components(kind, values)
    return values.reshape(len(values), -1)


def _sections(blocks, index):
    """Return the cell type, the cells and the indices of the cells in the file of
    every section, by the index of the section (the cell data ``Section``)."""
    sections = {}
    offset = 0
    for block in blocks:
        numbers = index[offset : offset + len(block.data)]
        for number in np.unique(numbers):
            if number in sections:
                raise ValueError(f"Section {number} has cells of two cell types.")
            chosen = np.flatnonzero(numbers == number)
            sections[number] = (block.type, block.data[chosen], offset + chosen)
        offset += len(block.data)
    return sections


class ResultFile:
    """The results of a job of an XDMF file: the cells of its sections, and the
    displacements, the strains, the stresses and the state variables of every
    substep. They have the methods of the results of a run that the scenes and the
    ranges take (:func:`felupe_studio.results.show`).

    Parameters
    ----------
    name : str
        The name of the file; without its extension, the name of the job.
    points : ndarray
        The points of the file.
    blocks : list of meshio.CellBlock
        The blocks of cells of the file.
    steps : list of tuple
        The point data and the cell data of every time step of the file.
    information : dict
        The information of the export: the names of the ``sections``, the ``units``
        of the model and the ``nodes`` of the model of the points, if any.
    file : str, optional
        The name of the chosen file, if not the XDMF file: its ZIP archive (#659).
    """

    def __init__(self, name, points, blocks, steps, information, file=None):
        if not steps:
            raise ValueError(f"{name} has no time steps.")
        point_data, cell_data = steps[0]
        if not blocks:
            raise ValueError(f"{name} has no cells.")
        self.name = file or name
        # the name of the chosen file without its extensions, e.g. of a ZIP archive
        # bushing-job.xdmf.zip (#659)
        self.job = os.path.splitext(os.path.basename(self.name).removesuffix(".zip"))[0]
        # the sections of the cell data ``Section``, else a section per block of
        # cells, e.g. of the XDMFWriterPlugin of FElupe (#659)
        if "Section" in cell_data:
            index = np.concatenate(cell_data["Section"]).astype(int)
        else:
            index = np.concatenate(
                [np.full(len(block.data), k) for k, block in enumerate(blocks)]
            )
        sections = _sections(blocks, index)
        names = information.get("sections") or []

        def section(number):
            return names[number] if number < len(names) else f"Section {number}"

        self.sections = [section(number) for number in sorted(sections)]
        self.units = information.get("units")
        # the node of the model of every point of the file: the sections are apart
        # in a file with the values at the points (#414)
        self.nodes = np.asarray(information.get("nodes", np.arange(len(points))))
        if self.nodes.shape != (len(points),):
            raise ValueError(f"{name} has {len(points)} points, not one per node.")
        # the cell type, the cells (of the nodes) and their indices in the file, and
        # the points of the file of every section
        self.blocks = {
            section(number): (cell_type, self.nodes[cells], indices)
            for number, (cell_type, cells, indices) in sections.items()
        }
        self.parts = {
            section(number): np.unique(cells)
            for number, (_, cells, _) in sections.items()
        }
        # a 2D model (#175): 2D cells, the points in the plane z = 0
        self.planar = all(t not in CELLS_3D for t, _, _ in self.blocks.values())
        self.points = self._nodal(points[:, :2] if self.planar else points)
        # without the point data ``Displacement``, the scenes show the undeformed
        # model, but no displacements (#659)
        self.has_displacement = "Displacement" in point_data
        zero = np.zeros((len(points), points.shape[1]))
        self.steps = [self._step(*step, zero) for step in steps]
        self.current = self.steps[-1]
        # the strains and the stresses at the points, if they were exported there
        self.at_points = any(
            kind in results.EXPORT_NAMES and kind not in results.AT_POINTS
            for kind in self.current["points"]
        )
        kinds = {kind for kind in self.current["cells"] if kind in results.EXPORT_NAMES}
        if self.has_displacement:
            kinds.add("displacement")
        # the results of the contacts of a model with contacts
        kinds |= set(results.CONTACT) & set(self.current["points"])
        # the principal values in the plane of a 2D model of FElupe (#659): the
        # maximum and the minimum one, no middle one
        in_plane = {
            kind
            for kind in PRINCIPAL
            if kind in self.current["cells"]
            and self.current["cells"][kind].shape[1] == 2
        }
        self.steps = [self._in_plane(step, in_plane) for step in self.steps]
        self.current = self.steps[-1]
        self.quantities = [
            quantity
            for quantity, (kind, component, _) in results.QUANTITIES.items()
            if kind in kinds
            and not (self.planar and kind == "displacement" and component == 2)
            # the components 23 and 13 of a tensor are zero in 2D
            and not (self.planar and kind in results.TENSORS and component > 3)
            and not (kind in in_plane and component == 1)
        ]
        # the further data of the file (#659): key, kind, component and label, and
        # where the values are
        self.data_quantities = {}
        for at, data in (
            ("point", self.current["points"]),
            ("cell", self.current["cells"]),
        ):
            for kind, values in data.items():
                if kind in results.EXPORT_NAMES:
                    continue
                columns = values.shape[1]
                for component, column in components(columns, at, self.planar, kind):
                    key = kind if component is None else f"{kind}:{component}"
                    self.data_quantities[key] = (kind, column, data_label(key), at)
        self.quantities += list(self.data_quantities)
        if not self.quantities:
            raise ValueError(
                f"{name} has no results: no point data and no cell data of numbers "
                "but 'Section'."
            )

    @staticmethod
    def _step(point_data, cell_data, zero):
        """Return the data of a substep: the displacements (else zero ones), and the
        data of every kind at the points and at the cells of all sections, of
        further data as the kind ``data:<name>`` (#659; of cell data with the name
        of point data ``data:<name> (cells)``)."""
        points = {
            kind: _columns(point_data[name], kind)
            for kind, name in results.EXPORT_NAMES.items()
            if name in point_data
        }
        cells = {
            kind: _columns(np.concatenate(cell_data[name]), kind)
            for kind, name in results.EXPORT_NAMES.items()
            if name in cell_data
        }
        known = (*KNOWN, *results.EXPORT_NAMES.values())
        for name, values in point_data.items():
            if name not in known and _numeric(values):
                points[f"data:{name}"] = _columns(values)
        for name, values in cell_data.items():
            if name not in known and all(_numeric(v) for v in values):
                kind = f"data:{name}" + (" (cells)" if name in point_data else "")
                cells[kind] = _columns(np.concatenate(values))
        return {
            "displacement": point_data.get("Displacement", zero),
            "points": points,
            "cells": cells,
        }

    @staticmethod
    def _in_plane(step, kinds):
        """Return the data of a substep with the two principal values in the plane
        of the kinds as the maximum and the minimum one (the middle one is NaN)."""

        def expand(values):
            middle = np.full((len(values), 1), np.nan)
            return np.hstack([values[:, :1], middle, values[:, 1:]])

        for at in ("points", "cells"):
            for kind in kinds & set(step[at]):
                step[at][kind] = expand(step[at][kind])
        return step

    @property
    def description(self):
        """The name of the ``file`` and of the ``job``, the number of ``substeps``,
        the names of the ``sections``, whether the model is 2D (``planar``), its
        ``units`` (or None) and the ``quantities`` of the file (keys of
        :data:`felupe_studio.results.QUANTITIES`: the displacements, not in z of a
        2D model, if the file has them, and those of its data), also of further data
        of the file (``data:<name>``, ``data:<name>:<component>``, #659)."""
        return {
            "file": self.name,
            "job": self.job,
            "substeps": len(self.steps),
            "sections": self.sections,
            "planar": self.planar,
            "units": self.units,
            "quantities": self.quantities,
        }

    def substeps(self, job):
        """Return the number of substeps of a job: of the job of the file, else 0."""
        return len(self.steps) if job == self.job else 0

    def restore(self, job, substep):
        """Take the data of a substep of the job, counted from 0 (#656)."""
        if job != self.job:
            raise KeyError(f"No results of the job '{job}'.")
        if not 0 <= substep < len(self.steps):
            raise IndexError(f"The job '{job}' has {len(self.steps)} substeps.")
        self.current = self.steps[substep]

    def _nodal(self, values, section=None):
        """Return values of the points of the file at the nodes of the model: of the
        points of a section, or of all points (the same at the points of a node)."""
        part = slice(None) if section is None else self.parts[section]
        result = np.zeros((self.nodes.max(initial=-1) + 1, values.shape[1]))
        result[self.nodes[part]] = values[part]
        return result

    def mesh(self, section):
        """Return the points, the cells and their cell type of a section, of the
        nodes of the model."""
        cell_type, cells, _ = self.blocks[section]
        return self.points, cells, cell_type

    def displacement(self, section):
        """Return the displacements of the nodes of a section of the current
        substep."""
        return self._nodal(self.current["displacement"], section)

    def data(self, kind, section, method="cells"):
        """Return the data of a kind of the current substep: of the cells of a
        section, or at its nodes with another method."""
        at = "cells" if method == "cells" else "points"
        data = self.current[at].get(kind)
        if data is None:
            name = results.EXPORT_NAMES.get(kind, kind.removeprefix("data:"))
            raise KeyError(f"{self.name} has no {name} at the {at} of this substep.")
        if at == "cells":
            return data[self.blocks[section][2]]
        return self._nodal(data, section)

    def method(self, method):
        """Return the method of the values of the strains and the stresses: a
        method at the points takes the point data of the file, as it was exported
        (#231), if it has them; else the values are at the cells."""
        if method not in results.METHODS:
            raise ValueError(
                f"Unknown method '{method}', expected one of {results.METHODS}."
            )
        return method if self.at_points else "cells"

    @staticmethod
    def shift():
        """Whether the values can be given at the points by any method: nothing of a
        file is projected instead of shifted (#231), its values at the points are
        those of the file."""
        return True

    @staticmethod
    def control_points(job, substep):
        """Return the control points of a substep: none, they are not in the
        file."""
        return []
