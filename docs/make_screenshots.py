"""Make the screenshots of the user guide and the README from the samples.

Build the app first (``cd app && npm run build``), then run from the repository
root::

    pip install playwright pillow
    playwright install chromium
    python docs/make_screenshots.py

The script serves ``app/dist``, opens the sample *Bar of two materials*, solves it
with Python in the browser (the first start downloads Pyodide) and writes small PNGs
to ``docs/images``: the model, the results and a pressure on a face
set. Then it opens three samples of version 0.4: the parameters of the sandwich
spring (the dialog when it is opened), the results of the plate with a hole (a 2D
model) and of the spring with end stops (contact), two of version 0.5: the engine
mount (its soft body in contact with itself) with the stresses at the
points and the elastic-plastic plate with a hole (the equivalent plastic strain), one
of version 0.6: the expressions of the step of the sandwich spring, two of version
0.7: the bushing made with the mesh tools, its revolved mesh with the tools in the
browser and its section in the xy-plane, one of version 0.8: the bushing with the
Mullins effect after its load cycle, and three of version 0.9: the range of
the contour of the soft body of the bushing with steel sleeves, and the same in the
light theme, for a report, with the own colors of its sections, and two of version
0.10: the profile of a buffer stacked from three rectangles with the mesh tools and
revolved, and the bushing with steel sleeves cut through its axis, with the sleeves
in one color, and three of version 0.11: the elastic-plastic plate with a hole with
the plasticity of FElupe as a strain-based function of a file (the code of the
guide), the menu *Nearly incompressible* of the bushing with steel sleeves, and the
bushing turned about its axis by a cylindrical constraint of its inner sleeve, and two
of version 0.12: the contact between bodies of the mount on a plate, selected
with its two surfaces, its form and the menu *Contact*, and its results, the plate
bent under the mount.

Two of version 0.14: the curve card of the mount on a plate with the curve of
the plate, a body of its contact (``body-curve.png``), and on a phone the toolbar of
the view of the results, scrolled, with its faded edges (``toolbar-phone.png``);
``--only v0.14`` makes only these.

One of version 0.15: on a phone the properties of a boundary of the first sample
as a sheet over the view, and the history of the commands as a sheet, side by
side (``sheets.png``, needs Pillow); ``--only v0.15`` makes only it.

One of version 0.16: the bushing made with mesh tools after *Solve twist* ran its
two jobs and ``twist`` again from the kept end of ``cycle``, with the menu of *Solve*
beside the job panel (``jobs.png``); ``--only v0.16`` makes only it.

One of version 0.13: the curve card of the bushing made with mesh tools with its
choice *Curve of* at a control point (``point-curve.png``). ``--only v0.13`` makes
only it, e.g. to leave the other pictures as they are.

A second browser context of a phone in portrait (390 × 844) makes the picture of the
compact layout of version 0.9: the model and the results with the curve, side by
side (``phone.png``, needs Pillow).

The app loads Pyodide and its packages from the CDN (cdn.jsdelivr.net): the script
needs it, a stub of the runtime would not show the real versions and load times.
``--pyodide <folder>`` serves them from a folder instead, e.g. ``pyodide/`` of the
release ``pyodide-<version>.tar.bz2`` of Pyodide on GitHub (the version of
``app/package.json``; numpy, scipy, rich and libopenblas are enough), if the CDN is
not reachable.

With ``felupe-studio[serve,mcp]`` installed, it also makes the picture of an agent
on the open app (``felupe-studio serve --agent``, version 0.6): the agent opened a
sample and wrote a mesh script, which the user reads before it runs.

``--theme light`` makes them in the light theme (#375), e.g. into another folder with
``--out``; the default is the dark theme, the default of the app. ``CHROME`` is the
path of another Chrome, like for the browser tests.
"""

import argparse
import functools
import http.server
import json
import os
import re
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).parent.parent
SAMPLE = "Bar of two materials"
SIZE = {"width": 1280, "height": 800}
PHONE = {"width": 390, "height": 844}
READY = "text=/FElupe [0-9.]+ ready/"
GUIDE = ROOT / "docs" / "guide.md"
THEMES = ("dark", "light")


def shrink(path):
    """Reduce a PNG to 256 colors (if Pillow is installed): the UI has few."""
    try:
        from PIL import Image
    except ImportError:
        return
    with Image.open(path) as image:
        small = image.convert("RGB").quantize(colors=256, method=Image.FASTOCTREE)
    small.save(path, optimize=True)


def report(path):
    """Print the name (in the repository) and the size of a written picture."""
    name = path.relative_to(ROOT) if path.is_relative_to(ROOT) else path
    print(f"{name}: {path.stat().st_size // 1024} kB")


def prepare(context, theme):
    """The app of a browser context in a theme, without the tip about picking of the
    first visit."""
    context.add_init_script(
        "localStorage.setItem('felupe-studio.tip.pick', 'seen');"
        f"localStorage.setItem('felupe-studio.theme', '{theme}')"
    )


