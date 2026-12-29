"""Helpers of the generated scripts.

The part below the marker is copied verbatim into every generated script (see
:mod:`felupe_studio.codegen`), so a script runs without FElupe Studio. The same code
is used by :mod:`felupe_studio.checks`.
"""

import felupe as fem
import meshio
import numpy as np

# --- embedded in generated scripts ---
# regions by cell type of the solid cells: of 3D models, and of 2D models (plane
# strain or axisymmetric, #175)
REGIONS = {
    "tetra": fem.RegionTetra,
    "tetra10": fem.RegionQuadraticTetra,
    "hexahedron": fem.RegionHexahedron,
    "hexahedron20": fem.RegionQuadraticHexahedron,
    "hexahedron27": fem.RegionTriQuadraticHexahedron,
    "triangle": fem.RegionTriangle,
    "triangle6": fem.RegionQuadraticTriangle,
    "quad": fem.RegionQuad,
    "quad8": fem.RegionQuadraticQuad,
    "quad9": fem.RegionBiQuadraticQuad,
}

# topological dimension of meshio cell types (wedges and pyramids are solid cells
# without a region in FElupe)
DIMENSIONS = {
    **dict.fromkeys(["line", "line3"], 1),
    **dict.fromkeys(["triangle", "triangle6", "quad", "quad8", "quad9"], 2),
    **dict.fromkeys(["wedge", "wedge15", "pyramid", "pyramid13"], 3),
    **dict.fromkeys(["tetra", "tetra10", "hexahedron", "hexahedron20"], 3),
    "hexahedron27": 3,
}


def solid_types(mesh):
    """Return the types of the solid cells of a meshio mesh, in the order of blocks:
    the cells of the highest dimension, e.g. the quads of a 2D mesh but not the
    quads of the faces of a mesh of hexahedrons."""
    dimension = max((DIMENSIONS.get(b.type, 0) for b in mesh.cells), default=0)
    if dimension < 2:
        return []
    types = [b.type for b in mesh.cells if DIMENSIONS.get(b.type) == dimension]
    return list(dict.fromkeys(types))


def volume_cells(mesh, tag=None, cell_type=None, scale=1.0, dim=3):
    """Return the solid cells of a meshio mesh as a ``fem.Mesh``, with the points
    multiplied by the scale and the tags of its cells as ``tags`` (None without a
    tag). So the mesh of a file is an input of the mesh tools like a mesh made by
    them (#438). Lower-dimensional cell blocks (e.g. boundary faces) are ignored. A
    mesh with more than one type of solid cells needs the cell type to take. The
    cells are 3D cells, or 2D cells for a 2D model (plane strain or axisymmetric)
    with ``dim=2``. The points of 2D cells have the coordinates x and y only (the z
    of a mesh file is dropped).

    The 2D cells of a 3D model, given by their ``cell_type``, are a construction
    mesh, e.g. a profile to revolve or expand into a body (#438)."""
    types = solid_types(mesh)
    given = cell_type is not None
    if cell_type is None and len(types) == 1:
        cell_type = types[0]
    if cell_type not in types:
        raise ValueError(f"Expected the type of solid cells to take, one of {types}.")
    if dim == 3 and DIMENSIONS[cell_type] == 2 and not given:
        raise ValueError(
            f"The mesh has {cell_type} cells, which are 2D cells: set the analysis "
            "of the model settings to plane strain or axisymmetric, or take them as "
            f"a construction mesh with cell_type={cell_type!r}, e.g. a profile to "
            "revolve."
        )
    if dim == 2 and DIMENSIONS[cell_type] == 3:
        raise ValueError(
            f"The mesh has {cell_type} cells, which are 3D cells: a 2D model (plane "
            "strain or axisymmetric) has 2D cells."
        )
    blocks = [i for i, b in enumerate(mesh.cells) if b.type == cell_type]
    cells = np.vstack([mesh.cells[i].data for i in blocks])
    tags = None
    if tag is not None:
        tags = np.concatenate([np.ravel(mesh.cell_data[tag][i]) for i in blocks])
    points = mesh.points if scale == 1 else mesh.points * scale
    if DIMENSIONS[cell_type] == 2:
        points = np.asarray(points)[:, :2]
    solid = fem.Mesh(points, cells, cell_type)
    solid.tags = tags
    return solid


def oriented(mesh, name):
    """Return the cells of a cell set with positive volumes (#594): a copy of the mesh
    with the points of its reversed cells reordered by ``mesh.orient_cells()``, i.e.
    of the cells with negative volumes at all of their quadrature points, e.g. of a
    mesh file with clockwise cells. A warning names their number. Distorted cells,
    with negative or zero volumes at some of their quadrature points, raise a
    ``fem.NegativeVolumeError``: no reordering fixes them. The points, the order and
    the tags of the cells are kept. The cells of a section without volume (#429),
    all points of each cell one point, are not changed."""
    import warnings

    try:
        mesh, flipped = mesh.orient_cells(return_mask=True)
    except fem.NegativeVolumeError as error:
        if not np.ptp(np.asarray(mesh.points)[mesh.cells], axis=1).any():
            return mesh
        raise fem.NegativeVolumeError(f"Cell set '{name}': {error}") from error
    if np.any(flipped):
        warnings.warn(
            f"{np.sum(flipped)} of {len(flipped)} cells of the cell set '{name}' were "
            "reversed (negative volume): their points are reordered.",
            stacklevel=2,
        )
    return mesh


def single_point(mask, name):
    """Return the index of the only point of a mask, e.g. of a center point. A mask
    of another number of points raises a ``ValueError``."""
    (indices,) = np.nonzero(mask)
    if len(indices) != 1:
        raise ValueError(f"'{name}' has {len(indices)} points, not one.")
    return indices[0]


