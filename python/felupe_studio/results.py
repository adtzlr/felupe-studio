"""Results of the jobs of the last run for the viewer of the app.

The runner records the values of all fields of the top-level field container after
every converged substep of a job (:class:`Recorder`). :func:`scene` restores the
fields of a substep (in-place: the fields of the sections share their values with the
top-level field container, see :func:`felupe.field.merge`) and returns the outer
surface of every section with the displacements of its points and the values of a
quantity, like :class:`felupe.ViewSolid` and the plotting backend ``"webgl"`` of
FElupe: the displacements at the points, the principal values and the components of
the logarithmic strain and of the Cauchy stress (and its von Mises equivalent) as the
means of the quadrature points of every cell, or at the points (#231, see
:data:`METHODS`).

The surfaces are triangulated once per section (``triangulate_surface`` of FElupe,
subdivided for quadratic cells) and returned as little-endian bytes, like
:func:`felupe_studio.scene.surface`. :func:`ranges` gives the range of a quantity
of every substep of a job. Both give the ranges also per section, so the app takes
the range of a contour from chosen sections (#377). :func:`export` writes the
results of a job as a VTU file of a substep or as an XDMF time series of all
substeps.

The scenes and the ranges take the meshes and the data of a source: the last run,
or a file of results exported before (#414, :mod:`felupe_studio.resultfile`), which
:func:`show` shows instead of the results of the last run.
"""

import inspect
import io
import json
import os
import tempfile
import xml.etree.ElementTree as ET
import zipfile

import felupe as fem
import numpy as np
from felupe.math import eigvalsh, equivalent_von_mises
from felupe.view._surface import polynomial_order, triangulate_surface

from . import contactpressure, cuts
from .scene import surface_nodes

# the components of a symmetric tensor, in the order of the Voigt notation of FElupe
COMPONENTS = ("11", "22", "33", "12", "23", "13")

# the kinds of the components of the tensors (#720): the kinds of their invariants and
# the factors of the shear components. The logarithmic strain is a tensor of the
# undeformed configuration, along the material axes, with the engineering shear strains
# γ = 2 ε; the Cauchy stress is one of the deformed configuration
TENSORS = {"strain_tensor": ("strain", 2), "stress_tensor": ("stress", 1)}

# the quantities by key: the kind of data, the component (None for the magnitude of
# vectors) and the label of the scalar bar
QUANTITIES = {
    "displacement": ("displacement", None, "Displacement magnitude"),
    "displacement_x": ("displacement", 0, "Displacement x"),
    "displacement_y": ("displacement", 1, "Displacement y"),
    "displacement_z": ("displacement", 2, "Displacement z"),
    "strain_max": ("strain", 0, "Max. principal logarithmic strain"),
    "strain_mid": ("strain", 1, "Mid. principal logarithmic strain"),
    "strain_min": ("strain", 2, "Min. principal logarithmic strain"),
    **{
        f"strain_{name}": (
            "strain_tensor",
            i,
            f"Logarithmic strain {'γ' if i > 2 else ''}{name} (material)",
        )
        for i, name in enumerate(COMPONENTS)
    },
    "stress_max": ("stress", 0, "Max. principal Cauchy stress"),
    "stress_mid": ("stress", 1, "Mid. principal Cauchy stress"),
    "stress_min": ("stress", 2, "Min. principal Cauchy stress"),
    "stress_mises": ("mises", 0, "Von Mises equivalent Cauchy stress"),
    **{
        f"stress_{name}": ("stress_tensor", i, f"Cauchy stress {name}")
        for i, name in enumerate(COMPONENTS)
    },
    "plastic_strain": ("plastic", 0, "Equivalent plastic strain"),
    "mullins_energy": ("mullins", 0, "Max. strain energy density"),
    "contact_status": ("contact", 0, "Contact status"),
    "contact_pressure": ("pressure", 0, "Contact pressure"),
}

# the kinds of data of a model with contacts: the contact status (#669) and the
# contact pressure (#719) of the points
CONTACT = ("contact", "pressure")

# the kinds of data at the points of the model, whatever the method of the strains
# and the stresses: the displacements and the results of the contacts
AT_POINTS = ("displacement", *CONTACT)

# the state variables as quantities, the first one of a material: the equivalent
# plastic strain of an elastic-plastic material (#191) and the maximum strain energy
# density of the load history of the Mullins effect (#346)
STATE_VARIABLES = ("plastic", "mullins")

# the methods of the values of the strains and the stresses (#231): the means of the
# quadrature points of every cell, or at the points: the means of the cells averaged
# at the points, an L2 projection (fem.project) or the values of the quadrature
# points shifted to the points (fem.topoints, of cells whose quadrature points are at
# their points, e.g. linear hexahedrons)
METHODS = ("cells", "mean", "project", "topoints")

# corner points of cell types of regions which are not drawn by their points, e.g.
# the bubble point of the MINI element
CORNERS = {"tetra5": ("tetra", 4), "triangle4": ("triangle", 3)}


def _linear(linear, element):
    """Return the shape functions of a linear cell at the points of a cell."""
    return np.array([linear.function(point) for point in element.points])


# the linear cells (their type, number of points and region) of quadratic triangles
# and tetrahedrons and of the MINI elements, whose values are moved to the corner
# points (#231): their quadrature points are too few for an L2 projection with the
# quadratic shape functions. The other points of quadratic cells get the values of
# the linear shape functions (at their points).
LINEAR = {
    "tetra10": (
        "tetra",
        4,
        fem.RegionTetra,
        _linear(fem.Tetra(), fem.QuadraticTetra()),
    ),
    "triangle6": (
        "triangle",
        3,
        fem.RegionTriangle,
        _linear(fem.Triangle(), fem.QuadraticTriangle()),
    ),
    "tetra5": ("tetra", 4, fem.RegionTetra, None),
    "triangle4": ("triangle", 3, fem.RegionTriangle, None),
}

_state = {"namespace": None, "sections": [], "records": {}, "surfaces": {}}


def reset(namespace, sections, points=(), units=None, mullins=(), contacts=()):
    """Start the results of a run: the namespace of its script, the names of the
    sections and the names of the control points, the units of the model (the
    ``units`` of its settings, #132) for the headers of the exports, the names of
    the sections whose material has the Mullins effect (#346) and the contacts
    between bodies as pairs of the names of their section and their primary section
    (#494): their bodies, the sections that touch another body, have curves."""
    _state.update(
        source=_RUN,
        namespace=namespace,
        sections=list(sections),
        points=list(points),
        bodycontacts=[name for name, *_ in contacts],
        bodies=_bodies(contacts),
        units=units,
        mullins=set(mullins),
        records={},
        statevars={},
        controls={},
        bodyvalues={},
        contactdata={},
        times={},
        contact=None,
        outlines=None,
        ranges={},
        regions={},
        cuts={},
    )
    _state["surfaces"] = {}


def show(source):
    """Show the results of another source instead of those of the last run, e.g. of
    a file (#414, :class:`felupe_studio.resultfile.ResultFile`): its sections, without
    control points. It has the methods of the results of a run that the scenes and
    the ranges take, see :class:`_Run`."""
    reset(None, source.sections)
    _state["source"] = source