def capture(context, url, out, theme="dark"):
    """Open the app at ``url`` in a browser context and write the screenshots."""
    out.mkdir(parents=True, exist_ok=True)
    prepare(context, theme)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def shot(name):
        page.wait_for_timeout(800)
        path = out / f"{name}.png"
        page.screenshot(path=str(path))
        shrink(path)
        report(path)

    page.goto(url)
    page.wait_for_selector(READY, timeout=300_000)
    open_welcome(page)
    page.wait_for_selector("text=two-materials.felupe.zip")

    # the model with the boundary that pulls the bar selected
    browser = page.get_by_role("navigation", name="Model browser")
    browser.get_by_text("pull", exact=True).click()
    shot("model")

    # the results: von Mises stress with its minimum and maximum, and the curve
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Solve").first.click()
    page.get_by_role("button", name="Show results").click(timeout=300_000)
    page.wait_for_timeout(1500)
    page.locator(".results-controls select").first.select_option("stress_mises")
    page.wait_for_timeout(1500)
    page.get_by_role("button", name="Min/Max").click()
    shot("results")

    # a face set of the top face and a pressure on it
    page.get_by_role("button", name="Model", exact=True).click()
    page.keyboard.press("Escape")
    page.keyboard.press("1")  # the default view
    canvas = page.locator("canvas.fv-gl").first.bounding_box()
    x, y = canvas["x"] + canvas["width"] * 0.55, canvas["y"] + canvas["height"] * 0.42
    page.mouse.click(x, y)
    page.get_by_role("button", name="Create face set").click()
    page.get_by_role("dialog").get_by_role("button", name="Create").click()
    page.get_by_role("tab", name="Loads & BCs").click()
    page.get_by_role("button", name=re.compile("^Pressure")).click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_role("textbox", name=re.compile("^Pressure")).fill("0.1")
    dialog.get_by_role("button", name="Create").click()
    shot("pressure")

    def open_sample(title, file):
        """Open a sample from File ▸ Samples…, replacing the current model (after
        asking, if it has changes); a sample with parameters asks for them first."""
        page.keyboard.press("Escape")
        page.get_by_role("button", name="File", exact=True).click()
        page.get_by_role("menuitem", name="Samples…").click()
        # by its title, which the description of another sample may name
        heading = page.get_by_role("heading", name=title, exact=True)
        card = page.get_by_role("dialog").locator("li").filter(has=heading)
        card.get_by_role("button", name="Open").click()
        confirm = page.get_by_role("dialog", name="Open project")
        parameters = page.get_by_role("dialog", name=re.compile("^Parameters"))
        opened = page.get_by_text(file, exact=True)
        confirm.or_(parameters).or_(opened).first.wait_for()
        if confirm.is_visible():
            confirm.get_by_role("button", name="Open", exact=True).click()

    def solve(substep=None, quantity=None, job=None):
        """Solve the model and show the results of a substep (counted from 0, default
        the last) of a job (default the one that is shown first)."""
        # from the Model workspace, whose job panel offers the results
        page.get_by_role("button", name="Model", exact=True).click()
        page.get_by_role("button", name="Solve").first.click()
        page.get_by_role("button", name="Show results").click(timeout=300_000)
        page.wait_for_timeout(1500)
        controls = page.locator(".results-controls")

        def field(name):
            """The select of a field of the results, by its label."""
            label = controls.locator("label.field")
            return label.filter(has=page.get_by_text(name, exact=True)).locator(
                "select"
            )

        if job:
            field("Job").select_option(job)
        if quantity:
            field("Contour").select_option(quantity)
        if substep is not None:
            controls.locator(".substep input").fill(str(substep))
        page.wait_for_timeout(1500)

    # the parameters of the sandwich spring when it is opened, then its model
    open_sample("Sandwich spring with parameters", "sandwich-spring.felupe.zip")
    dialog = page.get_by_role("dialog", name=re.compile("^Parameters"))
    dialog.locator("#parameter-layers").fill("4")
    page.set_viewport_size({**SIZE, "height": 960})  # the whole dialog
    shot("parameters")
    page.set_viewport_size(SIZE)
    dialog.get_by_role("button", name="Open", exact=True).click()
    page.wait_for_selector("text=sandwich-spring.felupe.zip")

    # a 2D model: the largest principal stress at the hole of the elastic-plastic
    # plate at the end of its loading (substep 0 is the start)
    open_sample("Elastic-plastic plate with a hole", "plastic-plate.felupe.zip")
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.wait_for_selector("text=plastic-plate.felupe.zip")
    solve(substep=10, quantity="stress_max")
    show(page, "Curve", False)  # the whole plate
    shot("plane-strain")

    # contact: the spring with end stops at the end of its compression
    open_sample(
        "Hyperelastic spring with end stops",
        "hyperelastic-spring.felupe.zip",
    )
    page.wait_for_selector("text=hyperelastic-spring.felupe.zip")
    solve(substep=4, quantity="strain_max")
    show(page, "Curve", True)
    # the plates in the middle without labels
    set_pressed(page.get_by_role("button", name="Min/Max"), False)
    shot("contact")

    # v0.5: the engine mount in plane strain, its soft body in contact with
    # itself across its cavities (#556), at the end of the horizontal shift by 8 mm
    # (substep 0 is the start), where its arms touch the soft body beside them; the von
    # Mises stress at the points, the means of the cells (a smooth contour)
    open_sample("Engine mount", "engine-mount.felupe.zip")
    page.wait_for_selector("text=engine-mount.felupe.zip")
    solve(substep=8, quantity="stress_mises", job="horizontal")
    contour_settings(page).get_by_label("Values at").select_option("mean")
    page.keyboard.press("Escape")
    show(page, "Curve", True)
    shot("engine-mount")

    # v0.6: the expressions of the parameters in the step of the sandwich spring: the
    # shear is half of the height of the soft layers, the increments two per cell
    open_sample("Sandwich spring with parameters", "sandwich-spring.felupe.zip")
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.wait_for_selector("text=sandwich-spring.felupe.zip")
    page.get_by_role("button", name="Model", exact=True).click()
    browser = page.get_by_role("navigation", name="Model browser")
    browser.get_by_text("shearing", exact=True).click()
    page.get_by_text("= 12 mm").first.wait_for()
    shot("expressions")

    # v0.7: the mesh tools, the bushing of ex05 made with them: the revolved mesh of
    # the soft body with the meshes it is made of below it in the browser, then the
    # section in the xy-plane, construction meshes, with the form of the runouts
    open_sample("Bushing made with mesh tools", "bushing-tools.felupe.zip")
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.wait_for_selector("text=bushing-tools.felupe.zip")
    browser = page.get_by_role("navigation", name="Model browser")
    browser.get_by_text("soft_mesh", exact=True).click()
    page.wait_for_timeout(2000)  # the meshes of the tools are made in the worker
    page.mouse.move(500, 20)  # not over a row of the browser
    shot("mesh-tools")
    page.keyboard.press("Escape")
    for name in ["soft_mesh", "inner_sleeve", "outer_sleeve"]:
        hide(browser, name)
    for name in ["runouts", "inner_section", "outer_section"]:
        browser.get_by_role("button", name=f"Show {name}").click()
    browser.get_by_text("runouts", exact=True).click()
    page.keyboard.press("2")  # the xy-plane
    page.mouse.move(500, 20)
    shot("mesh-section")

    # v0.5: plasticity, the elastic-plastic plate with a hole back at the start: the
    # equivalent plastic strain and the curve of the loading and the unloading
    open_sample("Elastic-plastic plate with a hole", "plastic-plate.felupe.zip")
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.wait_for_selector("text=plastic-plate.felupe.zip")
    solve(quantity="plastic_strain")
    contour_settings(page).get_by_label("Values at").select_option("cells")
    page.keyboard.press("Escape")
    show(page, "Curve", True)
    shot("plasticity")

    # v0.11: the plasticity of FElupe as a strain-based function of a file (#425),
    # the file of the guide, whose arguments are fields of the material
    shot_material_script(page, shot)

    # v0.8: the Mullins effect, the bushing back at the start after
    # its first load cycle: the maximum strain energy density that the soft body keeps,
    # and the curve of the softer second loading (#346), of the job cycle (#556)
    open_sample("Bushing made with mesh tools", "bushing-tools.felupe.zip")
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.wait_for_selector("text=bushing-tools.felupe.zip")
    solve(substep=13, quantity="mullins_energy", job="cycle")
    show(page, "Curve", True)
    shot("mullins")

    # v0.9: the range of a contour from chosen sections (#377), the bushing with steel
    # sleeves, whose soft body is one color at the low end of a scale set by the steel
    # otherwise: the contour settings with the range of soft_body, at the end of the
    # job twist
    solve(quantity="stress_mises", job="twist")
    show(page, "Curve", False)
    show(page, "Undeformed", False)
    # the extremes of the soft body, which match the scale
    set_pressed(page.get_by_role("button", name="Min/Max"), True)
    settings = contour_settings(page)
    settings.get_by_label("soft_body", exact=True).check()
    shot("range-of-sections")

    # v0.10: a cut through the model (#395)
    page.keyboard.press("Escape")
    shot_cut(page, shot)

    # the light theme for a report (#375): the same view on white
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Theme", exact=True).click()
    page.get_by_role("menuitemradio", name=re.compile("^Light")).click()
    shot("light")

    # own colors of the sections (#376): the soft body in black, the steel in gray
    page.get_by_role("button", name="Model", exact=True).click()
    browser = page.get_by_role("navigation", name="Model browser")
    colors = [("soft_body", "#2b2d42")]
    colors += [(name, "#a3a8ad") for name in ["inner_steel", "outer_steel"]]
    for name, color in colors:
        browser.get_by_text(name, exact=True).click()
        page.get_by_role("textbox", name="Color", exact=True).fill(color)
        page.get_by_role("button", name="Apply", exact=True).click()
    page.keyboard.press("Escape")
    # the sleeves without the symbols of the boundary, the constraint and the points
    for name in ["fixed", "connect", "inner", "outer"]:
        hide(browser, name)
    page.get_by_label("Color by").select_option("section")
    page.mouse.move(500, 20)
    shot("section-colors")

    # v0.10: a profile stacked into one mesh with the mesh tools (#394), in the theme
    # of the pictures again; the last ones made with the command line, as its
    # message stays
    page.get_by_role("button", name="Theme", exact=True).click()
    page.get_by_role("menuitemradio", name=re.compile(f"^{theme.title()}")).click()
    shot_stack(page, shot)

    # v0.11: the ways of u-p-J (#420), the menu Nearly incompressible with the
    # section of the soft body of the bushing, and the bushing turned about its axis by
    # a cylindrical constraint of its inner sleeve (#422)
    open_sample("Bushing made with mesh tools", "bushing-tools.felupe.zip")
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.wait_for_selector("text=bushing-tools.felupe.zip")
    page.get_by_role("button", name="Model", exact=True).click()
    browser = page.get_by_role("navigation", name="Model browser")
    browser.get_by_text("soft_body", exact=True).click()
    page.get_by_role("tab", name="Sections").click()
    page.get_by_role("button", name="Nearly incompressible").click()
    page.get_by_role("menu", name="Nearly incompressible").wait_for()
    shot("formulations")
    page.keyboard.press("Escape")
    shot_torsion(page, shot, solve)

    # v0.12: a contact between bodies (#462) with friction (#463), the mount
    # pressed onto a plate
    open_sample("Hyperelastic mount on a plate", "mount-on-plate.felupe.zip")
    page.wait_for_selector("text=mount-on-plate.felupe.zip")
    shot_mount(page, shot, solve)

    if errors:
        raise RuntimeError(f"Errors of the page: {errors}")