def vertex_region(points):
    """Return a region of vertices at the given points, e.g. of control points that
    are not nodes of the meshes of the sections."""
    points = np.atleast_2d(np.asarray(points, dtype=float))
    cells = np.arange(len(points)).reshape(-1, 1)
    return fem.RegionVertex(fem.Mesh(points, cells, "vertex"))


def points_at(points, coordinates, atol=1e-8):
    """Return a mask of the points at the given coordinates (like ``np.isclose``).
    Every coordinate needs a point, otherwise a ``ValueError`` is raised."""
    coordinates = np.atleast_2d(np.asarray(coordinates, dtype=float))
    close = np.isclose(points[:, None], coordinates, atol=atol).all(axis=2)
    missing = coordinates[~close.any(axis=0)]
    if len(missing):
        raise ValueError(f"There is no point at {missing.tolist()}.")
    return close.any(axis=1)


# --- embedded in generated scripts of axisymmetric models ---
def nonnegative_radii(points):
    """Return the points of an axisymmetric model with the round-off of negative
    radii moved onto the axis, e.g. of a rotated mesh. FElupe raises an error for
    negative radii."""
    points = np.array(points, dtype=float)
    radius = points[:, 1]
    radius[(radius < 0) & np.isclose(radius, 0)] = 0
    return points


# --- embedded in generated scripts with mixed fields ---
def mixed_region(mesh, **kwargs):
    """Return the region of the mixed fields (u-p-J) of a mesh. Linear tetrahedra and
    triangles get a bubble point in every cell (MINI element), the dual fields are
    linear. The keyword arguments are those of the region, e.g. ``check_volumes``.

    Only the points of the cells are kept: the dual fields of tetrahedra are fields of
    the points, and a point of another section would be a free degree of freedom
    without stiffness. ``fem.field.merge`` merges the points of the sections again."""
    used, cells = np.unique(mesh.cells, return_inverse=True)
    mesh = fem.Mesh(mesh.points[used], cells.reshape(mesh.cells.shape), mesh.cell_type)
    if mesh.cell_type == "tetra":
        bubble = fem.mesh.add_midpoints_volumes(mesh, cell_type_new="tetra5")
        return fem.RegionTetraMINI(bubble, **kwargs)
    if mesh.cell_type == "triangle":
        bubble = fem.mesh.add_midpoints_faces(mesh, cell_type_new="triangle4")
        return fem.RegionTriangleMINI(bubble, **kwargs)
    return REGIONS[mesh.cell_type](mesh, **kwargs)


def corner_cells(region):
    """Return the cells of a region without the bubble points of the MINI element.
    The geometry is interpolated by the points of the cells without the bubble (the
    geometry points of FElupe 12.7): the bubble is an enrichment, so the value of a
    field at a bubble point is an amplitude and not the displacement of a point."""
    points = getattr(region.element, "geometry_points", None)
    return region.mesh.cells if points is None else region.mesh.cells[:, points]


# --- embedded in generated scripts with automatic u-p-J sections ---
def mixed_field(region, **kwargs):
    """Return the field container of a section with the u-p-J formulation. Linear
    hexahedrons and quads have the displacements only: their pressure and volume
    ratio are constant in every cell and condensed by
    ``fem.SolidBodyNearlyIncompressible`` (see ``nearly_incompressible``). Other cells
    get the mixed fields of the displacements, the pressure and the volume ratio,
    ``fem.FieldsMixed`` (with ``planestrain=True`` or ``axisymmetric=True`` of 2D
    models)."""
    if region.mesh.cell_type in ("hexahedron", "quad"):
        # the precision of a model in single precision (#297)
        dtype = kwargs.get("dtype")
        if kwargs.get("axisymmetric"):
            field = fem.FieldAxisymmetric(region, dim=2, dtype=dtype)
        elif kwargs.get("planestrain"):
            field = fem.FieldPlaneStrain(region, dim=2, dtype=dtype)
        else:
            field = fem.Field(region, dim=3, dtype=dtype)
        return fem.FieldContainer([field])
    return fem.FieldsMixed(region, n=3, **kwargs)


def nearly_incompressible(umat, field, bulk, volumetric="volume-ratio"):
    """Return the solid body of a section with the u-p-J formulation: of a field of the
    displacements only (``mixed_field`` of linear hexahedrons and quads)
    ``fem.SolidBodyNearlyIncompressible``, which condenses the pressure and the volume
    ratio of every cell, else ``fem.SolidBody`` with ``fem.NearlyIncompressible`` on
    the mixed fields. Both are the same three-field formulation."""
    if len(field.fields) == 1:
        return fem.SolidBodyNearlyIncompressible(
            umat, field, bulk=bulk, volumetric=volumetric
        )
    umat = fem.NearlyIncompressible(umat, bulk=bulk, volumetric=volumetric)
    return fem.SolidBody(umat, field)


# --- embedded in generated scripts with sections condensed per cell ---
# the cell types whose pressure and volume ratio fem.SolidBodyNearlyIncompressible
# condenses per cell (u-p-J-condensed, #420)
CONDENSED = ("hexahedron", "hexahedron20", "hexahedron27", "quad", "quad8", "quad9")


def condensed_region(mesh, **kwargs):
    """Return the region of a mesh of hexahedrons or quads, linear or quadratic, of a
    section condensed per cell (u-p-J-condensed, #420): its solid body
    ``fem.SolidBodyNearlyIncompressible`` condenses the constant pressure and volume
    ratio of every cell. Other cells raise a ``ValueError``: a constant pressure of
    tetrahedrons and triangles would lock. The keyword arguments are those of the
    region, e.g. ``check_volumes``."""
    if mesh.cell_type not in CONDENSED:
        raise ValueError(
            "Condensed per cell (u-p-J-condensed) takes hexahedrons and quads, not "
            f"{mesh.cell_type} cells. Use 'u-p-J' or 'u-p-J-mixed'."
        )
    return REGIONS[mesh.cell_type](mesh, **kwargs)