def _source():
    """Return the source of the results: the last run, or a file (#414)."""
    return _state.get("source", _RUN)


class Recorder(fem.Plugin):
    """A plugin that records the values of all fields after every substep, the state
    variables of the materials with a load history, e.g. the plastic strains (#191)
    or the maximum strain energy density of the Mullins effect (#346), and the
    displacements and forces of the control points (#101), and the (absolute) time
    of the time step item of a model with a time (#683, ADR 0030)."""

    def __init__(self, job, field):
        self.job = job
        self.field = field
        _state["records"][job] = []
        _state.setdefault("statevars", {})[job] = []
        _state.setdefault("controls", {})[job] = []
        _state.setdefault("bodyvalues", {})[job] = []
        _state.setdefault("contactdata", {})[job] = []
        _state.setdefault("times", {})[job] = []

    def after_substep(self, context, state):
        values = [f.values.copy() for f in self.field.fields]
        _state["records"][self.job].append(values)
        namespace = _state["namespace"]
        solids = [s for s in _state["sections"] if _history(s)]
        _state["statevars"][self.job].append(
            {s: namespace[f"solid_{s}"].results.statevars.copy() for s in solids}
        )
        _state["controls"][self.job].append(_control_values(self.field))
        _state["bodyvalues"][self.job].append(_body_values(self.field))
        # the status and the pressure of the contacts, also of the live results
        data = _contact_data(self.field)
        _state["contactdata"][self.job].append(data)
        _state["contact"] = data
        # the time of the substep: the old time of the time step item after it
        time_step = namespace.get("time_step")
        time = time_step.time_old if isinstance(time_step, fem.TimeStep) else None
        _state["times"][self.job].append(time)


def times(job):
    """Return the (absolute) times of the substeps of a job (#683, ADR 0030), those
    of the time step item of its model, or None: of a model without a time, or of a
    job in which no time passes (its steps have no duration). Like the
    ``XDMFWriterPlugin`` of FElupe, a substep in which no time passes repeats the
    time of the substep before it, e.g. the first substep of a step."""
    values = _state.get("times", {}).get(job)
    if not values or any(t is None for t in values):
        return None
    values = [float(t) for t in values]
    return values if values[-1] > values[0] else None


# the materials of the mixed fields of a solid body, which wrap the material of a
# section and pass its state variables through (#420)
WRAPPERS = (fem.NearlyIncompressible, fem.ThreeFieldVariation)


def _material(section):
    """Return the material of the solid body of a section, also inside
    ``fem.NearlyIncompressible`` or ``fem.ThreeFieldVariation`` of mixed fields
    (#420), whose state variables are those of the material."""
    umat = getattr(_state["namespace"][f"solid_{section}"], "umat", None)
    return umat.material if isinstance(umat, WRAPPERS) else umat


def _history(section):
    """True if the material of a section has a load history: state variables of its
    own, e.g. the plastic strains of an elastic-plastic material (#191, see
    :func:`_plastic`) or the maximum strain energy density of the Mullins effect
    (#346), also in a ``fem.CompositeMaterial`` with a ``fem.Volumetric`` or in a
    nearly incompressible solid body. The stress of a restored substep needs them.
    ``fem.MaterialStrain`` keeps the strain and the stress of the last substep with
    them, which only ``fem.linear_elastic`` does not need: another strain-based
    function, e.g. of a file (#425), may depend on them."""
    umat = _material(section)
    if isinstance(umat, fem.MaterialStrain):
        return umat.nstatevars > 0 or _function(umat) is not fem.linear_elastic
    statevars = _state["namespace"][f"solid_{section}"].results.statevars
    return statevars is not None and len(statevars) > 0


def _function(umat):
    """The function of a strain-based material, e.g. ``fem.linear_elastic``."""
    return inspect.unwrap(umat.material)


def _plastic(section):
    """True if the material of a section is elastic-plastic (#191): of
    ``fem.linear_elastic_plastic_isotropic_hardening``, whose first state variable is
    the equivalent plastic strain, also in the three-field variation (#420). The
    state variables of another strain-based function, e.g. of a file (#425), are no
    quantity."""
    umat = _material(section)
    return (
        isinstance(umat, fem.MaterialStrain)
        and _function(umat) is fem.linear_elastic_plastic_isotropic_hardening
    )


def _mullins(section):
    """True if the material of a section has the Mullins effect (#346): its first
    state variable is the maximum strain energy density of the load history, also in
    a ``fem.CompositeMaterial`` with a ``fem.Volumetric`` after it or in a nearly
    incompressible solid body."""
    return section in _state.get("mullins", ())


def _has(kind, section):
    """True if the material of a section has a state variable as a quantity."""
    return _plastic(section) if kind == "plastic" else _mullins(section)


# the items of the steps whose forces act on the control points: the multi-point
# constraints and the contacts with rigid surfaces (#220)
CONSTRAINTS = (
    fem.MultiPointConstraint,
    fem.ContactRigidPlane,
    fem.ContactRigidCylinder,
)


def _constraints():
    """Return the multi-point constraints and the contacts of the namespace of the
    run."""
    namespace = _state["namespace"]
    return [v for v in namespace.values() if isinstance(v, CONSTRAINTS)]


def _forces(item, field):
    """Return the forces of an item at the points of the model, or None without a
    force: of an item that is None or not evaluated."""
    vector = getattr(getattr(item, "results", None), "force", None)
    if vector is None:
        return None
    vector = vector.toarray() if hasattr(vector, "toarray") else np.asarray(vector)
    return np.split(vector.ravel(), field.offsets)[0].reshape(-1, field[0].dim)


def _control_values(field):
    """Return the displacement and the force of every control point: the force of
    the constraints at the point after a converged substep (the reaction force of a
    boundary, or the force of a load at the point); of a rotation point, the
    rotation and the moment, and the orientation of the rigid surface that it turns:
    its rotation vector, which is not the rotation if the axis varies."""
    namespace = _state["namespace"]
    names = _state.get("points", [])
    if not names:
        return []
    dim = field[0].dim
    forces = np.zeros((len(field[0].values), dim))
    for constraint in _constraints():
        values = _forces(constraint, field)
        if values is not None:
            forces += values
    rotations = _rotation_points() if dim == 2 else set()
    orientations = _orientations()
    result = []
    for name in names:
        index = np.flatnonzero(namespace[name])[0]
        displacement, force = field[0].values[index], forces[index]
        value = {
            "displacement": _in_3d(displacement, name in rotations).tolist(),
            "force": _in_3d(force, name in rotations).tolist(),
        }
        if index in orientations:
            value["orientation"] = orientations[index]
        result.append(value)
    return result


def _bodies(contacts):
    """Return the names of the bodies of the contacts between bodies (#494), in the
    order of their contacts: the sections that touch another section. A section that
    touches itself only has no resultant contact force."""
    names = []
    for _, section, primary in contacts:
        for name in (section, primary) if section != primary else ():
            if name not in names:
                names.append(name)
    return names