def command(page, kind, done="Created", **fields):
    """A command of the command line, and wait until it is done, e.g. its object is
    made."""
    line = page.get_by_label("Command", exact=True)
    # behind its button (#527): opened for the command and closed again, so that
    # the pictures show the app as it starts
    closed = not line.is_visible()
    toggle = page.get_by_role("button", name="Command line")
    if closed:
        toggle.click()
    line.fill(f"{kind} {json.dumps(fields)}" if fields else kind)
    line.press("Enter")
    name = fields.get("name", kind.split()[-1])
    page.get_by_text(f"{done} {name}.").first.wait_for(timeout=60_000)
    if closed:
        toggle.click()


def guide_code(phrase):
    """The first block of Python code of the guide after a phrase."""
    text = GUIDE.read_text(encoding="utf-8")
    code = re.search(r"```python\n(.*?)```", text[text.index(phrase) :], re.S)
    return code.group(1)


def shot_material_script(page, shot):
    """The plasticity of FElupe as a strain-based function of a file (#425), the
    code of the guide, in the sample *Elastic-plastic plate with a hole*: the
    properties of the material with the arguments of the function as fields, its
    state variables and what the file made."""
    folder = tempfile.TemporaryDirectory()
    path = Path(folder.name) / "plasticity.py"
    path.write_text(guide_code("the plasticity of FElupe as a file"), encoding="utf-8")
    page.get_by_role("button", name="Model", exact=True).click()
    page.get_by_role("tab", name="Materials").click()
    page.get_by_role("button", name="User-defined").click()
    page.get_by_role("menuitem", name="Strain-based function (Python)").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Name", exact=True).fill("steel_file")
    dialog.get_by_label("Script", exact=True).fill("plasticity.py")
    dialog.get_by_role("button", name="Create").click()
    properties = page.get_by_role("region", name="Properties")
    properties.get_by_text("not loaded").wait_for()
    page.get_by_test_id("mesh-file").set_input_files(str(path))
    properties.get_by_label("E", exact=True).wait_for(timeout=60_000)
    values = {"E": "210000", "nu": "0.3", "σy": "250", "K": "1000"}
    for name, value in values.items():
        properties.get_by_label(name, exact=True).fill(value)
    properties.get_by_label("State variables", exact=True).fill("(1, (3, 3))")
    properties.get_by_role("button", name="Apply").click()
    properties.get_by_text(
        "umat: MaterialStrain(material) · 10 state variables"
    ).wait_for(timeout=60_000)
    folder.cleanup()
    # the whole properties, from what the file made to the framework
    page.set_viewport_size({**SIZE, "height": 1120})
    properties.hover()
    page.mouse.wheel(0, -5000)
    page.mouse.move(500, 20)
    shot("material-script")
    page.set_viewport_size(SIZE)