# --- embedded in generated scripts with steps that leave out u-p-J sections ---
class Held(fem.Boundary):
    """A boundary that holds all points of a field where they are (#428): its value
    is the values of the field when a substep starts, so a given value is ignored."""

    def __init__(self, field):
        super().__init__(field, mask=np.ones(field.region.mesh.npoints, dtype=bool))

    @property
    def value(self):
        return self.field.values.ravel()[self.dof]

    @value.setter
    def value(self, value):
        pass


def hold_dual_fields(field, *containers):
    """Return the boundaries of a step that hold the dual fields of the sections that
    it leaves out (#428): the fields after the first one of their field containers,
    e.g. the pressure and the volume ratio of mixed fields, at their values at the
    start of the step. Only the solid body of a section has stiffness for them, so
    without it they would make the system singular. They are fields of the top-level
    field, at the slots of the field containers; a field container of the
    displacements only (``mixed_field`` of linear hexahedrons and quads) has none."""
    boundaries = {}
    for container in containers:
        slots = getattr(container, "slots", None) or range(len(container.fields))
        for slot in slots[1:]:
            boundaries[f"field[{slot}]"] = Held(field[slot])
    return boundaries


# --- embedded in generated scripts with face sets ---
# boundary regions by cell type of the solid cells, also of tetrahedrons and
# triangles (FElupe 12.5, #664) and of the cells of the MINI element with a bubble
# point (FElupe 12.6); the faces of the 2D cells of 2D models are their edges
BOUNDARY_REGIONS = {
    "hexahedron": fem.RegionHexahedronBoundary,
    "hexahedron20": fem.RegionQuadraticHexahedronBoundary,
    "hexahedron27": fem.RegionTriQuadraticHexahedronBoundary,
    "tetra": fem.RegionTetraBoundary,
    "tetra10": fem.RegionQuadraticTetraBoundary,
    "tetra5": fem.RegionTetraMINIBoundary,
    "quad": fem.RegionQuadBoundary,
    "quad8": fem.RegionQuadraticQuadBoundary,
    "quad9": fem.RegionBiQuadraticQuadBoundary,
    "triangle": fem.RegionTriangleBoundary,
    "triangle6": fem.RegionQuadraticTriangleBoundary,
    "triangle4": fem.RegionTriangleMINIBoundary,
}


def boundary_faces(mesh, plane=None, centers=None, atol=None):
    """Return the boundary region of faces of the outer surface of a mesh: the faces
    on a plane ``(axis, value)``, or the faces with the given centers (the mean of
    the points of a face, the nearest face within ``atol``, by default 1e-6 of the
    size of the mesh). Picked faces are selected by the points of their faces on
    their cells; a ``ValueError`` is raised if these select more faces, e.g. both
    sides of a plate that is one cell thick. The faces of 2D cells are their edges,
    with the normals of the edges in the xy-plane (``ensure_3d=True``)."""
    if mesh.cell_type not in BOUNDARY_REGIONS:
        raise NotImplementedError(
            f"Faces of {mesh.cell_type} cells have no boundary region in FElupe."
        )
    region = BOUNDARY_REGIONS[mesh.cell_type]
    options = {"ensure_3d": True} if mesh.dim == 2 else {}
    points = mesh.points
    if plane is not None:
        axis, value = plane
        tolerance = 1e-8 if atol is None else atol
        mask = np.isclose(points[:, axis], value, atol=tolerance)
        return region(mesh, mask=mask, **options)

    # the nearest outer face of every center
    outer = region(mesh, grad=False, **options)
    faces = outer.mesh.cells_faces
    centers = np.atleast_2d(np.asarray(centers, dtype=float))
    if atol is None:
        atol = 1e-6 * np.linalg.norm(np.ptp(points[np.unique(mesh.cells)], axis=0))
    distance = np.linalg.norm(
        points[faces].mean(axis=1)[:, None] - centers[None], axis=2
    )
    nearest = distance.argmin(axis=0)
    missing = centers[distance[nearest, np.arange(len(centers))] > atol]
    if len(missing):
        raise ValueError(f"There is no face with the center {missing.tolist()}.")
    chosen = np.unique(nearest)

    # the boundary region of the cells of the chosen faces (each cell once) and of
    # the points of these faces
    cells = {tuple(c): i for i, c in enumerate(np.sort(mesh.cells, axis=1))}
    owners = sorted(
        {cells[tuple(c)] for c in np.sort(outer.mesh.cells[chosen], axis=1)}
    )
    selected = mesh.copy()
    selected.update(cells=mesh.cells[owners])
    mask = np.zeros(len(points), dtype=bool)
    mask[faces[chosen]] = True
    result = region(selected, mask=mask, **options)
    if len(result.mesh.cells) != len(chosen):
        raise ValueError(
            f"The points of the {len(chosen)} faces select {len(result.mesh.cells)} "
            "faces; take the faces of one side, or a plane."
        )
    return result


# --- embedded in generated scripts with surface point sets ---
# the edges of 2D cells: their corners and their mid point (2D cells of the MINI
# element have a bubble point inside)
EDGES = {
    "triangle": [[0, 1], [1, 2], [2, 0]],
    "triangle4": [[0, 1], [1, 2], [2, 0]],
    "triangle6": [[0, 1, 3], [1, 2, 4], [2, 0, 5]],
    "quad": [[0, 1], [1, 2], [2, 3], [3, 0]],
    "quad8": [[0, 1, 4], [1, 2, 5], [2, 3, 6], [3, 0, 7]],
    "quad9": [[0, 1, 4], [1, 2, 5], [2, 3, 6], [3, 0, 7]],
}