def _body_values(field):
    """Return the mean displacement and the resultant contact force of every body of
    the contacts between bodies (#494): the mean of the displacements of the points
    of the body, and the sum of the contact forces at them, from all its contacts. It
    is the force of the contact like those of the control points: of the sign of the
    displacement of a body that is pressed. The forces of the two bodies of a contact
    are equal and opposite, and their sum is zero."""
    namespace = _state["namespace"]
    names = _state.get("bodies", [])
    if not names:
        return []
    dim = field[0].dim
    forces = np.zeros((len(field[0].values), dim))
    for name in _state.get("bodycontacts", []):
        values = _forces(namespace.get(name), field)
        if values is not None:
            forces += values
    result = []
    for name in names:
        # the cells of the section index the merged points of the model, without
        # the bubble points of the MINI element (amplitudes, FElupe 12.7)
        region = namespace[f"solid_{name}"].field[0].region
        corners = getattr(region.element, "geometry_points", slice(None))
        points = np.unique(region.mesh.cells[:, corners])
        result.append(
            {
                "displacement": _in_3d(field[0].values[points].mean(axis=0)).tolist(),
                "force": _in_3d(forces[points].sum(axis=0)).tolist(),
            }
        )
    return result


# the contacts with rigid surfaces (#220), which have results at the points (#669)
RIGID_CONTACTS = (fem.ContactRigidPlane, fem.ContactRigidCylinder)

# the relative tolerance of a contact force at a point to the largest one of all
# points, above which the point is in contact (#669)
CONTACT_TOLERANCE = 1e-8


def _contacts():
    """Return the contacts of the namespace of the run (#669): the contacts between
    bodies (felupe-contact, #462) and the contacts with rigid surfaces (#220)."""
    namespace = _state["namespace"]
    bodies = [namespace.get(name) for name in _state.get("bodycontacts", [])]
    rigid = [v for v in namespace.values() if isinstance(v, RIGID_CONTACTS)]
    return [c for c in bodies if c is not None] + rigid


def has_contact():
    """True if the model of the run has contacts, and so results of them."""
    return _state.get("namespace") is not None and bool(_contacts())


def _contact_data(field):
    """Return the results of the contacts at the points of the model by their kinds
    (:data:`CONTACT`), or None without contacts."""
    contacts = _contacts()
    if not contacts:
        return None
    forces = [_forces(contact, field) for contact in contacts]
    forces = [values for values in forces if values is not None]
    return {
        "contact": _contact_status(field, forces),
        "pressure": _contact_pressure(field, forces),
    }


def _contact_status(field, forces):
    """Return the contact status of the points of the model (#669): 1 at a point with
    a contact force of any contact (a contact between bodies or with a rigid surface),
    else 0. The contacts are merged: a point is in contact if it is in contact in one
    of them or more. A contact force counts above a tolerance relative to the largest
    one of all points (:data:`CONTACT_TOLERANCE`, of round-off)."""
    magnitudes = np.zeros(len(field[0].values))
    for values in forces:
        magnitudes += np.linalg.norm(values, axis=1)
    largest = magnitudes.max(initial=0.0)
    if not largest > 0:
        return np.zeros(len(magnitudes), dtype=np.uint8)
    return (magnitudes > CONTACT_TOLERANCE * largest).astype(np.uint8)


def _contact_pressure(field, forces):
    """Return the contact pressure of the points of the model (#719), the largest one
    of the contacts, see :mod:`felupe_studio.contactpressure`, in single precision like
    the values of a scene."""
    if _state.get("outlines") is None:
        namespace = _state["namespace"]
        _state["outlines"] = [
            contactpressure.Surface(namespace[f"field_{section}"][0])
            for section in _state["sections"]
        ]
    x = field.region.mesh.points + field[0].values
    result = np.zeros(len(x), dtype=np.float32)
    for values in forces:
        values = contactpressure.pressure(values, x, _state["outlines"])
        np.maximum(result, values, out=result)
    return result


def _in_3d(vector, rotation=False):
    """Return a vector of a point of a 2D model (#175) with three components: z is 0,
    and of a rotation point the first component is the rotation (or the moment)
    about z."""
    vector = np.asarray(vector, dtype=float)
    if len(vector) == 3:
        return vector
    return np.array([0, 0, vector[0]]) if rotation else np.append(vector, 0)


def _orientations():
    """Return the rotation vectors of the rigid surfaces by the indices of their
    rotation points."""
    from scipy.spatial.transform import Rotation

    return {
        contact.rotationpoint: Rotation.from_matrix(contact.results.rotation)
        .as_rotvec()
        .tolist()
        for contact in _constraints()
        if isinstance(contact, RIGID_CONTACTS) and contact.rotationpoint is not None
    }


def _rotation_points():
    """Return the names of the control points that are rotation points."""
    namespace = _state["namespace"]
    indices = {
        c.rotationpoint
        for c in _constraints()
        if getattr(c, "rotationpoint", None) is not None
    }
    return {
        name
        for name in _state.get("points", [])
        if np.flatnonzero(namespace[name])[0] in indices
    }


def substeps(job):
    """Return the number of recorded substeps of a job."""
    return len(_state["records"].get(job, []))


def _cells(section):
    """Return the cell type and the cells of a section, without the bubble points of
    the MINI element. The cells refer to the merged points."""
    mesh = _state["namespace"][f"field_{section}"][0].region.mesh
    cell_type, corners = CORNERS.get(mesh.cell_type, (mesh.cell_type, None))
    return cell_type, mesh.cells[:, :corners] if corners else mesh.cells


def _surface(section):
    """Return the triangulated surface of the cells of a section (cached), with the
    mesh of the cells to draw (all points, the cells without the bubble points of
    the MINI element) and its polynomial order."""
    if section not in _state["surfaces"]:
        mesh = fem.Mesh(*_source().mesh(section))
        order = polynomial_order(mesh)
        surface = triangulate_surface(mesh, subdivisions=order)
        _state["surfaces"][section] = (surface, mesh, order)
    return _state["surfaces"][section]


def _drawn(section, plane=None):
    """Return the surface of a section to draw: its outer surface, or clipped at the
    plane of a cut with its cut face (#395). The geometry of a cut is kept per section
    until the next cut or run, so a new substep needs only the interpolation."""
    surface, mesh, order = _surface(section)
    if plane is None:
        return surface
    cached = _state.setdefault("cuts", {}).get(section)
    if cached is None or cached[0] != plane:
        result = cuts.cut(
            surface, mesh.points, mesh.cells, mesh.cell_type, plane, order
        )
        _state["cuts"][section] = cached = (plane, result)
    return cached[1]


def _3d(array):
    """Return points or vectors with three components: those of a 2D model (#175)
    in the plane z = 0."""
    array = np.asarray(array)
    return np.pad(array, [(0, 0)] * (array.ndim - 1) + [(0, 3 - array.shape[-1])])