def shot_torsion(page, shot, solve):
    """The bushing with steel sleeves turned by 30° about its axis by a cylindrical
    constraint of its inner sleeve (#422), held radially and along the axis, instead
    of its multi-point constraint: the von Mises stress of the soft body cut through the
    axis, the sleeves in one color, and the curve of the force around the axis over
    the arc length on the radius 25 of the sleeve."""
    # twist first: it starts from the end of cycle (#572)
    jobs = ["twist", "cycle"]
    steps = ["load", "unload", "further", "release", "loading"]
    boundaries = ["radial", "hold", "torsion", "cardanic", "lock"]
    for name in jobs + steps + boundaries:
        command(page, f"delete {name}", done="Deleted")
    for name in ["connect", "center", "turn"]:
        command(page, f"delete {name}", done="Deleted")
    command(
        page,
        "cylindrical.add",
        name="twist",
        points="inner",
        axis=[1, 0, 0],
        constrained=["r", "theta", "z"],
        multiplier=100000,
    )
    # 30° on the radius 25: the arc length 25 π / 6
    ramp = {"num": 6, "items": [{"target": "twist", "end": [0, 13.09, 0]}]}
    command(page, "step.add", name="turning", ramp=ramp)
    command(page, "job.add", name="job", steps=["turning"], curve="twist")
    solve(quantity="stress_mises")
    show(page, "Curve", True)
    show(page, "Undeformed", False)
    for name in ["Min/Max", "Constraints", "Points"]:
        toggle = page.get_by_role("button", name=name, exact=True)
        if toggle.count():
            set_pressed(toggle, False)
    settings = contour_settings(page)
    settings.get_by_label("soft_body", exact=True).check()
    page.keyboard.press("Escape")
    others(page, "One color")
    view = page.get_by_role("main", name="Results")
    view.get_by_role("combobox", name="Cut").select_option("z")
    page.evaluate("document.activeElement.blur()")
    page.keyboard.press("1")
    page.mouse.move(500, 20)
    shot("torsion")