def surface_points(meshes, points):
    """Return a mask of the points on the outer surface of meshes with the given
    points, e.g. the meshes of the sections with the merged points (#222): the points
    of the faces which belong to one cell, like the surface of ``mesh.plot()``, or of
    the edges which belong to one cell of 2D cells. Faces or edges of two meshes at
    an interface are inside."""
    from felupe.view._surface import triangulate_surface

    mask = np.zeros(len(points), dtype=bool)
    if all(mesh.cell_type in EDGES for mesh in meshes):
        blocks = [m.cells[:, edge] for m in meshes for edge in EDGES[m.cell_type]]
        corners = np.vstack([np.sort(block[:, :2], axis=1) for block in blocks])
        _, inverse, counts = np.unique(
            corners, axis=0, return_inverse=True, return_counts=True
        )
        once = np.split(
            counts[inverse.ravel()] == 1, np.cumsum([len(b) for b in blocks])[:-1]
        )
        for block, outer in zip(blocks, once, strict=True):
            mask[block[outer]] = True
        return mask
    # the cells of the MINI element without their bubble points
    corners = {"tetra5": ("tetra", 4)}
    solids = []
    for mesh in meshes:
        cell_type, npoints = corners.get(mesh.cell_type, (mesh.cell_type, None))
        solids.append(fem.Mesh(points, mesh.cells[:, :npoints], cell_type))
    surface = triangulate_surface(solids)
    mask[np.unique(surface.interpolation.tocsr().indices)] = True
    return mask


# --- embedded in generated scripts with meshes of scripts ---
# the runs of the scripts by file and parameter values (#492): a script runs once for
# all its items. The app passes its own runs: the mesh that is shown is the mesh that
# is solved.
SCRIPT_RUNS = globals().get("SCRIPT_RUNS", {})


def run_script(file, parameters):
    """Run a Python script with the parameters as variables, and return its variable
    ``mesh``. The run is kept by the script, the files of its folder and the values of
    the parameters, so another item of the same run, and the solved model of a mesh
    that is shown, take it instead of running the script again."""
    import hashlib
    import runpy
    from pathlib import Path

    path = Path(file).resolve()
    stats = [p.stat() for p in sorted(path.parent.iterdir()) if p.is_file()]
    key = (
        str(path),
        hashlib.sha256(path.read_bytes()).hexdigest(),
        tuple((s.st_size, s.st_mtime_ns) for s in stats),
        tuple(
            (name, float(value) if isinstance(value, (int, float)) else value)
            for name, value in sorted(parameters.items())
        ),
    )
    if key not in SCRIPT_RUNS:
        namespace = runpy.run_path(str(file), init_globals=dict(parameters))
        if "mesh" not in namespace:
            raise ValueError(f"The script '{file}' makes no variable 'mesh'.")
        SCRIPT_RUNS[key] = namespace["mesh"]
        while len(SCRIPT_RUNS) > 8:
            del SCRIPT_RUNS[next(iter(SCRIPT_RUNS))]
    return SCRIPT_RUNS[key]


def script_mesh(file, parameters, item=None):
    """Run a Python script that makes a mesh, with the parameters as variables, and
    return its variable ``mesh`` as a meshio mesh. The mesh is a ``fem.Mesh``, a
    ``fem.MeshContainer``, a ``meshio.Mesh`` or a dict of names and meshes, of which
    ``item`` is taken. A mesh without cells raises a ``ValueError`` that shows how to
    make an empty part instead. The script runs once for its items, see
    :func:`run_script`."""
    import copy

    mesh = run_script(file, parameters)
    if isinstance(mesh, dict):
        if item not in mesh:
            raise ValueError(
                f"The mesh of '{file}' is a dict of {list(mesh)}: take one of them, "
                f"not {item!r}."
            )
        mesh = mesh[item]
    elif item is not None:
        raise ValueError(f"The mesh of '{file}' is not a dict with an item {item!r}.")
    # a copy: the items of a run, and the view and the solve, never share a mesh
    mesh = copy.deepcopy(mesh)
    if isinstance(mesh, (fem.Mesh, fem.MeshContainer)):
        mesh = mesh.as_meshio()
    if not isinstance(mesh, meshio.Mesh):
        raise TypeError(
            f"The mesh of '{file}' is a {type(mesh).__name__}, not a fem.Mesh, a "
            "fem.MeshContainer, a meshio.Mesh or a dict of them."
        )
    if not any(len(block.data) for block in mesh.cells):
        # an empty part is one degenerate cell of its cell type (#418)
        cell_type, npoints = "hexahedron", 8
        if mesh.cells and np.ndim(mesh.cells[0].data) == 2:
            cell_type, npoints = mesh.cells[0].type, np.shape(mesh.cells[0].data)[1]
        dim = 2 if DIMENSIONS.get(cell_type) == 2 else 3
        name = "The mesh" if item is None else f"The mesh {item!r}"
        raise ValueError(
            f"{name} of '{file}' has no cells. Make an empty part one degenerate "
            f"cell of its cell type, e.g. fem.Mesh(points=np.zeros((1, {dim})), "
            f'cells=np.zeros((1, {npoints}), dtype=int), cell_type="{cell_type}"): '
            "its section has no volume and is off in every step."
        )
    return mesh


def run_mesh_script(file, parameters, item=None, tag=None, cell_type=None, dim=3):
    """Return the solid cells of the mesh of a script as a ``fem.Mesh`` with the tags
    of its cells, like ``volume_cells()``."""
    mesh = script_mesh(file, parameters, item)
    return volume_cells(mesh, tag=tag, cell_type=cell_type, dim=dim)


# the cell types of the corners of the cells of the MINI element
CORNERS = {"tetra5": ("tetra", 4), "triangle4": ("triangle", 3)}


