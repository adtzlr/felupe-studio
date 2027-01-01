"""The templates of the mesh scripts that the app creates (#763, ADR 0009)."""

from importlib.resources import files

import numpy as np
import pytest

from felupe_studio._helpers import run_mesh_script

TEMPLATES = files("felupe_studio").joinpath("templates")


@pytest.mark.parametrize(
    ("name", "size", "cell_type"),
    [
        ("mesh_3d.py", {"length": 30, "width": 20, "height": 5}, "hexahedron"),
        ("mesh_2d.py", {"length": 30, "height": 5}, "quad"),
    ],
)
def test_a_template_makes_a_mesh_of_the_parameters(name, size, cell_type):
    dim = len(size)
    mesh = run_mesh_script(TEMPLATES / name, {**size, "cells": 2}, dim=dim)
    assert (mesh.cell_type, mesh.ncells) == (cell_type, 2**dim)
    np.testing.assert_allclose(np.ptp(mesh.points, axis=0), list(size.values()))
    # alone, with the values of the template
    mesh = run_mesh_script(TEMPLATES / name, {}, dim=dim)
    assert mesh.ncells == 4**dim
    np.testing.assert_allclose(np.ptp(mesh.points, axis=0), 10)