def shot_mount(page, shot, solve):
    """The mount pressed onto a plate that bends (#464): its contact between
    bodies selected, with its form and the faces of its two surfaces, the bottom of
    the mount and the top of the plate, and the menu *Contact* of Loads & BCs with
    both kinds of contact (``contact-bodies.png``). Then the von Mises stress at the
    end, of the plate bent under the mount, and the force-displacement curve
    (``mount.png``). The point sets and the boundaries are hidden, so that the
    surfaces show; the bottom of the mount is beneath it."""
    page.get_by_role("button", name="Model", exact=True).click()
    browser = page.get_by_role("navigation", name="Model browser")
    hidden = ["edge_x", "edge_y", "plate_top", "mount_bottom", "top"]
    for name in [*hidden, "clamped_x", "clamped_y", "held", "press"]:
        hide(browser, name)
    browser.get_by_text("contact", exact=True).click()
    page.get_by_role("tab", name="Loads & BCs").click()
    page.get_by_role("button", name="Contact", exact=True).click()
    page.get_by_role("menu", name="Contact").wait_for()
    shot("contact-bodies")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    solve(quantity="stress_mises")
    show(page, "Curve", True)
    show(page, "Undeformed", False)
    for name in ["Min/Max", "Constraints", "Points"]:
        toggle = page.get_by_role("button", name=name, exact=True)
        if toggle.count():
            set_pressed(toggle, False)
    page.evaluate("document.activeElement.blur()")
    page.keyboard.press("1")
    page.mouse.move(500, 20)
    shot("buffer")


def shot_stack(page, shot):
    """A profile stacked into one mesh with the mesh tools (#394): the L of a soft
    buffer with a flange, of three rectangles stacked with the form of *Stack* and
    revolved at once, by 270 degrees, so that the profile shows. The stack is
    selected, with its form and the meshes it is made of below it in the browser."""
    page.keyboard.press("Escape")
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="New project").click()
    confirm = page.get_by_role("dialog", name="New project")
    confirm.or_(page.get_by_text("untitled.felupe.json")).first.wait_for()
    if confirm.is_visible():
        confirm.get_by_role("button", name="New project").click()

    units = {"length": "mm", "force": "N"}
    command(page, "model.settings", name="settings", units=units)
    # the stem along the axis x, the flange at its end and the rim above it
    for name, a, b, n in [
        ("stem", [0, 10], [30, 20], [7, 3]),
        ("flange", [30, 10], [40, 20], [3, 3]),
        ("rim", [30, 20], [40, 35], [3, 4]),
    ]:
        parameters = {"a": a, "b": b, "n": n}
        command(
            page, "mesh.generate", name=name, tool="Rectangle", parameters=parameters
        )
    page.get_by_role("button", name="Operations").click()
    page.get_by_role("menuitem", name="Stack", exact=True).click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Name", exact=True).fill("profile")
    dialog.get_by_role("button", name="Create").click()
    # by meshes, the color by of a view before may be by sections
    page.get_by_label("Color by").select_option("mesh")
    browser = page.get_by_role("navigation", name="Model browser")
    profile = browser.get_by_text("profile", exact=True)
    profile.wait_for()
    revolve = {"n": 19, "phi": 270, "axis": "x"}
    command(
        page,
        "mesh.generate",
        name="buffer",
        tool="revolve",
        inputs=["profile"],
        parameters=revolve,
    )
    profile.click()
    page.wait_for_timeout(2000)  # the meshes of the tools are made in the worker
    page.mouse.move(500, 20)
    shot("stack")


def shot_cut(page, shot):
    """The shown results cut at z = 0, e.g. the bushing through its axis: the von
    Mises stress of the soft body between the sleeves, which are in one color (#396),
    without the constraint, the control points and the extremes, which are in the
    hidden half (#395). Then the results as before."""
    view = page.get_by_role("main", name="Results")
    toggles = [
        page.get_by_role("button", name=name, exact=True)
        for name in ["Min/Max", "Constraints", "Points"]
    ]
    pressed = [toggle.get_attribute("aria-pressed") == "true" for toggle in toggles]
    for toggle in toggles:
        set_pressed(toggle, False)
    others(page, "One color")
    cut = view.get_by_role("combobox", name="Cut")
    cut.select_option("z")
    # the default view, without the focus ring of a toggle
    page.evaluate("document.activeElement.blur()")
    page.keyboard.press("1")
    page.mouse.move(500, 20)
    shot("cut")
    cut.select_option("")
    others(page, "Contour")
    for toggle, was in zip(toggles, pressed, strict=True):
        set_pressed(toggle, was)


def contour_settings(page):
    """Open the contour settings, once they close with Escape: they take the focus
    when they listen for it, also when what follows changes nothing, e.g. the range
    of a section that an earlier picture chose."""
    page.get_by_role("button", name="Contour settings").click()
    settings = page.get_by_role("dialog", name="Contour settings")
    page.wait_for_function(
        "document.activeElement?.closest('[role=dialog]')?.getAttribute('aria-label')"
        " === 'Contour settings'"
    )
    return settings


def others(page, mode):
    """Draw the other sections of a range of chosen sections with their contour, in
    one color or not at all (*Other sections* of the contour settings, #396)."""
    group = contour_settings(page).get_by_role("group", name="Other sections")
    group.get_by_role("radio", name=mode).check()
    page.keyboard.press("Escape")


def hide(browser, name):
    """Hide an object of the browser by its eye, which a shown object has on hover
    on the desktop (#524)."""
    browser.get_by_role("treeitem", name=name, exact=True).first.hover()
    browser.get_by_role("button", name=f"Hide {name}", exact=True).click()


def set_pressed(button, pressed):
    """Press a toggle button of the toolbar, or release it."""
    if (button.get_attribute("aria-pressed") == "true") != pressed:
        button.click()


def show(page, name, shown):
    """Press a toggle button of the results, e.g. Curve (#529), or release it."""
    set_pressed(page.get_by_role("button", name=name, exact=True), shown)