def cell_volumes(mesh):
    """Return the volumes of the cells of a mesh, the areas of 2D cells (#429): the
    sums of the differential volumes ``dV`` of their region, of every cell measured
    from its first point. So a degenerate cell, whose points are all one point, has a
    volume of exactly zero, also a quadratic cell. A cell of the MINI element is
    measured by its corners."""
    cell_type, corners = CORNERS.get(mesh.cell_type, (mesh.cell_type, None))
    cells = np.asarray(mesh.cells)[:, :corners]
    region = REGIONS[cell_type](fem.Mesh(mesh.points, cells, cell_type), grad=False)
    points = np.asarray(region.mesh.points, dtype=float)[region.mesh.cells]
    points = points - points[:, :1]
    volumes = np.zeros(len(cells))
    # one quadrature point at a time, for the memory of large meshes
    for q, weight in enumerate(region.quadrature.weights):
        dXdr = np.einsum("caI,aJ->IJc", points, region.element_dhdr[..., q])
        volumes += fem.math.det(dXdr) * weight
    return volumes


def has_volume(solid):
    """Whether the cells of a solid body, or of a mesh, have a volume (#429): not a
    section of one degenerate cell for an empty part (#418), whose forces and
    stiffness are NaN, and whose region is made with ``check_volumes=False`` (#594)."""
    mesh = solid if isinstance(solid, fem.Mesh) else solid.field[0].region.mesh
    return cell_volumes(mesh).sum() != 0


def with_volume(*solids):
    """Return the solid bodies with a volume, the items of a step (#429)."""
    return [solid for solid in solids if has_volume(solid)]


def fields_without_volume(*solids):
    """Return the field containers of the solid bodies without volume, whose dual
    fields a step holds like those of a section that it leaves out (#428, #429)."""
    return [solid.field for solid in solids if not has_volume(solid)]


# --- embedded in generated scripts with user-defined materials ---
def run_material_script(file, parameters):
    """Run a Python script that makes a material (ADR 0025), with the parameters as
    variables, and return its variable ``umat``: a constitutive model of FElupe with
    the methods ``gradient`` and ``hessian``, e.g. ``fem.NeoHooke(mu=mu, bulk=bulk)``.
    """
    import runpy

    namespace = runpy.run_path(str(file), init_globals=dict(parameters))
    if "umat" not in namespace:
        raise ValueError(f"The script '{file}' makes no variable 'umat'.")
    umat = namespace["umat"]
    missing = [m for m in ("gradient", "hessian") if not callable(getattr(umat, m, 0))]
    if missing:
        methods = " and ".join(missing)
        raise TypeError(
            f"The umat of '{file}' is a {type(umat).__name__} without the "
            f"method{'s' if len(missing) > 1 else ''} {methods} of a constitutive "
            "model of FElupe, e.g. fem.NeoHooke(mu=mu, bulk=bulk)."
        )
    return umat


# --- embedded in generated scripts with functions of files ---
def material_function(file, name):
    """Return the function ``name`` of a material of a Python file: a strain energy
    density function of the right Cauchy-Green deformation tensor ``C``, a tensor of
    tensortrax, e.g. ``strain_energy(C, mu)``, which ``fem.Hyperelastic``
    differentiates (#424), or a strain-based function of ``fem.MaterialStrain``,
    e.g. ``material(dε, εn, σn, ζn, E, nu, **kwargs)`` (#425)."""
    import inspect
    import runpy

    namespace = runpy.run_path(str(file))
    function = namespace.get(name)
    if not callable(function):
        # the functions defined in the file
        names = [
            key
            for key, value in namespace.items()
            if inspect.isfunction(value) and value.__module__ == "<run_path>"
        ]
        functions = f" Its functions: {', '.join(names)}." if names else ""
        raise ValueError(f"The script '{file}' has no function '{name}'.{functions}")
    return function


# --- embedded in generated scripts with linear solvers ---
def spsolve(A, b):
    """Solve a linear system with ``scipy.sparse.linalg.spsolve``, the linear solver
    of FElupe before v12."""
    from scipy.sparse import linalg

    return linalg.spsolve(A, b)


def iterative_solver(method, rtol, maxiter=None):
    """Return a linear solver ``solver(A, b)`` with an iterative method of
    ``scipy.sparse.linalg`` (``minres``, ``cg``, ``gmres`` or ``bicgstab``) and a
    relative tolerance of the norm of the residual. It raises if the method does not
    converge, so that the Newton iteration fails instead of continuing with a poor
    solution."""
    from scipy.sparse import linalg

    solve = getattr(linalg, method)

    def solver(A, b):
        x, info = solve(A, b, rtol=rtol, maxiter=maxiter)
        if info != 0:
            within = f" within maxiter={maxiter}" if maxiter else ""
            raise RuntimeError(
                f"The linear solver {method} did not converge to rtol={rtol}"
                f"{within} (info={info}). Allow more iterations (maxiter) or take a "
                "direct solver (SuperLU or spsolve)."
            )
        return x

    return solver


def single_precision(solver):
    """Return a linear solver ``solver(A, b)`` which solves in single precision
    (``float32``): the matrix, the right-hand side and the factorization need half the
    memory. The increment is returned in the precision of the right-hand side, so the
    residual forces and the convergence check of the Newton iteration stay in double
    precision (ADR 0016)."""

    def solve(A, b):
        return solver(A.astype(np.float32), b.astype(np.float32)).astype(b.dtype)

    return solve


# --- embedded in generated scripts with embedded meshes ---
def embed(mesh, value=0.0):
    """Return a mesh with one dimension more of its points, with the coordinate value
    on the new axis, e.g. a line in the plane y = value (ADR 0019)."""
    points = np.pad(mesh.points, ((0, 0), (0, 1)), constant_values=value)
    return fem.Mesh(points, mesh.cells, mesh.cell_type)


# --- embedded in generated scripts with conversions of cells ---
# the points of a cell of a cell type: the corners first, then the middle of the
# edges, of the faces and of the volume (#661)
CELL_POINTS = {
    **{"quad": 4, "quad8": 8, "quad9": 9, "triangle": 3, "triangle6": 6},
    **{"hexahedron": 8, "hexahedron20": 20, "hexahedron27": 27},
    **{"tetra": 4, "tetra10": 10},
}