def _restore(job, substep):
    """Write the values of the fields of a substep of a job back into the fields,
    in-place (shared with the fields of the sections)."""
    records = _state["records"].get(job)
    if not records:
        raise KeyError(f"No results of the job '{job}'.")
    if not 0 <= substep < len(records):
        raise IndexError(f"The job '{job}' has {len(records)} substeps.")
    field = _state["namespace"]["field"]
    for f, values in zip(field.fields, records[substep], strict=True):
        f.values[:] = values
    # the state variables of the substep (#191, #346): with them, the stress of an
    # elastic-plastic material or of the Mullins effect is the one of the substep (no
    # strain increment, the same maximum strain energy density)
    statevars = _state.get("statevars", {}).get(job, [])
    if len(statevars) > substep:
        for section, values in statevars[substep].items():
            solid = _state["namespace"][f"solid_{section}"]
            solid.results.statevars = values.copy()
    # the results of the contacts of the substep
    data = _state.get("contactdata", {}).get(job, [])
    _state["contact"] = data[substep] if len(data) > substep else None


def _cauchy_stress(solid, field):
    """Return the Cauchy stress of a solid body at the current values of its field. A
    nearly incompressible solid body (``fem.SolidBodyNearlyIncompressible``, #226)
    keeps the pressure and the volume ratio of its cells as a state, which an
    evaluation updates by a linearization at the previous one, e.g. of another
    substep: the first evaluation takes over the deformation, the second one has the
    exact volume ratio v/V of the cells, and the third one the exact pressure U'(v/V),
    since FElupe 12.1.2 linearizes the pressure at the volume ratio before, too
    (adtzlr/felupe#1306). So the stress of a substep does not depend on the substep
    shown before, also for a volumetric part with a non-linear U'(J)."""
    if isinstance(solid, fem.SolidBodyNearlyIncompressible):
        solid.evaluate.cauchy_stress(field)
        solid.evaluate.cauchy_stress(field)
    return solid.evaluate.cauchy_stress(field)


def _point_region(section):
    """Return the region to move the values of the quadrature points of a section to
    its points (cached, #231) and the shape functions of its linear cells at the
    points of its cells (or None).

    The region is the one of the displacement field, or of its linear cells for
    quadratic triangles and tetrahedrons and for the MINI elements (with the same
    quadrature points)."""
    regions = _state.setdefault("regions", {})
    if section not in regions:
        region = _state["namespace"][f"field_{section}"][0].region
        mesh = region.mesh
        functions = None
        if mesh.cell_type in LINEAR:
            cell_type, corners, Region, functions = LINEAR[mesh.cell_type]
            linear = fem.Mesh(mesh.points, mesh.cells[:, :corners], cell_type)
            # without the check of the volumes of a section without volume (#429)
            region = Region(
                linear,
                quadrature=region.quadrature,
                check_volumes=region.check_volumes,
            )
        regions[section] = region, functions
    return regions[section]


def _solve(matrix, rhs):
    """Solve the system of an L2 projection (#231) by the conjugate gradient method
    with a Jacobi preconditioner, one column of the right-hand sides after the other:
    the matrix is a mass matrix (symmetric and positive definite), faster than with a
    sparse direct solver for large meshes."""
    from scipy.sparse import diags
    from scipy.sparse.linalg import cg, spsolve

    preconditioner = diags(1 / matrix.diagonal())
    x = np.empty(rhs.shape)
    for j, b in enumerate(rhs.T):
        x[:, j], info = cg(matrix, b, rtol=1e-10, atol=0.0, M=preconditioner)
        if info != 0:
            x[:, j] = spsolve(matrix.tocsc(), b)
    return x


def method_of(method):
    """Return the method of the values of the strains and the stresses of the
    sections (#231): ``"project"`` instead of ``"topoints"`` if the quadrature points
    of the cells of a section are not at their points."""
    if method not in METHODS:
        raise ValueError(f"Unknown method '{method}', expected one of {METHODS}.")
    if method == "topoints" and not shift():
        return "project"
    return method


def shift():
    """Return whether the values of the quadrature points of all sections can be
    shifted to their points (``fem.topoints``, #231): their quadrature points are at
    their points (Gauss-Legendre, as many quadrature points as points)."""
    namespace = _state["namespace"]
    for section in _state["sections"]:
        region = namespace[f"field_{section}"][0].region
        quadrature = region.quadrature
        if not isinstance(quadrature, fem.GaussLegendre):
            return False
        if quadrature.npoints != region.mesh.cells.shape[1]:
            return False
    return True


def _quadrature_data(kind, section):
    """Return the strains, the stresses or a state variable of a section of the
    current values of the fields at the quadrature points: the components (the
    principal values, or the von Mises equivalent), the quadrature points and the
    cells as axes."""
    namespace = _state["namespace"]
    field = namespace[f"field_{section}"]
    if kind == "strain":
        return _strain(field, tensor=False)
    if kind in STATE_VARIABLES:
        # the first state variable of the material: the equivalent plastic strain
        # (#191) or the maximum strain energy density of the Mullins effect (#346),
        # zero in sections of other materials
        if _has(kind, section):
            return namespace[f"solid_{section}"].results.statevars[:1]
        region = field[0].region
        return np.zeros((1, region.quadrature.npoints, region.mesh.ncells))
    return _invariants(kind, _quadrature_tensor(kind, section))


def _quadrature_tensor(kind, section):
    """Return the logarithmic strain or the Cauchy stress tensor of a section at the
    quadrature points of the current values of the fields."""
    namespace = _state["namespace"]
    field = namespace[f"field_{section}"]
    if kind == "strain":
        return _strain(field, tensor=True)
    return _cauchy_stress(namespace[f"solid_{section}"], field)


def _strain(field, tensor):
    """Return the logarithmic strain tensors or their principal values of a field
    container, like ``field.evaluate.strain()``, NaN where the deformation gradient
    is not finite, e.g. of a section without volume (#429): the eigenvalues of FElupe
    do not converge for NaN."""
    F = fem.math.deformation_gradient(field)
    C = fem.math.dot(fem.math.transpose(F), F)
    finite = np.isfinite(C).all(axis=(0, 1))
    if finite.all():
        return fem.math.strain(field, C=C, tensor=tensor)
    shape = C.shape if tensor else C.shape[1:]
    values = np.full(shape, np.nan)
    values[..., finite] = fem.math.strain(field, C=C[:, :, finite], tensor=tensor)
    return values


def _invariants(kind, tensor):
    """Return the von Mises equivalent or the principal values of tensors (with the
    two axes of a tensor first). The principal values of a tensor that is not finite
    are NaN, e.g. of a section without volume (#429), whose strains and stresses are
    NaN."""
    if kind == "mises":
        return equivalent_von_mises(tensor)[None]
    finite = np.isfinite(tensor).all(axis=(0, 1))
    if finite.all():
        return eigvalsh(tensor)
    values = np.full((len(tensor), *tensor.shape[2:]), np.nan)
    values[:, finite] = eigvalsh(tensor[:, :, finite])
    return values


# the indices of the components of a symmetric tensor (COMPONENTS)
UPPER = tuple(np.array([["123".index(axis) for axis in c] for c in COMPONENTS]).T)


