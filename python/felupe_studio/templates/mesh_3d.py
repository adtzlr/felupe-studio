"""A mesh script of FElupe Studio: a cube (ADR 0009).

FElupe Studio runs this script with the parameters of the model as variables, here
length, width, height and cells, and takes its variable mesh.
"""

import felupe as fem

# the parameters of the model, or these values if the script runs alone
length = globals().get("length", 10)
width = globals().get("width", 10)
height = globals().get("height", 10)
cells = globals().get("cells", 4)

mesh = fem.Cube(b=(length, width, height), n=cells + 1)

# Any mesh of FElupe works, e.g. a tube, a rectangle revolved about the x-axis:
#
#     face = fem.Rectangle(a=(0, 5), b=(length, 10), n=cells + 1)
#     mesh = face.revolve(n=19, phi=360, axis=0)
#
# or a dict of the parts of a model, merged at the face between them. Each part is a
# mesh script of its own with this file and its name as the Item:
#
#     top = mesh.translate(height, axis=2)
#     parts = fem.MeshContainer([mesh, top], merge=True, decimals=8)
#     mesh = {"bottom": parts.meshes[0], "top": parts.meshes[1]}