def convert_cells(mesh, cell_type):
    """Return a mesh of the cells of a mesh converted into another cell type of the
    same shape (#661): with the points at the middle of the edges, of the faces and
    of the volume added (by FElupe), or trimmed. A trimmed cell keeps its first
    points, the corners or the corners and the middle of its edges, and the points
    that no cell has any more are dropped. The cells keep their order."""
    if CELL_POINTS[cell_type] < CELL_POINTS[mesh.cell_type]:
        kept = mesh.cells[:, : CELL_POINTS[cell_type]]
        points, cells = np.unique(kept, return_inverse=True)
        return fem.Mesh(mesh.points[points], cells.reshape(kept.shape), cell_type)
    if mesh.cell_type in ("quad", "triangle", "hexahedron", "tetra"):
        mesh = mesh.add_midpoints_edges()
    if cell_type in ("quad9", "hexahedron27"):
        mesh = mesh.add_midpoints_faces()
    if cell_type == "hexahedron27":
        mesh = mesh.add_midpoints_volumes()
    return mesh


# --- embedded in generated scripts with the cell tags of made meshes ---
def tags_of(mesh, *inputs, per_cell=False):
    """Return the cell tags of a mesh made by a tool of meshes with cell tags (#438):
    the tags of the inputs, concatenated like the cells of a stack, repeated per layer
    of the cells of the mesh, e.g. of an expand or a revolve, or, with ``per_cell``,
    repeated once per cell for the cells that the tool makes of it one after another,
    e.g. the triangles of a triangulation (#516). A tool that moves the points keeps
    the cells, and so their tags."""
    tags = np.concatenate([np.ravel(m.tags) for m in inputs])
    if len(tags) == 0 or len(mesh.cells) % len(tags):
        raise ValueError(
            f"The {len(mesh.cells)} cells of the mesh are no layers of the "
            f"{len(tags)} cells of its inputs, whose tags it would take."
        )
    repeats = len(mesh.cells) // len(tags)
    return np.repeat(tags, repeats) if per_cell else np.tile(tags, repeats)


# --- embedded in generated scripts with steps that switch boundaries ---
def pick(boundaries, names):
    """Return the boundaries of a step (#393): those of the names, and all boundaries
    of a load case or a symmetry plane of the names (named ``<name>/<key>``)."""
    return {k: v for k, v in boundaries.items() if k.split("/")[0] in names}


class BoundarySwitch(fem.Plugin):
    """The values of the boundaries that a step switches on (#393), those that the
    step evaluated before it does not have: the displacements of their points at the
    start of the step, or at the start of the job for the steps of ``job_start`` (of
    a boundary that was on then, its values then). A ramp of such a boundary in the
    step is relative to these values. A boundary that a step does not have is off:
    FElupe frees its degrees of freedom. One plugin for all jobs; a job that starts
    from another one (#572) takes a copy of it at the end of that job."""

    def __init__(self, job_start=()):
        self.job_start = list(job_start)
        # the names of the boundaries of the step evaluated last (None before)
        self.last = None
        # the values of the boundaries of the job at its start
        self.start = {}
        # the boundaries that the step switches on, with their values
        self.switched = {}

    @staticmethod
    def prescribed(boundary, value):
        """The values of the prescribed degrees of freedom of a boundary for its
        value: one value for all, or one per prescribed component of its points."""
        value = np.asarray(value, dtype=float)
        if value.ndim == 0:
            return np.full(boundary.dof.size, float(value))
        if value.size == boundary.dof.size:
            return value.ravel()
        return np.tile(value.ravel(), boundary.points.size)

    @staticmethod
    def displacements(boundary):
        """The displacements of the prescribed degrees of freedom of a boundary."""
        return boundary.field.values.ravel()[boundary.dof].copy()

    def before_job(self, context, state):
        self.start = {}
        for step in context.job.steps:
            for name, boundary in step.boundaries.items():
                if self.last is None or name in self.last:
                    self.start[name] = self.prescribed(boundary, boundary.value)
                else:
                    self.start[name] = self.displacements(boundary)

    def before_step(self, context, state):
        step, self.switched = context.step, {}
        for name, boundary in step.boundaries.items():
            if self.last is None or name in self.last:
                continue
            if any(step is s for s in self.job_start):
                values = self.start[name]
            else:
                values = self.displacements(boundary)
            boundary.update(values)
            self.switched[boundary] = values
        self.last = set(step.boundaries)

    def before_substep(self, context, state):
        # the ramp of a boundary switched on by the step, from its values
        for boundary, values in self.switched.items():
            if boundary in state.values:
                ramped = self.prescribed(boundary, state.values[boundary])
                state.values[boundary] = values + ramped


# --- embedded in generated scripts with Cartesian constraints ---
def base_vectors(e1, e2=None):
    """Return the rotation matrix of a Cartesian constraint (#421): its normalized base
    vectors as columns, e1, e2 and e3 = e1 x e2. Of a 2D model (e1 of two
    components), e2 is e1 turned by 90° about z."""
    e1 = np.asarray(e1, dtype=float)
    if e2 is None:
        e1 = e1 / np.linalg.norm(e1)
        return np.array([[e1[0], -e1[1]], [e1[1], e1[0]]])
    vectors = np.column_stack([e1, e2, np.cross(e1, e2)])
    return vectors / np.linalg.norm(vectors, axis=0)