def _tensor_data(kind, section, method):
    """Return the components (:data:`COMPONENTS`) of the strain or the stress tensor
    of a section at its cells or at its points, one per column."""
    return _at(_quadrature_tensor(kind, section)[UPPER], section, method)


def _point_data(kind, section, method):
    """Return the strains, the stresses or a state variable of a section at its
    points (#231): the tensors are moved to the points, then their invariants
    are evaluated there (#274), so the von Mises stress is never negative and the
    principal values are those of the tensor at a point. The invariants of the
    quadrature points would overshoot and undershoot by a projection, e.g. a negative
    von Mises stress next to a soft region. A state variable, the equivalent plastic
    strain or the maximum strain energy density, is moved itself and clipped at
    zero."""
    if kind in STATE_VARIABLES:
        return np.maximum(_reduce(_quadrature_data(kind, section), section, method), 0)
    data = _tensor_data(kind, section, method)
    tensors = np.empty((3, 3, len(data)))
    tensors[UPPER] = tensors[UPPER[::-1]] = data.T
    return -np.sort(-_invariants(kind, tensors).T, axis=1)


def _reduce(values, section, method):
    """Return the values of the quadrature points of a section at its cells (their
    means) or at its points (#231), with a component per column, the principal values
    from the largest to the smallest one."""
    return -np.sort(-_at(values, section, method), axis=1)


def _at(values, section, method):
    """Return the values of the quadrature points of a section at its cells (their
    means) or at its points (#231), with a component per column."""
    if method == "cells":
        data = values.mean(-2).T
    else:
        region, functions = _point_region(section)
        if method == "project":
            data = fem.project(values, region, solver=_solve)
        else:
            # (the points without cells of the region divide by zero, unused)
            with np.errstate(divide="ignore", invalid="ignore"):
                data = fem.topoints(values, region, mean=method == "mean")
        data = data.reshape(len(data), -1)
        if functions is not None:
            # the points of quadratic cells: interpolated linearly between corners
            cells = region.mesh.cells
            full = _state["namespace"][f"field_{section}"][0].region.mesh.cells
            data[full] = np.einsum("ij,cjk->cik", functions, data[cells])
    return data


def _shear(kind):
    """Return the factors of the components of a kind of :data:`TENSORS`."""
    return [1, 1, 1, *[TENSORS[kind][1]] * 3]


def tensor_components(kind, tensors):
    """Return the components (:data:`COMPONENTS`) of a kind of :data:`TENSORS` from
    the tensors of an export, with the nine components of a tensor per row."""
    return tensors.reshape(-1, 3, 3)[:, *UPPER] * _shear(kind)


def _export_values(kind, section, method):
    """Return the values of a kind for an export: those of the contours, of the
    tensors the nine components row by row, so that ParaView evaluates the invariants
    of a tensor (with the strain ε, not the engineering shear strain γ)."""
    if kind not in TENSORS:
        return _data(kind, section, method)
    data = _tensor_data(TENSORS[kind][0], section, method)
    tensors = np.empty((len(data), 3, 3))
    tensors[:, *UPPER] = tensors[:, *UPPER[::-1]] = data
    return tensors.reshape(-1, 9)


def _data(kind, section, method="cells"):
    """Return the data of a section of the current values of the fields: at the
    points (displacements, or strains and stresses of a point method, #231) or at the
    cells (the means of the quadrature points)."""
    if kind == "displacement":
        return _state["namespace"][f"field_{section}"][0].values
    if kind in CONTACT:
        # of all points of the model
        if _state.get("contact") is None:
            raise KeyError("The model has no contacts, and so no results of them.")
        return _state["contact"][kind].astype(float)[:, None]
    if kind in TENSORS:
        return _tensor_data(TENSORS[kind][0], section, method) * _shear(kind)
    if method != "cells":
        return _point_data(kind, section, method)
    return _reduce(_quadrature_data(kind, section), section, method)


def _values(section, kind, component, method="cells", surfaces=None):
    """Return the data of a quantity of a section of the current values of the
    fields (at the points of the cells or at the cells), and its values and the
    displacements at the points of surfaces: by default of the outer surface, e.g.
    also of a cut (#395)."""
    surface, mesh, _ = _surface(section)
    surfaces = surfaces or [surface]
    u = _3d(_source().displacement(section))
    displacements = [s.interpolate(u) for s in surfaces]
    if kind == "displacement":
        # the values at the points of the cells (not of bubbles) and the surface
        used = u[np.unique(mesh.cells)]
        if component is None:
            return np.linalg.norm(used, axis=1), [
                (np.linalg.norm(d, axis=1), d) for d in displacements
            ]
        return used[:, component], [(d[:, component], d) for d in displacements]
    values = _source().data(kind, section, method)
    # the magnitude of a vector of further data of a file (#659)
    data = np.linalg.norm(values, axis=1) if component is None else values[:, component]
    if method == "cells":
        return data, [
            (data[s.owners], d) for s, d in zip(surfaces, displacements, strict=True)
        ]
    return data[np.unique(mesh.cells)], [
        (s.interpolate(data), d) for s, d in zip(surfaces, displacements, strict=True)
    ]


def _extend(bounds, *arrays):
    """Return the bounds (low, high) extended by the finite values of arrays."""
    low, high = bounds
    finite = np.concatenate([np.ravel(a) for a in arrays])
    finite = finite[np.isfinite(finite)]
    if finite.size:
        low, high = min(low, finite.min()), max(high, finite.max())
    return low, high


def _range(bounds):
    """The bounds as ``[low, high]``, or ``None`` without finite values."""
    low, high = bounds
    return [float(low), float(high)] if low <= high else None


def _union(ranges):
    """The range of ranges (``None`` without any)."""
    ranges = [r for r in ranges if r is not None]
    if not ranges:
        return None
    return [min(r[0] for r in ranges), max(r[1] for r in ranges)]


def _quantity(quantity, method):
    """Return the kind, the component and the label of a quantity, and the method of
    its values (the methods of strains and stresses, see :func:`method_of`; at the
    cells for the displacements). A quantity of further data of a file (#659), see
    :mod:`felupe_studio.resultfile`, has the values of the file: at the cells or at
    the points, whatever the method."""
    source = _source()
    further = getattr(source, "data_quantities", {}).get(quantity)
    if further is not None:
        kind, component, label, at = further
        return kind, component, label, "cells" if at == "cell" else "mean"
    kind, component, label = QUANTITIES[quantity]
    if kind in CONTACT:
        # the results of the contacts are at the points, whatever the method
        return kind, component, label, "points"
    return kind, component, label, source.method(method)


