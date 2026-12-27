"""The contact pressure at the points of a model (#719), from the contact forces.

Every contact has the contact forces at the points of the bodies, whatever its class:
a contact between bodies (felupe-contact) or with a rigid surface. The pressure at a
point is the component of its contact force normal to the deformed surface by the
deformed area of the point: a true pressure, like the Cauchy stress.

A point of a face without an area of its own, a corner of a quadratic triangle or of a
quadrilateral with eight points, gives its force and its (zero or negative) area to the
other points of its faces and takes their mean pressure.
"""

import felupe as fem
import numpy as np

from ._helpers import BOUNDARY_REGIONS

# the smallest area of a point of a face with an area of its own, by the face
OWN = 1e-3

# a contact force acts on the face at its point with the largest normal force and on
# those within 45° of it: not on the sides of a body at the edge of its contact surface
FACING = np.cos(np.pi / 4)


def _divide(a, b):
    """Return a / b, zero where b is zero."""
    return np.divide(a, b, out=np.zeros(np.broadcast(a, b).shape), where=b != 0)


def _sum(index, values, size):
    """Return the sums of the values with the same index."""
    result = np.zeros((size, *values.shape[1:]))
    np.add.at(result, index, values)
    return result


class Surface:
    """The points of the faces on the outline of the mesh of a displacement field: the
    ``point`` and the ``face`` of every point of every face, and whether it has an area
    of its ``own``."""

    def __init__(self, field):
        mesh = field.region.mesh
        region = BOUNDARY_REGIONS[mesh.cell_type](mesh, grad=False)
        element, quadrature = region.element, region.quadrature
        self.axisymmetric = isinstance(field, fem.FieldAxisymmetric)
        self.cells = region.mesh.cells
        self.functions = np.array([element.function(q) for q in quadrature.points])
        # the points of the face of a cell, whose shape functions are not zero on it
        self.columns = np.abs(self.functions).max(axis=0) > 1e-12
        # the last direction of the cells of a boundary region leaves the face
        gradients = np.array([element.gradient(q) for q in quadrature.points])
        self.gradients = gradients[:, :, :-1]
        self.weights = quadrature.weights

        self.nfaces = len(self.cells)
        self.point = self.cells[:, self.columns].ravel()
        self.face = np.repeat(np.arange(self.nfaces), self.columns.sum())
        size = self._integrate(self._circumference(mesh.points)[..., None])
        self.own = (size > OWN * size.sum(axis=1, keepdims=True)).ravel()

    def _circumference(self, x):
        """Return the thickness of the faces at their quadrature points (faces,
        quadrature points): the circumference of an axisymmetric model, else 1."""
        if not self.axisymmetric:
            return np.ones((self.nfaces, len(self.weights)))
        return 2 * np.pi * np.einsum("ca,qa->cq", x[self.cells, 1], self.functions)

    def _integrate(self, values):
        """Integrate values at the quadrature points (faces, quadrature points,
        components) for the points of the faces."""
        shares = self.weights[:, None] * self.functions[:, self.columns]
        return np.einsum("cqi,qa->cai", values, shares)

    def areas(self, x):
        """Return the outward area vectors of the points of the faces at the
        coordinates of the points of the mesh."""
        tangents = np.einsum("cai,qaJ->Jcqi", x[self.cells], self.gradients)
        if len(tangents) == 1:
            normals = tangents[0][..., ::-1] * [1, -1]
        else:
            normals = np.cross(*tangents[::-1])
        areas = self._integrate(normals * self._circumference(x)[..., None])
        return areas.reshape(-1, x.shape[1])


def pressure(forces, x, surfaces):
    """Return the contact pressure at the points of a model.

    Parameters
    ----------
    forces : ndarray of shape (npoints, dim)
        The contact forces at the points of a contact.
    x : ndarray of shape (npoints, dim)
        The deformed coordinates of the points.
    surfaces : list of Surface
        The surfaces of the bodies.

    Returns
    -------
    ndarray of shape (npoints,)
        The contact pressure, zero at the points without a contact force.
    """
    npoints = len(x)
    offsets = np.cumsum([0, *(s.nfaces for s in surfaces)])
    nfaces = offsets[-1]
    point = np.concatenate([s.point for s in surfaces])
    face = np.concatenate([s.face + n for s, n in zip(surfaces, offsets, strict=False)])
    own = np.concatenate([s.own for s in surfaces])
    areas = np.concatenate([s.areas(x) for s in surfaces])

    # the areas of the own points, with those of the other points of their faces
    count = _sum(face, own.astype(float), nfaces)
    area = _sum(face, areas, nfaces)
    size = np.linalg.norm(area, axis=1)
    moved = _divide(_sum(face, areas * ~own[:, None], nfaces), count[:, None])
    areas = (areas + moved[face]) * own[:, None]

    # the points of the faces on which their contact forces act
    unit = _divide(area, size[:, None])
    normal = np.einsum("ki,ki->k", forces[point], unit[face]) * own
    largest = np.zeros(npoints)
    np.maximum.at(largest, point, normal)
    first = (normal > 0) & (normal == largest[point])
    direction = _sum(point, unit[face] * first[:, None], npoints)
    direction = _divide(direction, np.linalg.norm(direction, axis=1, keepdims=True))
    facing = np.einsum("ki,ki->k", unit[face], direction[point])
    loaded = (normal > 0) & (facing > FACING)
    count_loaded = _sum(face, loaded.astype(float), nfaces)

    # the forces, with those of the other points of the loaded faces
    weight = size[face] * (~own & (count_loaded[face] > 0))
    share = _divide(weight, _sum(point, weight, npoints)[point])
    moved = _sum(face, forces[point] * share[:, None], nfaces)
    moved = _divide(moved, count[:, None])[face] * own[:, None]
    forces = forces + _sum(point, moved, npoints)

    # the normal force by the area, and the means of the faces at their other points
    areas = _sum(point, areas * loaded[:, None], npoints)
    result = _divide(
        np.einsum("ai,ai->a", forces, areas), np.einsum("ai,ai->a", areas, areas)
    )
    mean = _divide(_sum(face, result[point] * loaded, nfaces), count_loaded)
    return result + _sum(point, mean[face] * share, npoints)
