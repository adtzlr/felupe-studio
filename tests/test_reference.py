"""The command reference of the documentation is generated from the schema (#33)."""

import sys
from pathlib import Path

DOCS = Path(__file__).parents[1] / "docs"
sys.path.insert(0, str(DOCS))

from make_reference import markdown  # noqa: E402

from felupe_studio.commands import KINDS  # noqa: E402


def test_reference_is_up_to_date():
    assert (DOCS / "reference.md").read_text(encoding="utf-8") == markdown(), (
        "Run python docs/make_reference.py and commit the result."
    )


def test_reference_documents_every_command():
    text = markdown()
    for command in KINDS:
        assert f"### `{command}`" in text
        assert f"(#{command.replace('.', '')})" in text


def test_reference_types_and_kinds():
    text = markdown()
    target = (
        "| `ramp.items[].target` | name of a boundary, load case, point load, "
        "pressure, surface load, body force, Cartesian constraint or cylindrical "
        "constraint |"
    )
    assert target in text
    # of the constraints, a curve takes those in local coordinates only (#421, #422)
    assert (
        "| `curve` | name of a boundary, load case, point load, Cartesian constraint "
        "or cylindrical constraint |" in text
    )
    # a list of unique items, and the steps of a job, which may repeat one (#331)
    assert "| `select.ids` | integers ≥ 0 (at least 1, unique) | yes |" in text
    assert "| `steps` | names of steps (at least 1) | yes |" in text
    assert (
        "| `nu` (ν) | number ≥ -1, < 0.5 | yes | Poisson's ratio. Default `0.3`. |"
        in (text)
    )
    assert "#### By coordinates" in text