def open_sample(page, title, file):
    """Open a sample from File ▸ Samples…, replacing the current model."""
    page.keyboard.press("Escape")
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    heading = page.get_by_role("heading", name=title, exact=True)
    card = page.get_by_role("dialog").locator("li").filter(has=heading)
    card.get_by_role("button", name="Open").click()
    confirm = page.get_by_role("dialog", name="Open project")
    parameters = page.get_by_role("dialog", name=re.compile("^Parameters"))
    opened = page.locator(f"text={file}")
    # a sample without parameters opens at once
    confirm.or_(parameters).or_(opened).first.wait_for()
    if confirm.is_visible():
        confirm.get_by_role("button", name="Open", exact=True).click()
        parameters.or_(opened).first.wait_for()
    if parameters.is_visible():
        parameters.get_by_role("button", name="Open", exact=True).click()
    opened.first.wait_for()


def capture_point_curve(context, url, out, theme="dark"):
    """The curve of a control point (v0.13, #472): the force of the control point
    ``turn`` of the bushing with steel sleeves in its job twist over its
    displacement, with the choice *Curve of* in the curve card
    (``point-curve.png``)."""
    out.mkdir(parents=True, exist_ok=True)
    prepare(context, theme)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    page.wait_for_selector(READY, timeout=300_000)
    open_sample(page, "Bushing made with mesh tools", "bushing-tools.felupe.zip")
    page.get_by_role("button", name="Solve").first.click()
    page.get_by_role("button", name="Show results").click(timeout=300_000)
    page.wait_for_timeout(1500)
    controls = page.locator(".results-controls")
    job = controls.locator("label.field").filter(
        has=page.get_by_text("Job", exact=True)
    )
    job.locator("select").select_option("twist")
    page.wait_for_timeout(1500)
    page.locator(".results-controls select").filter(
        has=page.locator("option[value=stress_mises]")
    ).select_option("stress_mises")
    show(page, "Curve", True)
    show(page, "Undeformed", False)
    page.get_by_label("Curve of").select_option("turn")
    page.evaluate("document.activeElement.blur()")
    page.keyboard.press("1")
    page.mouse.move(500, 20)
    page.wait_for_timeout(1500)
    path = out / "point-curve.png"
    page.screenshot(path=str(path))
    shrink(path)
    report(path)
    if errors:
        raise RuntimeError(f"Errors of the page: {errors}")


def capture_body_curve(context, url, out, theme="dark"):
    """The curve of a body of a contact between bodies (v0.14, #494): the resultant
    contact force on the plate of the mount over its mean displacement, with
    its choice *Curve of* in the curve card (``body-curve.png``)."""
    out.mkdir(parents=True, exist_ok=True)
    prepare(context, theme)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    page.wait_for_selector(READY, timeout=300_000)
    open_sample(page, "Hyperelastic mount on a plate", "mount-on-plate.felupe.zip")
    page.get_by_role("button", name="Solve").first.click()
    page.get_by_role("button", name="Show results").click(timeout=300_000)
    page.wait_for_timeout(1500)
    page.locator(".results-controls select").first.select_option("stress_mises")
    show(page, "Curve", True)
    show(page, "Undeformed", False)
    choice = page.get_by_label("Curve of")
    body = choice.locator("option", has_text="(body)").first
    choice.select_option(body.get_attribute("value"))
    page.evaluate("document.activeElement.blur()")
    page.keyboard.press("1")
    page.mouse.move(500, 20)
    page.wait_for_timeout(1500)
    path = out / "body-curve.png"
    page.screenshot(path=str(path))
    shrink(path)
    report(path)
    if errors:
        raise RuntimeError(f"Errors of the page: {errors}")


def capture_toolbar(context, url, out, theme="dark"):
    """The toolbar of the view on a phone in portrait (v0.14, #502): one row that a
    finger pans, with its edges faded while there are more buttons behind them, panned
    to the middle (``toolbar-phone.png``)."""
    prepare(context, theme)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    page.wait_for_selector(READY, timeout=300_000)
    # a model with constraints, whose toolbar has more buttons than fit
    open_welcome(page, "Bushing made with mesh tools")
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for()
    page.get_by_role("button", name="Solve").first.click()
    page.get_by_role("button", name="Show results").click(timeout=300_000)
    page.wait_for_timeout(1500)
    # the twist after the load cycle, in More controls
    more = page.get_by_role("button", name="More controls")
    more.click()
    job = page.locator(".results-controls label.field").filter(
        has=page.get_by_text("Job", exact=True)
    )
    job.locator("select").select_option("twist")
    more.click()
    page.wait_for_timeout(1500)
    page.locator(".results-controls select").first.select_option("stress_mises")
    # the tip of the long press is not the subject of the picture
    tip = page.get_by_role("note", name="Tip")
    if tip.count():
        tip.get_by_role("button").click()
    toolbar = page.get_by_role("toolbar", name="View")
    toolbar.get_by_role("button", name="Fit", exact=True).click()
    toolbar.evaluate(
        "e => e.scrollTo(Math.round((e.scrollWidth - e.clientWidth) / 2), 0)"
    )
    page.wait_for_timeout(1500)
    path = out / "toolbar-phone.png"
    page.screenshot(path=str(path))
    shrink(path)
    report(path)
    if errors:
        raise RuntimeError(f"Errors of the page: {errors}")


def open_welcome(page, title=SAMPLE):
    """Open a sample from the list of the welcome panel."""
    welcome = page.get_by_role("region", name="Welcome to FElupe Studio")
    sample = welcome.locator("li", has_text=title)
    sample.get_by_role("button", name="Open").click()


