"""The brand of the built app (ADR 0020) on the side of Python: the name of the app
and the command of the wheel of a brand (#606), read from the brand block of its
``index.html``. ``felupe-studio serve`` and the command of a brand say the name of
the app that they serve."""

import json
import re
from pathlib import Path

NAME = "FElupe Studio"
"""The name of the app without a built app, e.g. in a clone before its build."""

COMMANDS = ("felupe-studio", "felupe-studio-mcp")
"""The commands of the package, which every wheel has."""

BLOCK = re.compile(
    r'<script type="application/json" id="brand">(.*?)</script>', re.DOTALL
)
"""The brand block of the ``index.html`` of a built app (``app/src/vite/brand.ts``)."""


def find_app(app=None):
    """The folder of the built app: the given one, the app of the package or
    ``app/dist`` of a clone (``npm run build``)."""
    here = Path(__file__).parent
    candidates = (
        [Path(app)]
        if app
        else [here / "data" / "app", here.parents[1] / "app" / "dist"]
    )
    for folder in candidates:
        if (folder / "index.html").is_file():
            return folder
    raise FileNotFoundError(
        "The built app is missing: install a release of felupe-studio, or build "
        "the app of a clone with `npm run build` in app/, or give --app."
    )


def page_brand(dist):
    """The brand of a built app (``dist``) from the brand block of its
    ``index.html``, or an empty dictionary without one.

    Examples
    --------
    >>> import tempfile
    >>> folder = Path(tempfile.mkdtemp())
    >>> _ = (folder / "index.html").write_text(
    ...     '<script type="application/json" id="brand">'
    ...     '{"name": "Example Lab FEM", "command": "example-lab-fem"}</script>'
    ... )
    >>> page_brand(folder)["command"]
    'example-lab-fem'
    """
    index = Path(dist) / "index.html"
    if not index.is_file():
        return {}
    match = BLOCK.search(index.read_text(encoding="utf-8"))
    return json.loads(match.group(1)) if match else {}


def app_brand(app=None):
    """The brand of the app that ``serve`` would serve (:func:`find_app`), or an
    empty dictionary without a built app."""
    try:
        return page_brand(find_app(app))
    except FileNotFoundError:
        return {}


def name_of(brand):
    """The name of the app of a brand, else that of FElupe Studio."""
    return brand.get("name") or NAME


def program(argv0, brand):
    """The name of the command line in its help: the command that was started, if it
    is one of the package or the command of the brand, else ``felupe-studio`` (e.g.
    ``python -m felupe_studio.cli``).

    Examples
    --------
    >>> brand = {"command": "example-lab-fem"}
    >>> program("/venv/bin/example-lab-fem", brand)
    'example-lab-fem'
    >>> program("C:\\\\venv\\\\Scripts\\\\example-lab-fem.exe", brand)
    'example-lab-fem'
    >>> program("/venv/lib/felupe_studio/cli.py", brand)
    'felupe-studio'
    """
    name = re.split(r"[\\/]", argv0 or "")[-1].removesuffix(".exe")
    known = {COMMANDS[0], brand.get("command")}
    return name if name in known else COMMANDS[0]