# --- embedded in generated scripts with the curve of a cylindrical constraint ---
class CylindricalCurvePlugin(fem.CharacteristicCurvePlugin):
    """Record the curve of a cylindrical constraint (#422) in its directions r, theta
    and z (of a 2D model r and theta): the displacement of its first point, around the
    axis the arc length on its undeformed radius, and the sum of the forces of the
    items at its points, each in the directions of its deformed position. Of points
    on one radius R, the moment about the axis is R times the force around it."""

    def after_substep(self, context, state):
        constraint, field = self.boundary, context.substep.x
        points, dim = constraint.points, field[0].dim

        def padded(values):
            return np.pad(values, [(0, 0), (0, 3 - dim)])

        forces = sum(item.results.force for item in self.items).toarray().ravel()
        forces = padded(np.split(forces, field.offsets)[0].reshape(-1, dim)[points])
        dX = padded(constraint.mesh.points[points]) - constraint.center
        dx = dX + padded(field[0].values[points])
        axis = constraint.axis
        radial = dx - np.outer(dx @ axis, axis)
        rho = np.linalg.norm(radial, axis=1, keepdims=True)
        e_r = np.divide(radial, rho, out=np.zeros_like(radial), where=rho > 0)
        force = [np.sum(forces * e) for e in (e_r, np.cross(axis, e_r), axis)]
        # the first point: its angle about the axis, continued over the substeps
        e_r0, e_t0, _ = constraint.basis[0].T
        radius = constraint.radius[0]
        angle = np.arctan2(dx[0] @ e_t0, dx[0] @ e_r0)
        if self.x and radius > 0:
            before = self.x[-1][1] / radius
            angle += 2 * np.pi * np.round((before - angle) / (2 * np.pi))
        u = [rho[0, 0] - radius, radius * angle, (dx[0] - dX[0]) @ axis]
        self.x.append(np.array(u[:dim]))
        self.y.append(np.array(force[:dim]))
        self.res = context.substep


class CylindricalCurve(fem.CharacteristicCurve):
    """A characteristic curve of a cylindrical constraint (#422): ``x``, ``y`` and
    ``plot()`` in its directions r, theta and z, see ``CylindricalCurvePlugin``."""

    def __init__(self, steps, boundary, items, *, plugins=None):
        self.cylindrical = CylindricalCurvePlugin(boundary=boundary, items=items)
        plugins = [*(plugins or []), self.cylindrical]
        super().__init__(steps, boundary, items, plugins=plugins)
        self.plot = self.cylindrical.plot

    x = property(lambda self: self.cylindrical.x)
    y = property(lambda self: self.cylindrical.y)


# --- embedded in generated scripts with the time of the steps ---
class StepTimes:
    """The times of the substeps of a step (#683), the values of the time step item
    ``fem.TimeStep`` in the ramp of the step: ``num`` increments over the
    ``duration`` of the step from its start, after the time at its start, which is
    the time of the time step item at its first substep. So a step continues from
    the time of the steps before it, also in another job or in a job that starts
    from the end of another job (#572). Without a duration, the step takes no time:
    its time increments are zero. The ``times`` of a column of a table (#684) are
    relative to its first row."""

    def __init__(self, time_step, duration=0.0, num=0, times=None):
        self.time_step = time_step
        if times is None:
            self.times = np.linspace(0.0, duration, num + 1)
        else:
            self.times = np.asarray(times, dtype=float) - times[0]
        self.start = time_step.time_old

    def __len__(self):
        return len(self.times)

    def __getitem__(self, substep):
        if substep == 0:
            self.start = self.time_step.time_old
        return self.start + self.times[substep]


# --- embedded in generated scripts with contacts and meshes of scripts ---
def present(*items):
    """Return the items of a step that the script made: a contact between bodies of
    a section without volume is None (#429, #462), since a section of one degenerate
    cell has no faces to touch."""
    return [item for item in items if item is not None]


# --- embedded in generated scripts with jobs that start from another one ---
def recomputed_results(objects):
    """Yield the results of the items of a dict of objects that their next assembly
    computes again (#576), as pairs of the results of an item and the name of an
    attribute: the forces, the stiffness matrices, the kinematics, the stresses and
    the elasticity tensors, by far the largest part of a model. A rigid contact keeps
    its penalty in its own state (``multipliers``, FElupe 12.2), so it does not need
    the stiffness matrices of its items either."""
    names = ("force", "_force", "force_values", "_force_values", "stiffness")
    names += ("stiffness_values", "_stiffness_values", "kinematics", "gradient")
    names += ("hessian", "stress", "elasticity")
    for value in objects.values():
        results = getattr(value, "results", None)
        if not isinstance(results, fem.mechanics.Results):
            continue
        for name in names:
            if getattr(results, name, None) is not None:
                yield results, name


def state_of(namespace, exclude=()):
    """Return the state of a model, e.g. at the end of a job for the jobs that start
    from it (#572): a copy of the objects of the script with their displacements, the
    state variables of the solid bodies and the values of the boundaries. The copy
    shares the meshes and the regions, which a job does not change, and leaves out
    the results of the items that their next assembly computes again
    (:func:`recomputed_results`, #576); the modules, the classes, the functions and
    the constants of the script (in upper case) are not part of it, and neither are
    the names of ``exclude``."""
    import copy
    import types

    skip = (types.ModuleType, type, types.FunctionType, types.BuiltinFunctionType)
    objects, shared = {}, {}
    for name, value in namespace.items():
        if name.startswith("__") or name.isupper() or name in exclude:
            continue
        if isinstance(value, skip):
            continue
        objects[name] = value
        if isinstance(value, (fem.Mesh, fem.MeshContainer, fem.Region)):
            shared[id(value)] = value
    # the copy has None instead of what is computed again; the objects keep theirs,
    # also where they are shared, e.g. the deformation gradient of the state of a
    # nearly incompressible solid body, which is a part of the state
    dropped = [(r, name, getattr(r, name)) for r, name in recomputed_results(objects)]
    for results, name, _ in dropped:
        setattr(results, name, None)
    try:
        return copy.deepcopy(objects, dict(shared)), shared
    finally:
        for results, name, value in dropped:
            setattr(results, name, value)


def restored(state, exclude=()):
    """Return the objects of a state of a model (#572) as a new copy, which replaces
    those of the script: ``globals().update(restored(state, exclude=[...]))``. The
    names of ``exclude`` keep their objects, e.g. the jobs evaluated before with their
    curves. A state may be restored more than once, e.g. for two jobs that start from
    the same job."""
    import copy

    objects, shared = state
    objects = {name: value for name, value in objects.items() if name not in exclude}
    return copy.deepcopy(objects, dict(shared))