def ranges(job, quantity, method="cells"):
    """Return the ranges of a quantity of all substeps of a job, for a range of the
    contour over all substeps (#139), with the values of the strains and the
    stresses of a method of :data:`METHODS` (#231). The ranges are kept until the
    next run.

    Returns
    -------
    str
        The JSON text of the ``range`` of all sections, a list of ``[low, high]``
        per substep (``null`` without finite values) like the ``range`` of
        :func:`scene`, and of the ranges of every section (``sections``, by name),
        lists like it, for the range of chosen sections (#377).
    """
    kind, component, _, method = _quantity(quantity, method)
    source = _source()
    method = method if kind != "displacement" else "cells"
    key = (job, quantity, method)
    cache = _state.setdefault("ranges", {})
    if key not in cache:
        count = source.substeps(job)
        sections = {section: [] for section in _state["sections"]}
        for substep in range(count):
            source.restore(job, substep)
            for section, result in sections.items():
                data, [(values, _)] = _values(section, kind, component, method)
                result.append(_range(_extend((np.inf, -np.inf), data, values)))
        # all sections: the union of the sections of every substep
        cache[key] = {
            "range": [_union(r[i] for r in sections.values()) for i in range(count)],
            "sections": sections,
        }
    return json.dumps(cache[key])


def _bytes(array, dtype):
    return np.ascontiguousarray(array, dtype=dtype).tobytes()


def scene(job, substep, quantity, method="cells", cut=None):
    """Return the result of a substep of a job for the viewer.

    Parameters
    ----------
    job : str
        The name of the job.
    substep : int
        The substep, counted from 0 over all steps of the job (#656).
    quantity : str
        A key of :data:`QUANTITIES`, or of further data of a file (#659).
    method : str, optional
        The method of the values of the strains and the stresses, one of
        :data:`METHODS` (#231): ``"cells"`` (the means of the quadrature points of
        every cell, the default) or at the points: ``"mean"`` (the means of the cells
        averaged at the points), ``"project"`` (an L2 projection, ``fem.project``)
        or ``"topoints"`` (the values of the quadrature points shifted to the points,
        ``fem.topoints``; projected instead if the quadrature points of the cells of
        a section are not at their points, see :func:`method_of`). The values at the
        points are per section, discontinuous between sections.
    cut : dict or None, optional
        The ``axis``, the coordinate ``value`` and the hidden ``half`` of a cut of
        the view (default is None, see :func:`felupe_studio.cuts.plane`, #395): the
        surfaces are clipped at the plane through the undeformed model and closed by
        their cut faces, with the values inside. The ranges and the extremes stay
        those of the sections.

    Returns
    -------
    tuple of str and list of dict
        The JSON text of the label, of where the values are given (``"point"`` or
        ``"cell"``), of the ``method`` of the values of strains and stresses (see
        :func:`method_of`, not of displacements), of whether their values can be
        shifted to the points (``shift``, see :func:`shift`), of their ``range``
        over all cells of all sections (``None`` without finite values), of the
        ``extremes`` (``min`` and ``max`` with their ``value``, ``section``, ``at``,
        ``index`` of the node or the cell, whether it is at the ``surface``, its
        ``position`` and ``displacement``; ``None`` without finite values), of the
        ``range`` and the ``extremes`` of every section (``sections``, by name, for
        the range of chosen sections, #377), of the control ``points``
        (``name``, ``position`` and ``displacement``) and of the ``cut`` (if any),
        and the surface of every section: its ``name``, ``positions`` (three
        coordinates per point of the surface), ``displacement`` (three components
        per point), ``triangles``, ``faces`` (to shade the faces of linear cells
        flat; ``None`` for curved faces), ``edges``, ``values``, ``owners`` (the
        cell of the section of every triangle) and ``nodes`` (the point of the mesh
        of every point of the surface, -1 inside a subdivided face and on the cut
        face) as bytes. With a cut, a surface has the number of the
        triangles of the clipped outer surface (``outer``, those of the cut face
        follow) and the ``positions`` and the ``displacement`` of the nodes of the
        whole outer surface (``uncut``, as bytes).
    """
    _source().restore(job, substep)
    return current_scene(job, substep, quantity, method, cut)


def current_scene(job, substep, quantity, method="cells", cut=None):
    """Return the result of the current fields for the viewer, like :func:`scene`
    without restoring a substep: e.g. the live results of a running job after a
    converged substep (#207), whose fields are current."""
    source = _source()
    kind, component, label, method = _quantity(quantity, method)
    further = kind.startswith("data:")
    at = "point" if kind in AT_POINTS or method != "cells" else "cell"
    surfaces = []
    # the ranges and the extremes of every section (#377)
    sections = {}
    plane = cuts.plane(cut)
    for section in _state["sections"]:
        surface, mesh, order = _surface(section)
        # the range of the outer surface, also of a cut (#395)
        drawn = _drawn(section, plane)
        shown = [surface] if drawn is surface else [surface, drawn]
        data, on = _values(section, kind, component, method, shown)
        sections[section] = {
            "range": _range(_extend((np.inf, -np.inf), data, on[0][0])),
            "extremes": _extremes(section, at, data) or None,
        }
        values, displacement = on[-1]
        result = {
            "name": section,
            "positions": _bytes(_3d(drawn.interpolate(mesh.points)), "<f4"),
            "displacement": _bytes(displacement, "<f4"),
            "triangles": _bytes(drawn.triangles, "<u4"),
            "faces": _bytes(drawn.faces, "<u4") if order == 1 else None,
            "edges": _bytes(drawn.edges, "<u4"),
            "values": _bytes(values, "<f4"),
            "owners": _bytes(drawn.owners, "<u4"),
            "nodes": _bytes(surface_nodes(drawn), "<i4"),
        }
        if drawn is not surface:
            # the triangles of the clipped outer surface, then the cut face, and the
            # nodes of the whole outer surface, e.g. for the point sets of the
            # constraints and the rigid surfaces of the view (#395)
            nodes = surface_nodes(surface) >= 0
            result["outer"] = drawn.outer
            result["uncut"] = {
                "positions": _bytes(
                    _3d(surface.interpolate(mesh.points))[nodes], "<f4"
                ),
                "displacement": _bytes(on[0][1][nodes], "<f4"),
            }
        surfaces.append(result)

    meta = {
        "label": label,
        "at": at,
        # (the values of further data of a file are those of the file, #659)
        **({"method": method} if kind not in AT_POINTS and not further else {}),
        "shift": source.shift(),
        "range": _union(s["range"] for s in sections.values()),
        "extremes": _combined_extremes(sections.values()),
        "sections": sections,
        "points": source.control_points(job, substep),
        # the cut of the scene (#395), e.g. for the markers of the view
        **({"cut": cut} if plane is not None else {}),
    }
    return json.dumps(meta), surfaces


def _combined_extremes(sections):
    """Return the minimum and the maximum of the extremes of sections (``None``
    without any): of the first section with the smallest or the largest value."""
    extremes = {}
    for section in sections:
        for name, candidate in (section["extremes"] or {}).items():
            sign = -1 if name == "min" else 1
            if name not in extremes or (
                sign * candidate["value"] > sign * extremes[name]["value"]
            ):
                extremes[name] = candidate
    return extremes or None