def capture_phone(context, url, out, theme="dark"):
    """The app on a phone in portrait (v0.9, #378): the model and the results with
    the curve below the view, side by side in one picture."""
    try:
        from PIL import Image
    except ImportError:
        print("phone.png: skipped, needs Pillow")
        return
    import io

    prepare(context, theme)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    page.wait_for_selector(READY, timeout=300_000)
    open_welcome(page)
    page.get_by_text("0 issues", exact=True).wait_for()
    page.wait_for_timeout(800)
    shots = [page.screenshot()]

    # the results: the von Mises stress, and the curve turned on in More controls
    page.get_by_role("button", name="Solve").first.click()
    page.get_by_role("button", name="Show results").click(timeout=300_000)
    page.wait_for_timeout(1500)
    page.locator(".results-controls select").first.select_option("stress_mises")
    more = page.get_by_role("button", name="More controls")
    more.click()
    show(page, "Curve", True)
    more.click()
    # the tip of the long press is not the subject of the picture
    tip = page.get_by_role("note", name="Tip")
    if tip.count():
        tip.get_by_role("button").click()
    # the view is smaller with the curve below it: Fit
    page.get_by_role("toolbar", name="View").get_by_role("button", name="Fit").click()
    page.wait_for_timeout(1500)
    shots.append(page.screenshot())
    if errors:
        raise RuntimeError(f"Errors of the page: {errors}")

    # side by side, with a transparent gap
    images = [Image.open(io.BytesIO(shot)).convert("RGBA") for shot in shots]
    width, height = images[0].size
    gap = width // 12
    picture = Image.new("RGBA", (2 * width + gap, height), (0, 0, 0, 0))
    for i, image in enumerate(images):
        picture.paste(image, (i * (width + gap), 0))
    path = out / "phone.png"
    picture.quantize(colors=256, method=Image.FASTOCTREE).save(path, optimize=True)
    report(path)


def capture_sheets(context, url, out, theme="dark"):
    """The sheets of a phone in portrait (v0.15, #534, #527): the properties of a
    selected object over the lower half of the view, and the history of the
    commands, side by side in one picture (``sheets.png``)."""
    try:
        from PIL import Image
    except ImportError:
        print("sheets.png: skipped, needs Pillow")
        return
    import io

    prepare(context, theme)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    page.wait_for_selector(READY, timeout=300_000)
    open_welcome(page)
    page.get_by_text("0 issues", exact=True).wait_for()
    # the properties of the boundary pull, selected in the browser
    page.get_by_role("button", name="Browser").click()
    browser = page.get_by_role("navigation", name="Model browser")
    browser.get_by_text("pull", exact=True).click()
    page.wait_for_timeout(1000)
    shots = [page.screenshot()]
    # the history of the commands
    page.get_by_role("button", name="Close the properties").click()
    page.get_by_role("toolbar", name="View").get_by_role("button", name="Fit").click()
    page.get_by_role("button", name="Commands", exact=True).click()
    page.wait_for_timeout(1000)
    shots.append(page.screenshot())
    if errors:
        raise RuntimeError(f"Errors of the page: {errors}")

    # side by side, with a transparent gap
    images = [Image.open(io.BytesIO(shot)).convert("RGBA") for shot in shots]
    width, height = images[0].size
    gap = width // 12
    picture = Image.new("RGBA", (2 * width + gap, height), (0, 0, 0, 0))
    for i, image in enumerate(images):
        picture.paste(image, (i * (width + gap), 0))
    path = out / "sheets.png"
    picture.quantize(colors=256, method=Image.FASTOCTREE).save(path, optimize=True)
    report(path)


def capture_jobs(context, url, out, theme="dark"):
    """The jobs of v0.16 (#572, #574, #576): the bushing made with mesh tools after
    *Solve twist* ran ``cycle`` and ``twist``, and ``twist`` again from the kept end
    of ``cycle``: the menu of *Solve* with its jobs and their starts, beside the job
    panel (``jobs.png``)."""
    out.mkdir(parents=True, exist_ok=True)
    prepare(context, theme)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    page.wait_for_selector(READY, timeout=300_000)
    open_sample(page, "Bushing made with mesh tools", "bushing-tools.felupe.zip")
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    panel = page.get_by_role("region", name="Job")
    for note in ("Solving cycle (start of twist)", "Solving twist"):
        page.get_by_role("button", name="Solve a job", exact=True).click()
        menu = page.get_by_role("menu", name="Solve a job")
        if note == "Solving twist":
            # the app asks for the kept jobs a moment after a run
            menu.get_by_text("From the kept end of cycle").wait_for(timeout=60_000)
        menu.get_by_role("menuitem", name=re.compile("^Solve twist")).click()
        panel.get_by_text(note, exact=True).wait_for(timeout=60_000)
        page.get_by_role("button", name="Show results").wait_for(timeout=600_000)
    # the job twist selected, with its start in its properties, and the menu with
    # the kept start over the model beside the job panel
    page.get_by_role("treeitem", name=re.compile("^twist")).click()
    page.get_by_role("button", name="Solve a job", exact=True).click()
    menu = page.get_by_role("menu", name="Solve a job")
    menu.get_by_text("From the kept end of cycle").wait_for(timeout=60_000)
    page.wait_for_timeout(800)
    path = out / "jobs.png"
    page.screenshot(path=str(path))
    shrink(path)
    report(path)
    if errors:
        raise RuntimeError(f"Errors of the page: {errors}")