# --- embedded in generated scripts with tables of steps ---
# the delimiters of a table by the character that splits a row (None: whitespace), in
# the order in which a tie of table_format() is decided, and the first rows of a file
# of which its format is detected (#684, the rules of the measurements, ADR 0029)
TABLE_DELIMITERS = {"semicolon": ";", "tab": "\t", "comma": ",", "space": None}
TABLE_SAMPLE = 100


def table_text(data):
    """The text of the bytes of a file: UTF-8, with or without a byte order mark, or
    Latin-1 (e.g. an export of Excel with a degree or a micro sign)."""
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("latin-1")


def table_split(line, delimiter):
    """The fields of a row of a delimiter of ``TABLE_DELIMITERS``, without
    whitespace and quotes."""
    fields = line.split(TABLE_DELIMITERS[delimiter])
    return [f.strip().strip('"').strip("'").strip() for f in fields]


def table_number(field, decimal="point"):
    """The number of a field, or None if it is not a number."""
    import re

    if decimal == "comma":
        if "." in field:
            return None
        field = field.replace(",", ".")
    number = r"^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$"
    return float(field) if re.match(number, field) else None


def _table_numbers(fields, decimal):
    """The numbers of the fields of a row of numbers (None of a field that is not a
    number), or None: a row of at least two numbers, and of more numbers than other
    fields that are not empty, e.g. a column of notes."""
    values = [table_number(f, decimal) for f in fields]
    numbers = sum(v is not None for v in values)
    texts = sum(v is None and f != "" for f, v in zip(fields, values, strict=True))
    return values if numbers >= 2 and numbers > texts else None


def _table_names(header):
    """The names of the columns of the rows of the header: its last row, with the row
    before it of as many fields, e.g. names and units (``Kraft (kN)``)."""
    if not header:
        return []
    names = header[-1]
    if len(header) > 1 and len(header[-2]) == len(names):
        names = [
            f"{a} ({b})" if a and b else a or b
            for a, b in zip(header[-2], names, strict=True)
        ]
    return names


def _table_decimal(lines, delimiter):
    """The decimal separator of the rows split by a delimiter: a comma, if a number
    has a comma and none has a point, and the file is not delimited by commas."""
    import re

    if delimiter == "comma":
        return "point"
    commas = points = 0
    comma = r"^[+-]?\d*,\d+([eE][+-]?\d+)?$|^[+-]?\d+,$"
    for line in lines:
        for field in table_split(line, delimiter):
            commas += bool(re.match(comma, field))
            points += table_number(field) is not None and "." in field
    return "comma" if commas and not points else "point"


def _table_score(lines, delimiter, decimal):
    """The number of rows of numbers with the most common number of fields."""
    counts = {}
    for line in lines:
        values = _table_numbers(table_split(line, delimiter), decimal)
        if values is not None:
            counts[len(values)] = counts.get(len(values), 0) + 1
    return max(counts.values(), default=0)


def table_format(text, delimiter=None, decimal=None, skip_rows=None):
    """The format of the text of a CSV file, detected unless it is given: a dict with
    the ``delimiter`` and the ``decimal`` separator (their names), the number of
    ``header`` rows, the names of the ``columns`` (of the last row of the header) and
    the ``rows`` of fields after the header, without empty lines.

    The delimiter is the one of ``TABLE_DELIMITERS`` that splits the most of the
    first rows into the same number of numbers, a decimal comma is detected in a file
    that is not delimited by commas (a number has a comma and no point), and the rows
    before the first row of numbers are the header."""
    lines = [line for line in text.splitlines() if line.strip()]
    sample = lines[:TABLE_SAMPLE]
    if delimiter is None:
        scores = []
        for name in TABLE_DELIMITERS:
            dec = decimal or _table_decimal(sample, name)
            scores.append((_table_score(sample, name, dec), name))
        # the highest score, in the order of TABLE_DELIMITERS on a tie
        delimiter = max(scores, key=lambda s: s[0])[1]
    if decimal is None:
        decimal = _table_decimal(sample, delimiter)
    if skip_rows is None:
        skip_rows = next(
            (
                i
                for i, line in enumerate(lines)
                if _table_numbers(table_split(line, delimiter), decimal) is not None
            ),
            len(lines),
        )
    header = [table_split(line, delimiter) for line in lines[:skip_rows]]
    return {
        "delimiter": delimiter,
        "decimal": decimal,
        "header": len(header),
        "columns": _table_names(header),
        "rows": [table_split(line, delimiter) for line in lines[skip_rows:]],
    }


def table_columns(fmt, columns):
    """The values of the columns of a table (counted from 1) of its format
    (``table_format()``), one row per row of the file: the rows with a missing or
    non-numeric value in one of the columns are dropped."""
    count = max([len(fmt["columns"])] + [len(row) for row in fmt["rows"]])
    for column in columns:
        if not 1 <= column <= count:
            raise ValueError(f"The table has {count} columns, not the column {column}.")
    values = []
    for row in fmt["rows"]:
        numbers = [
            table_number(row[c - 1], fmt["decimal"]) if c <= len(row) else None
            for c in columns
        ]
        if all(n is not None and np.isfinite(n) for n in numbers):
            values.append(numbers)
    if not values:
        raise ValueError("The columns of the table have no numbers.")
    return np.array(values, dtype=float).reshape(-1, len(columns))


def read_table(file, columns, delimiter=None, decimal=None, skip_rows=None):
    """The columns of a table of a CSV file (#684), counted from 1, as an array of
    one row per substep and one column per given column. The format of the file is
    detected, unless it is given (``table_format()``)."""
    with open(file, "rb") as f:
        text = table_text(f.read())
    fmt = table_format(text, delimiter, decimal, skip_rows)
    return table_columns(fmt, columns)
