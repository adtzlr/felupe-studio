"""A mesh script of FElupe Studio: a rectangle in the xy-plane (ADR 0009).

FElupe Studio runs this script with the parameters of the model as variables, here
length, height and cells, and takes its variable mesh. In an axisymmetric model, x is
the axis of rotation and y the radius.
"""

import felupe as fem

# the parameters of the model, or these values if the script runs alone
length = globals().get("length", 10)
height = globals().get("height", 10)
cells = globals().get("cells", 4)

mesh = fem.Rectangle(b=(length, height), n=cells + 1)

# Any 2D mesh of FElupe works, e.g. a disc:
#
#     mesh = fem.Circle(radius=5, n=cells + 1)
#
# or a dict of the parts of a model, merged at the edge between them. Each part is a
# mesh script of its own with this file and its name as the Item:
#
#     top = mesh.translate(height, axis=1)
#     parts = fem.MeshContainer([mesh, top], merge=True, decimals=8)
#     mesh = {"bottom": parts.meshes[0], "top": parts.meshes[1]}