def _extremes(section, at, data):
    """Return the minimum and the maximum of the finite data of a section (#140):
    the value, the section, the node (in the merged points) or the cell (of the
    section), whether it is at the surface, its position (of a cell: the center of
    its points) and its displacement."""
    finite = np.flatnonzero(np.isfinite(data))
    if not finite.size:
        return {}
    surface, mesh, _ = _surface(section)
    u = _3d(_source().displacement(section))
    nodes = np.unique(mesh.cells)
    # the nodes and the cells at the surface (the view marks an extreme inside)
    outer = surface_nodes(surface) if at == "point" else surface.owners
    result = {}
    for name, pick in (("min", np.argmin), ("max", np.argmax)):
        i = finite[pick(data[finite])]
        index = int(nodes[i] if at == "point" else i)
        points = [nodes[i]] if at == "point" else mesh.cells[i]
        position = _3d(mesh.points[points]).mean(axis=0)
        displacement = u[points].mean(axis=0)
        result[name] = {
            "value": float(data[i]),
            "section": section,
            "at": at,
            "index": index,
            "surface": bool(np.isin(index, outer)),
            "position": np.asarray(position).tolist(),
            "displacement": np.asarray(displacement).tolist(),
        }
    return result


def _control_points(job, substep):
    """Return the control points with their positions, and their displacements and
    forces of a substep (of a rotation point: rotations and moments)."""
    namespace = _state["namespace"]
    points = namespace["field"].mesh_container.points
    values = _state.get("controls", {}).get(job, [])
    values = values[substep] if 0 <= substep < len(values) else []
    rotations = _rotation_points()
    result = []
    for name, value in zip(_state.get("points", []), values, strict=False):
        index = np.flatnonzero(namespace[name])[0]
        result.append(
            {
                "name": name,
                "position": _in_3d(points[index]).tolist(),
                **value,
                **({"rotation": True} if name in rotations else {}),
            }
        )
    return result


def control_series(job, last=False):
    """Return the series of the control points of a job by their names (#472): the
    displacements ``x`` and the forces ``y`` of every substep, as lists of three
    components (of a rotation point the rotations and the moments, ``rotation`` is
    true). Only the last substep with ``last`` (the live results of a run, #207)."""
    values = _state.get("controls", {}).get(job, [])
    values = values[-1:] if last else values
    rotations = _rotation_points()
    result = {}
    for index, name in enumerate(_state.get("points", [])):
        rows = [v[index] for v in values if index < len(v)]
        result[name] = {
            "x": [row["displacement"] for row in rows],
            "y": [row["force"] for row in rows],
            **({"rotation": True} if name in rotations else {}),
        }
    # the bodies of the contacts between bodies (#494), after the control points
    values = _state.get("bodyvalues", {}).get(job, [])
    values = values[-1:] if last else values
    for index, name in enumerate(_state.get("bodies", [])):
        rows = [v[index] for v in values if index < len(v)]
        result[name] = {
            "x": [row["displacement"] for row in rows],
            "y": [row["force"] for row in rows],
            "body": True,
        }
    return result


def control_csv(job):
    """Return the displacements and forces of the control points of all substeps of
    a job as CSV text (of a rotation point: the rotations and the moments)."""
    if not _state["records"].get(job):
        raise KeyError(f"No results of the job '{job}'.")
    rotations = _rotation_points()
    units = _state.get("units")
    length, force = (units["length"], units["force"]) if units else (None, None)
    header = ["substep"]
    for name in _state.get("points", []):
        if name in rotations:
            quantities = [("phi", "rad"), ("M", units and f"{force} {length}")]
        else:
            quantities = [("u", length), ("F", force)]
        header += [
            f"{name}.{q}_{a}" + (f" [{unit}]" if unit else "")
            for q, unit in quantities
            for a in "xyz"
        ]
    rows = [",".join(header)]
    for substep, values in enumerate(_state["controls"][job]):
        row = [str(substep)]
        for value in values:
            row += [repr(float(x)) for x in value["displacement"] + value["force"]]
        rows.append(",".join(row))
    return "\n".join(rows) + "\n"


# the cell data of the exports (like the names of felupe.ViewSolid) by kind
EXPORTED = {
    "Principal Values of Logarithmic Strain": "strain",
    "Principal Values of Cauchy Stress": "stress",
    "Equivalent of Cauchy Stress": "mises",
}

# the state variables of the exports by kind, of a model with a material that has
# them: the equivalent plastic strain (#191) and the maximum strain energy density of
# the Mullins effect (#346)
EXPORTED_STATE = {
    "Equivalent Plastic Strain": "plastic",
    "Maximum Strain Energy Density": "mullins",
}

# the point data of the exports by kind, of a model with contacts: the contact status
# (#669) and the contact pressure (#719) of the points
EXPORTED_CONTACT = {"Contact Status": "contact", "Contact Pressure": "pressure"}

# the tensors of the exports by kind, written only if they are chosen (#720)
EXPORTED_TENSORS = {
    "Logarithmic Strain Tensor": "strain_tensor",
    "Cauchy Stress Tensor": "stress_tensor",
}

# the names of all data of the exports by kind, to choose from (#720)
EXPORT_NAMES = {
    kind: name
    for name, kind in {
        **EXPORTED,
        **EXPORTED_STATE,
        **EXPORTED_CONTACT,
        **EXPORTED_TENSORS,
    }.items()
}

# the name of the information of an XDMF export (#414): the names of the sections, the
# units of the model and the node of the model of every point, for an import of the
# file
INFORMATION = "felupe-studio"


def _export_mesh(apart=False):
    """Return the points that the cells of the sections use, the cell blocks (one
    per section), the node of the model of every point and the nodes of every
    section. The sections share their common points, or, ``apart``, every section
    has its own points (in the order of the nodes), so that a point of two sections
    is there twice, with the values of each section at the points (#414)."""
    blocks = [_cells(section) for section in _state["sections"]]
    parts = [np.unique(cells) for _, cells in blocks]
    if apart:
        offsets = np.cumsum([0, *map(len, parts)])[:-1]
        nodes = np.concatenate(parts)
    else:
        nodes = np.unique(np.concatenate(parts))
        offsets = np.zeros(len(blocks), dtype=int)
    cells = [
        (cell_type, offset + np.searchsorted(part if apart else nodes, cells))
        for (cell_type, cells), part, offset in zip(blocks, parts, offsets, strict=True)
    ]
    points = _state["namespace"]["field"].region.mesh.points
    # the points of 2D models in the plane z = 0, like the viewer (#175)
    return _3d(points[nodes]), cells, nodes, parts


def _export_kinds(data=None):
    """Return the kinds of the data of an export that the model has: the chosen ones
    (#720), by default all but the tensors."""
    unknown = set(data or ()) - set(EXPORT_NAMES)
    if unknown:
        raise ValueError(
            f"Unknown data '{min(unknown)}', expected some of {tuple(EXPORT_NAMES)}."
        )
    chosen = set(EXPORT_NAMES) - set(TENSORS) if data is None else set(data)
    if _state.get("contact") is None:
        chosen -= set(CONTACT)
    for kind in EXPORTED_STATE.values():
        if not any(_has(kind, section) for section in _state["sections"]):
            chosen.discard(kind)
    return [kind for kind in EXPORT_NAMES if kind in chosen]