def capture_agent(browser, dist, out, port, theme="dark"):
    """An agent on the open app (v0.6): ``felupe-studio serve --agent`` with the
    built app, a tab connected by *Help ▸ Connect an agent*, and an MCP client as the
    agent, which opens a sample and writes a mesh script; the picture shows the
    script that the user reads before it runs."""
    try:
        import asyncio
        import subprocess
        import sys

        import httpx2
        from mcp import Client
        from mcp.client.streamable_http import streamable_http_client
    except ImportError:
        print("agent.png: skipped, needs felupe-studio[serve,mcp]")
        return

    token = "screenshot-token"
    code = (
        "from felupe_studio.serve import serve; "
        f"serve(port={port}, app={str(dist)!r}, browser=False, token={token!r}, "
        "agent=True)"
    )
    # the log of the server (e.g. the disconnect of the tab at the end) is not needed
    server = subprocess.Popen(
        [sys.executable, "-c", code],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
    )
    script = (
        '"""The bar of the sample, n cells along its length."""\n'
        "import felupe as fem\n\n"
        "mesh = fem.Cube(b=(30, 10, 10), n=(n + 1, n // 3 + 1, n // 3 + 1))\n"
    )

    async def steps():
        headers = {"Authorization": f"Bearer {token}"}
        async with httpx2.AsyncClient(headers=headers, timeout=300) as http:
            url = f"http://127.0.0.1:{port}/mcp"
            async with Client(streamable_http_client(url, http_client=http)) as c:
                await c.call_tool("open_sample", {"sample": "two-materials"})
                parameter = {
                    "command": "parameter.add",
                    "name": "n",
                    "value": 12,
                    "integer": True,
                    "description": "Cells along the bar",
                }
                await c.call_tool("add_command", {"command": parameter})
                args = {"name": "bar.py", "content": script}
                await c.call_tool("write_file", args)

    try:
        assert "FElupe Studio runs at" in server.stdout.readline()
        context = browser.new_context(viewport=SIZE)
        prepare(context, theme)
        page = context.new_page()
        page.goto(f"http://127.0.0.1:{port}/?token={token}")
        page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
        page.get_by_role("button", name="Help", exact=True).click()
        page.get_by_role("menuitem", name="Connect an agent").click()
        page.get_by_text("Agent connected").wait_for(timeout=10_000)

        # the agent waits for the user, so it runs beside Playwright
        thread = threading.Thread(target=lambda: asyncio.run(steps()))
        thread.start()
        consent = page.get_by_role("dialog", name="Python script from the agent")
        consent.wait_for(timeout=60_000)
        consent.get_by_role("button", name="Show script").click()
        page.wait_for_timeout(800)
        path = out / "agent.png"
        page.screenshot(path=str(path))
        shrink(path)
        report(path)
        consent.get_by_role("button", name="Run script", exact=True).click()
        thread.join(60)
        context.close()
    finally:
        server.terminate()
        server.wait()


def route_pyodide(context, folder):
    """Serve the files of Pyodide of the CDN from a folder."""
    types = {
        ".mjs": "text/javascript",
        ".js": "text/javascript",
        ".wasm": "application/wasm",
        ".json": "application/json",
    }

    def fulfill(route):
        name = route.request.url.split("/full/")[1].split("?")[0]
        path = folder / name
        if not path.is_file():
            return route.fulfill(status=404)
        route.fulfill(
            body=path.read_bytes(),
            headers={
                "content-type": types.get(path.suffix, "application/octet-stream"),
                "access-control-allow-origin": "*",
            },
        )

    context.route("https://cdn.jsdelivr.net/pyodide/**", fulfill)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dist", type=Path, default=ROOT / "app" / "dist")
    parser.add_argument("--out", type=Path, default=ROOT / "docs" / "images")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument(
        "--pyodide", type=Path, help="a folder with the files of Pyodide of the CDN"
    )
    parser.add_argument(
        "--only",
        choices=["v0.13", "v0.14", "v0.15", "v0.16"],
        help="make only the pictures of this version",
    )
    parser.add_argument(
        "--theme", choices=THEMES, default="dark", help="the theme of the app (#375)"
    )
    args = parser.parse_args()

    from playwright.sync_api import sync_playwright

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *_):
            pass

    handler = functools.partial(Quiet, directory=str(args.dist))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            # WebGL without a GPU
            chrome = os.environ.get("CHROME")
            browser = playwright.chromium.launch(
                args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
                **({"executable_path": chrome} if chrome else {}),
            )
            url = f"http://127.0.0.1:{args.port}/index.html"

            def context(**options):
                """A browser context of the app, with Pyodide from a folder."""
                new = browser.new_context(service_workers="block", **options)
                if args.pyodide:
                    route_pyodide(new, args.pyodide)
                return new

            def phone():
                options = dict(device_scale_factor=2, is_mobile=True, has_touch=True)
                return context(viewport=PHONE, **options)

            if args.only is None:
                capture(context(viewport=SIZE), url, args.out, args.theme)
                capture_phone(phone(), url, args.out, args.theme)
                capture_agent(browser, args.dist, args.out, args.port + 1, args.theme)
            if args.only in (None, "v0.13"):
                capture_point_curve(context(viewport=SIZE), url, args.out, args.theme)
            if args.only in (None, "v0.14"):
                capture_body_curve(context(viewport=SIZE), url, args.out, args.theme)
                capture_toolbar(phone(), url, args.out, args.theme)
            if args.only in (None, "v0.15"):
                capture_sheets(phone(), url, args.out, args.theme)
            if args.only in (None, "v0.16"):
                capture_jobs(context(viewport=SIZE), url, args.out, args.theme)
            browser.close()
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