def _export_data(nodes, parts, method="cells", kinds=()):
    """Return the point data and the cell data of the current values of the fields:
    the displacements and the data of the kinds.
    A point method of the strains and the stresses (#231) adds them as point data of
    the points of every section (``parts``, the sections apart)."""
    field = _state["namespace"]["field"]
    point_data = {"Displacement": _3d(field[0].values[nodes])}
    exported = {EXPORT_NAMES[kind]: kind for kind in kinds if kind not in CONTACT}
    cell_data = {name: [] for name in exported}
    at_points = {name: [] for name in exported}
    for section, part in zip(_state["sections"], parts, strict=True):
        for name, kind in exported.items():
            cell_data[name].append(_export_values(kind, section, "cells"))
            if method != "cells":
                at_points[name].append(_export_values(kind, section, method)[part])
    if method != "cells":
        point_data.update({name: np.concatenate(at_points[name]) for name in exported})
    # the results of the contacts of a model with contacts, of the nodes of the points
    for kind in kinds:
        if kind in CONTACT:
            point_data[EXPORT_NAMES[kind]] = _state["contact"][kind][nodes]
    cell_data["Section"] = [
        np.full(len(_cells(section)[1]), i)
        for i, section in enumerate(_state["sections"])
    ]
    return point_data, cell_data


def export(job, file_format, substep=None, method="cells", name="result", data=None):
    """Return the results of a job as the bytes of a file.

    Parameters
    ----------
    job : str
        The name of the job.
    file_format : str
        ``"vtu"`` for a substep (the last one by default), ``"xdmf"`` for all
        substeps of the job (a time series with the substeps as time, or the times
        of the time step item of a model with a time, see :func:`times`, its data
        in an HDF5 file next to it, both in a ZIP archive, #659, see
        :func:`export_files`) or ``"csv"`` for the displacements and forces of the
        control points of all substeps.
    substep : int or None, optional
        The substep of a VTU file, counted from 0 over all steps of the job (#656).
    method : str, optional
        The method of the values of the strains and the stresses (#231), see
        :func:`scene`: with a method at the points, they are point data too, those
        of every section at its own points.
    name : str, optional
        The name of the files of an XDMF time series in the ZIP archive, without
        their extensions: ``<name>.xdmf`` and ``<name>.h5``, which it refers to.
    data : list of str or None, optional
        The kinds of the data beside the displacements (#720), keys of
        :data:`EXPORT_NAMES`. By default all but the tensors. Those that the model
        does not have, e.g. of contacts, are left out.
    """
    files = export_files(job, file_format, substep, method, name, data)
    if file_format != "xdmf":
        return next(iter(files.values()))
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for filename, content in files.items():
            archive.writestr(filename, content)
    return buffer.getvalue()


def export_files(
    job, file_format, substep=None, method="cells", name="result", data=None
):
    """Return the files of the results of a job, their bytes by their names: the
    file ``<name>.vtu`` or ``<name>.csv``, or the XDMF time series ``<name>.xdmf``
    with its data in ``<name>.h5`` (HDF5, #659), see :func:`export`.

    Notes
    -----
    The cells of every section are a block of cells with the merged points that
    the cells use (without the bubble points of the MINI element). The point data
    is the displacement, the cell data are the principal values of the logarithmic
    strain and of the Cauchy stress and the von Mises equivalent of the Cauchy
    stress (the means of the quadrature points of every cell, like
    :class:`felupe.ViewSolid`), the equivalent plastic strain of a model with
    plasticity (#191), the maximum strain energy density of a model with the Mullins
    effect (#346) and the index of the section, and the contact status (#669) and the
    contact pressure (#719) of a model with contacts as point data. The tensors of the
    logarithmic strain and of the Cauchy stress are cell data only if they are chosen
    (``data``, #720). With a method at
    the points, the strains and the stresses are point data too, per section as in the
    view: every section has its own points then, and a point of two sections is in the
    file twice, with the values of each section (#414). An XDMF file has the names
    of the sections, the units of the model and the node of the model of every
    point as its ``Information`` :data:`INFORMATION` (JSON), so that the app imports
    it (#414).
    """
    import meshio

    if file_format == "csv":
        return {f"{name}.csv": control_csv(job).encode("utf-8")}
    if not _state["records"].get(job):
        raise KeyError(f"No results of the job '{job}'.")
    if file_format not in ("vtu", "xdmf"):
        raise ValueError(f"Unknown file format '{file_format}'.")
    method = method_of(method)
    kinds = _export_kinds(data)
    points, cells, nodes, parts = _export_mesh(apart=method != "cells")
    with tempfile.TemporaryDirectory() as folder:
        filename = os.path.join(folder, f"{name}.{file_format}")
        if file_format == "vtu":
            _restore(job, substeps(job) - 1 if substep is None else substep)
            point_data, cell_data = _export_data(nodes, parts, method, kinds)
            meshio.Mesh(
                points, cells, point_data=point_data, cell_data=cell_data
            ).write(filename)
        else:
            _write_xdmf(filename, job, points, cells, nodes, parts, method, kinds)
        files = {}
        for file in sorted(os.listdir(folder)):
            with open(os.path.join(folder, file), "rb") as stream:
                files[file] = stream.read()
        return files


def _write_xdmf(filename, job, points, cells, nodes, parts, method, kinds):
    """Write the XDMF time series of a job, with its data in the HDF5 file next to
    it, which meshio writes into the current folder."""
    import meshio

    current = os.getcwd()
    os.chdir(os.path.dirname(filename))
    try:
        with meshio.xdmf.TimeSeriesWriter(os.path.basename(filename)) as writer:
            writer.write_points_cells(points, cells)
            # the times of the time step item (#683), else the numbers of the
            # substeps from 0 (#656)
            values = times(job) or [float(k) for k in range(substeps(job))]
            for substep, time in enumerate(values):
                _restore(job, substep)
                point_data, cell_data = _export_data(nodes, parts, method, kinds)
                writer.write_data(time, point_data, cell_data)
            # the names of the sections, the units and the nodes, for an import
            information = {
                "sections": _state["sections"],
                "units": _state["units"],
                # the node of the model of every point of the file
                "nodes": nodes.tolist(),
                # the time of the time series: of the time step item, or the substep
                "time": "time" if times(job) else "substep",
            }
            ET.SubElement(
                writer.domain,
                "Information",
                Name=INFORMATION,
                Value=json.dumps(information),
            )
    finally:
        os.chdir(current)


class _Run:
    """The results of the last run as a source of the scenes and the ranges: the
    fields of the namespace of its script, restored per substep. The results of a
    file (#414, :class:`felupe_studio.resultfile.ResultFile`) have these methods
    too."""

    @staticmethod
    def mesh(section):
        """Return the points, the cells to draw and their cell type of a section."""
        points = _state["namespace"][f"field_{section}"][0].region.mesh.points
        cell_type, cells = _cells(section)
        return points, cells, cell_type

    @staticmethod
    def displacement(section):
        """Return the displacements of the points of a section."""
        return _state["namespace"][f"field_{section}"][0].values

    data = staticmethod(_data)
    restore = staticmethod(_restore)
    substeps = staticmethod(substeps)
    method = staticmethod(method_of)
    shift = staticmethod(shift)
    control_points = staticmethod(_control_points)


_RUN = _Run()
