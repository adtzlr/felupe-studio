"""The app with the local Python runtime in a browser (#240, ADR 0014): a sample
opened from felupe-studio serve, solved with CPython, its results shown.

Needs Playwright with Chromium (``pip install playwright && playwright install
chromium``, or ``CHROME`` with the path of a Chrome) and the built app
(``npm run build`` in app/). Run with ``pytest -m e2e``.
"""

import base64
import io
import json
import os
import re
import zipfile
from pathlib import Path
from types import SimpleNamespace

import pytest
from failed_pages import FAILURES, keep_failure, save_failure, watch

pytestmark = pytest.mark.e2e

sync_api = pytest.importorskip("playwright.sync_api")
pytest.importorskip("uvicorn")

TOKEN = "e2e-token"


def set_pressed(button, pressed):
    """Press a toggle button of the results (#529), or release it."""
    if (button.get_attribute("aria-pressed") == "true") != pressed:
        button.click()


@pytest.fixture(scope="module")
def url(serve):
    return f"http://127.0.0.1:{serve(token=TOKEN)}/?token={TOKEN}"


def options(full=False):
    """The options of the launch of Chromium: WebGL of the viewer without a GPU, and
    ``CHROME`` as the path of a Chrome, if given. ``full`` takes the full Chromium of
    Playwright instead of its headless shell, e.g. for its site settings."""
    chrome = os.environ.get("CHROME")
    browser = {"executable_path": chrome} if chrome else {}
    if full and not chrome:
        browser = {"channel": "chromium"}
    return {
        "args": ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        **browser,
    }


VIEWPORT = {"width": 1280, "height": 800}


def command_line(page):
    """The command line, opened by its button if it is closed (#527)."""
    line = page.get_by_label("Command", exact=True)
    if not line.is_visible():
        page.get_by_role("button", name="Command line").click()
    return line


def new_page(context):
    """A page of a context, without the tip of picking, which records its errors
    and its console messages."""
    context.add_init_script("localStorage.setItem('felupe-studio.tip.pick', 'seen')")
    return watch(context.new_page())


@pytest.fixture
def page(url, request):
    with sync_api.sync_playwright() as playwright:
        browser = playwright.chromium.launch(**options())
        page = new_page(browser.new_context(viewport=VIEWPORT))
        yield page
        # the page of a failed test, for CI (#690)
        keep_failure(request, page)
        browser.close()


# The save dialog of the system (#400), replaced by one that records the written
# files. The real dialog of Chromium checks the options first: without a window, it
# cancels at once, and it throws a TypeError for options that it does not take.
# `window.chosen` is the name chosen in the dialog, `window.cancel` is its Cancel.
RECORD_SAVES = """(() => {
  if (!window.showSaveFilePicker) return;
  const real = window.showSaveFilePicker.bind(window);
  Object.assign(window, { picked: [], saved: [], cancel: false });
  window.showSaveFilePicker = async (options) => {
    await real(options).catch((error) => {
      if (error.name !== "AbortError") throw error;
    });
    window.picked.push(options);
    if (window.cancel)
      throw new DOMException("The user aborted a request.", "AbortError");
    const name = window.chosen ?? options.suggestedName;
    return {
      name,
      createWritable: async () => {
        const parts = [];
        return {
          write: async (data) => void parts.push(data),
          close: async () => {
            const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
            let text = "";
            for (const byte of bytes) text += String.fromCharCode(byte);
            window.saved.push({ name, data: btoa(text) });
          },
          abort: async () => {},
        };
      },
    };
  };
})()"""


def saved(page, action, timeout=30_000):
    """The name and the bytes of the file that `action` saves in the save dialog."""
    count = page.evaluate("window.saved.length")
    action()
    page.wait_for_function(f"window.saved.length > {count}", timeout=timeout)
    file = page.evaluate(f"window.saved[{count}]")
    return file["name"], base64.b64decode(file["data"])


def export(page, name):
    """Choose an item of the Export menu of the header."""
    page.get_by_role("button", name="Export", exact=True).click()
    page.get_by_role("menuitem", name=name).click()


def choose_job(page, name):
    """Show the results of a job, e.g. the twist of the bushing after its load
    cycle (#556)."""
    controls = page.locator(".results-controls label.field")
    job = controls.filter(has=page.get_by_text("Job", exact=True)).locator("select")
    job.select_option(name)
    page.locator(".viewport-status").wait_for(state="detached", timeout=60_000)


def test_a_sample_solved_with_the_local_python(url, page):
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    # the token is kept for the tab, not in the address
    assert "token" not in page.url
    assert not page.evaluate("navigator.serviceWorker.controller")
    assert "Python runs locally" in page.inner_text(".welcome")

    card = page.locator(".sample-card").filter(
        has_text="Elastic-plastic plate with a hole"
    )
    card.get_by_role("button", name="Open").click()
    dialog = page.get_by_role("dialog")
    assert "on this computer with your user permissions" in dialog.inner_text()
    dialog.get_by_role("button", name="Open", exact=True).click()
    page.get_by_text("14 commands", exact=True).wait_for(timeout=60_000)
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("button", name="Solve", exact=True).click()
    results = page.get_by_role("button", name="Show results")
    results.wait_for(timeout=120_000)
    assert "22 substeps" in page.get_by_text("substeps in").first.inner_text()
    results.click()
    page.locator(
        ".app-scalar-bar .fv-bar-title:visible", has_text="Displacement"
    ).wait_for(timeout=60_000)

    # a reload keeps the session and the runtime
    page.reload()
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    assert page.errors == []


def test_pardiso_of_the_local_python(url, page):
    # the linear solver PARDISO of a job (#308): with pypardiso it solves, without
    # it (e.g. in CI) the job has an issue, and Help ▸ About says so
    try:
        import pypardiso  # noqa: F401
    except ImportError:
        installed = False
    else:
        installed = True
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    card = page.locator(".sample-card").filter(has_text="Bar of two materials")
    card.get_by_role("button", name="Open").click()
    # the sample, not the empty model before it
    page.get_by_text("15 commands", exact=True).wait_for(timeout=60_000)
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    line = command_line(page)
    line.fill(
        'job.add {"name": "job_pardiso", "steps": ["tension"], '
        '"solver": {"type": "pardiso"}}'
    )
    line.press("Enter")
    page.get_by_text("Created job_pardiso.").wait_for()
    page.get_by_role("button", name="Help").click()
    page.get_by_role("menuitem", name="About").click()
    about = page.get_by_role("dialog")
    versions = about.get_by_label("Versions").inner_text()
    assert ("PyPardiso\nnot installed" in versions) != installed
    about.get_by_role("button", name="Close").click()
    about.wait_for(state="hidden")
    if installed:
        page.get_by_text("0 issues", exact=True).wait_for()
        page.get_by_role("button", name="Solve", exact=True).click()
        page.get_by_role("button", name="Show results").wait_for(timeout=120_000)
        assert "PARDISO" in page.locator("body").inner_text()
    else:
        page.get_by_text("1 issue", exact=True).wait_for()
        # the issue at the solver of the job
        page.get_by_role("treeitem", name="job_pardiso").first.click()
        properties = page.get_by_role("region", name="Properties")
        properties.get_by_text("PARDISO needs the package pypardiso").wait_for()
    assert page.errors == []


def test_faer_of_the_local_python(url, page):
    # the linear solver faer of a job (#617): with felupe-faer it solves, without it
    # the job has an issue, and Help ▸ About says so
    try:
        import felupe_faer  # noqa: F401
    except ImportError:
        installed = False
    else:
        installed = True
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    card = page.locator(".sample-card").filter(has_text="Bar of two materials")
    card.get_by_role("button", name="Open").click()
    page.get_by_text("15 commands", exact=True).wait_for(timeout=60_000)
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    line = command_line(page)
    line.fill(
        'job.add {"name": "job_faer", "steps": ["tension"], "solver": {"type": "faer"}}'
    )
    line.press("Enter")
    page.get_by_text("Created job_faer.").wait_for()
    page.get_by_role("button", name="Help").click()
    page.get_by_role("menuitem", name="About").click()
    about = page.get_by_role("dialog")
    versions = about.get_by_label("Versions").inner_text()
    assert ("felupe-faer\nnot installed" in versions) != installed
    about.get_by_role("button", name="Close").click()
    about.wait_for(state="hidden")
    if installed:
        page.get_by_text("0 issues", exact=True).wait_for()
        page.get_by_role("button", name="Solve", exact=True).click()
        page.get_by_role("button", name="Show results").wait_for(timeout=120_000)
        assert "faer" in page.locator("body").inner_text()
    else:
        page.get_by_text("1 issue", exact=True).wait_for()
        page.get_by_role("treeitem", name="job_faer").first.click()
        properties = page.get_by_role("region", name="Properties")
        properties.get_by_text("faer needs the package felupe-faer").wait_for()
    assert page.errors == []


def test_a_hidden_mesh_is_dimmed_after_another_project(url, page):
    # the row of the section top of the mount in shear is reused for the mesh top of
    # the bushing made with mesh tools, an input of top_plane and hidden: Chromium
    # kept the old style of the row with a rule of its label, its opacity is now
    # inherited from the row (#315)
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    card = page.locator(".sample-card").filter(has_text="Mount in shear")
    card.get_by_role("button", name="Open").click()
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.get_by_text("22 commands", exact=True).wait_for(timeout=60_000)

    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    samples = page.get_by_role("dialog")
    # by its title
    title = page.get_by_role("heading", name="Bushing made with mesh tools", exact=True)
    samples.locator("li").filter(has=title).get_by_role("button", name="Open").click()
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.get_by_text("45 commands", exact=True).wait_for(timeout=60_000)

    tree = page.get_by_role("navigation", name="Model browser")
    for name in ["top", "bottom"]:
        tree.get_by_role("button", name=f"Show {name}", exact=True).wait_for()
        label = tree.get_by_role("treeitem", name=name, exact=True).locator(
            ".tree-label"
        )
        assert label.evaluate("e => getComputedStyle(e).opacity") == "0.45"
    assert page.errors == []


def test_the_range_of_the_rubber_beside_the_steel(url, page):
    # the bushing with steel sleeves (#377): the von Mises stress with the range of
    # the rubber, the steel above it in the outside color, the rubber named at the
    # scalar bar
    page.context.add_init_script(RECORD_SAVES)
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    samples = page.get_by_role("dialog")
    title = page.get_by_role("heading", name="Bushing made with mesh tools", exact=True)
    samples.locator("li").filter(has=title).get_by_role("button", name="Open").click()
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    page.get_by_role("button", name="Solve", exact=True).click()
    results = page.get_by_role("button", name="Show results")
    results.wait_for(timeout=120_000)
    results.click()
    choose_job(page, "twist")
    contour = page.locator(".results-controls select").filter(
        has=page.locator("option[value=stress_mises]")
    )
    contour.select_option("stress_mises")
    bar = page.locator(".app-scalar-bar .fv-bar-full", has_text="Von Mises")
    bar.wait_for(timeout=60_000)
    ticks = ".app-scalar-bar .fv-ticks span"
    high = page.locator(ticks).last
    steel = float(high.inner_text())

    page.get_by_role("button", name="Contour settings").click()
    popover = page.get_by_role("dialog", name="Contour settings")
    popover.get_by_role("checkbox", name="soft_body").check()
    note = page.locator(".app-scalar-bar .fv-bar-note")
    note.wait_for(timeout=60_000)
    assert note.inner_text() == "Range: soft_body"
    page.wait_for_function(
        f"() => Number([...document.querySelectorAll({ticks!r})].at(-1)"
        f".textContent) < {steel}"
    )
    rubber = float(high.inner_text())
    assert 0 < rubber < 0.6 * steel
    assert page.locator(".app-scalar-bar canvas.scalar-outside.above").count() == 1

    # the sleeves hidden (#396): the rubber alone, with its range, also in a picture
    def picture():
        _, data = saved(page, lambda: export(page, "Picture of the view"))
        assert data.startswith(b"\x89PNG")
        return base64.b64encode(data).decode()

    def others(mode):
        page.get_by_role("button", name="Contour settings").click()
        group = popover.get_by_role("group", name="Other sections")
        group.get_by_role("radio", name=mode).check()
        page.keyboard.press("Escape")

    with_sleeves = picture()
    others("Hidden")
    page.wait_for_function(
        "() => JSON.parse(localStorage.getItem('felupe-studio.contour')).others"
        " === 'hidden'"
    )
    assert note.inner_text() == "Range: soft_body"
    assert float(high.inner_text()) == rubber
    without = picture()
    assert page.evaluate(DIFFERENT, [with_sleeves, without]) > 1000
    # in one color: drawn again, without their contour
    others("One color")
    gray = picture()
    assert page.evaluate(DIFFERENT, [without, gray]) > 1000
    assert page.evaluate(DIFFERENT, [with_sleeves, gray]) > 1000
    assert page.errors == []


# the number of pixels that differ between two PNGs of the same size
DIFFERENT = """async ([a, b]) => {
    const pixels = async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        [canvas.width, canvas.height] = [image.width, image.height];
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
    };
    const [p, q] = [await pixels(a), await pixels(b)];
    if (p.length !== q.length) return -1;
    let count = 0;
    for (let i = 0; i < p.length; i += 4)
        if (p[i] !== q[i] || p[i + 1] !== q[i + 1] || p[i + 2] !== q[i + 2])
            count += 1;
    return count;
}"""


def test_one_job_solved_with_the_jobs_that_it_starts_from(url, page):
    """Solve a job of the menu of Solve and of its properties (#574): twist of the
    bushing runs with cycle, which it starts from, and cycle runs alone. Then twist
    runs alone, from the end of cycle kept from the runs before (#576)."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    samples = page.get_by_role("dialog")
    title = page.get_by_role("heading", name="Bushing made with mesh tools", exact=True)
    samples.locator("li").filter(has=title).get_by_role("button", name="Open").click()
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("button", name="Solve a job", exact=True).click()
    menu = page.get_by_role("menu", name="Solve a job")
    assert "Also solves cycle" in menu.inner_text()
    menu.get_by_role("menuitem", name=re.compile("^Solve twist")).click()
    panel = page.get_by_role("region", name="Job")
    panel.get_by_text("Solving cycle (start of twist)").wait_for(timeout=60_000)
    page.get_by_role("button", name="Show results").wait_for(timeout=180_000)
    text = panel.inner_text()
    assert "cycle:" in text and "twist:" in text, text

    # Solve this job in the properties of cycle: cycle alone
    page.get_by_role("treeitem", name=re.compile("^cycle")).click()
    page.get_by_role("button", name="Solve this job", exact=True).click()
    panel.get_by_text("Solving cycle", exact=True).wait_for(timeout=60_000)
    page.get_by_role("button", name="Show results").wait_for(timeout=180_000)
    text = panel.inner_text()
    assert "cycle:" in text and "twist:" not in text, text

    # twist again: from the end of cycle, kept from the runs before (#576); the app
    # asks for the kept jobs a moment after a run, the open menu follows
    page.get_by_role("button", name="Solve a job", exact=True).click()
    menu = page.get_by_role("menu", name="Solve a job")
    menu.get_by_text("From the kept end of cycle").wait_for(timeout=30_000)
    menu.get_by_role("menuitem", name=re.compile("^Solve twist")).click()
    panel.get_by_text("Solving twist", exact=True).wait_for(timeout=60_000)
    page.get_by_role("button", name="Show results").wait_for(timeout=180_000)
    text = panel.inner_text()
    assert "twist:" in text and "cycle:" not in text, text
    assert "Continued from the kept end of cycle (not solved again)." in text, text
    assert page.errors == []


def test_the_report_of_the_jobs(url, page):
    """The report of a project (#631): an HTML file with the model, every job, the
    curves of its curve boundary and its control points, and the pictures of the
    views of the model and of the results at the end of every step; stopped after a
    few of the results."""
    page.context.add_init_script(RECORD_SAVES)
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    samples = page.get_by_role("dialog")
    title = page.get_by_role("heading", name="Bushing made with mesh tools", exact=True)
    samples.locator("li").filter(has=title).get_by_role("button", name="Open").click()
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    # the model alone, before a run
    name, data = saved(page, lambda: export(page, "Report (HTML)"))
    assert name.endswith("-report.html"), name
    html = data.decode()
    assert html.startswith("<!doctype html>")
    assert "<h2>Model</h2>" in html and "Units: mm · N · MPa" in html
    assert "Length of the inner sleeve" in html
    assert html.count("Not solved.") == 2
    # the pictures of the model in the views XY, XZ, YZ and 3D
    assert html.count('<figure class="picture">') == 4
    assert "<figcaption>Model · XY</figcaption>" in html
    assert "<figcaption>Model · 3D</figcaption>" in html
    # in the same width, whatever the size of the window (#752)
    widths = page.evaluate(
        """(html) => {
            const report = new DOMParser().parseFromString(html, "text/html");
            const pictures = [...report.querySelectorAll(".picture img")];
            return Promise.all(pictures.map(async ({ src }) => {
                const picture = new Image();
                picture.src = src;
                await picture.decode();
                return picture.naturalWidth;
            }));
        }""",
        html,
    )
    assert all(1600 <= width < 1700 for width in widths), widths

    page.get_by_role("button", name="Solve", exact=True).click()
    page.get_by_role("button", name="Show results").wait_for(timeout=180_000)
    report = page.get_by_role("status", name="Report")

    def stopped():
        """Stop the report after the pictures of the model and a few of the results,
        so the CI does not take the 100 pictures."""
        export(page, "Report (HTML)")
        # the model, and every quantity in every view at the end of every step: the
        # cycle with its 5 steps, the twist with its 1 step
        report.get_by_text(re.compile(r"picture ([6-9]|[1-9]\d) of 100\.")).wait_for(
            timeout=120_000
        )
        report.get_by_role("button", name="Stop").click()

    _, data = saved(page, stopped, timeout=120_000)
    report.wait_for(state="hidden")
    html = data.decode()
    assert "<h2>Job cycle</h2>" in html and "<h2>Job twist</h2>" in html
    assert "Not solved." not in html
    # the curve boundaries and the control points by their components
    assert "cycle · radial: Fz over uz" in html
    assert "twist · torsion: Mx over φx" in html
    assert "twist · center: Fx over ux" in html
    # without a displacement and a force (round-off) in the radial load cycle
    assert "cycle · center: Fx over ux" not in html
    assert "cycle · turn: Mx over φx" not in html
    assert html.count('<figure class="chart">') >= 8
    # the pictures so far: of the model, then of the first step of the cycle
    taken = int(re.search(r"Picture capture was stopped after (\d+) of 100\.", html)[1])
    assert 6 <= taken < 100
    assert html.count('<figure class="picture">') == taken
    assert "<figcaption>Model · 3D</figcaption>" in html
    assert (
        "<figcaption>cycle · step 1 load (substep 6) · Displacement (magnitude)"
        " · XY</figcaption>"
    ) in html
    # the views as before, in the theme of the app
    assert page.evaluate("document.documentElement.dataset.theme") == "dark"
    model = page.get_by_role("button", name="Model", exact=True)
    assert model.get_attribute("aria-pressed") == "true"
    assert page.get_by_role("main", name="Viewport").is_visible()
    assert page.errors == []


def test_a_light_app_does_not_start_dark(url, page):
    """The theme of the stored choice before the first paint (#375): without the
    scripts of the app, the page is light already, and so is its theme color."""
    page.context.add_init_script("localStorage.setItem('felupe-studio.theme', 'light')")
    page.route(re.compile(r"/assets/.*\.js$"), lambda route: route.abort())
    page.goto(url)
    assert page.evaluate("document.documentElement.dataset.theme") == "light"
    background = page.evaluate(
        "getComputedStyle(document.documentElement).backgroundColor"
    )
    assert background == "rgb(238, 240, 244)"
    assert page.evaluate("document.getElementById('app').childElementCount") == 0
    theme_color = page.locator('meta[name="theme-color"]')
    assert theme_color.get_attribute("content") == "#e9ecf1"

    # the default stays dark
    page.context.add_init_script("localStorage.removeItem('felupe-studio.theme')")
    page.goto(url)
    assert page.evaluate("document.documentElement.dataset.theme") == "dark"
    background = page.evaluate(
        "getComputedStyle(document.documentElement).backgroundColor"
    )
    assert background == "rgb(27, 31, 39)"
    assert theme_color.get_attribute("content") == "#171a21"


def test_the_fonts_of_the_app(url, page):
    """The app brings its fonts, and their license, which *Help ▸ About* links."""
    page.goto(url)
    page.evaluate("document.fonts.ready")
    loaded = page.evaluate(
        "[...document.fonts].filter(f => f.status === 'loaded').map(f => f.family)"
    )
    font = page.evaluate("getComputedStyle(document.documentElement).fontFamily")
    assert font.split(",")[0].strip('"') in {name.strip('"') for name in loaded}

    page.get_by_role("button", name="Help", exact=True).click()
    page.get_by_role("menuitem", name=re.compile("^About")).click()
    link = page.get_by_role("link", name="SIL Open Font License 1.1")
    license_url = link.evaluate("link => link.href")
    assert "SIL OPEN FONT LICENSE" in page.request.get(license_url).text()


# the pixels of a PNG: its size, its corners and how many differ from the top left
PIXELS = """async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const { data: rgba } = context.getImageData(0, 0, image.width, image.height);
    const at = (x, y) => {
        const i = 4 * (y * image.width + x);
        return [...rgba.slice(i, i + 3)];
    };
    const [w, h] = [image.width - 1, image.height - 1];
    let drawn = 0;
    for (let i = 0; i < rgba.length; i += 4)
        if (rgba[i] !== rgba[0] || rgba[i + 1] !== rgba[1] || rgba[i + 2] !== rgba[2])
            drawn += 1;
    return { corners: [at(0, 0), at(w, 0), at(0, h), at(w, h)], drawn };
}"""


def test_a_light_picture_of_the_view(url, page):
    """The picture of the view in the light theme (#375): on the white background of
    the view, e.g. for a report; in the dark theme on its dark background."""
    page.context.add_init_script("localStorage.setItem('felupe-studio.theme', 'light')")
    page.context.add_init_script(RECORD_SAVES)
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    samples = page.get_by_role("dialog")
    title = page.get_by_role("heading", name="Bar of two materials", exact=True)
    samples.locator("li").filter(has=title).get_by_role("button", name="Open").click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    def picture():
        _, data = saved(page, lambda: export(page, "Picture of the view"))
        assert data.startswith(b"\x89PNG")
        return page.evaluate(PIXELS, base64.b64encode(data).decode())

    light = picture()
    assert light["corners"] == [[255, 255, 255]] * 4
    assert light["drawn"] > 1000

    # the picture follows a new theme
    page.get_by_role("button", name="Theme").click()
    page.get_by_role("menuitemradio", name=re.compile("^Dark")).click()
    dark = picture()
    assert dark["corners"] == [[38, 43, 54]] * 4
    assert dark["drawn"] > 1000
    assert page.errors == []


def test_the_turntable_of_the_views(url, page):
    """The button Turn of the toolbars turns the view slowly until it is pressed
    again (#585), in the Model and in the Results view, and then it slows down to
    rest; T and Esc do the same."""
    page.context.add_init_script(RECORD_SAVES)
    page.goto(url)
    open_bar(page)

    def picture():
        _, data = saved(page, lambda: export(page, "Picture of the view"))
        return base64.b64encode(data).decode()

    def turns(view):
        turn = view.get_by_role("button", name="Turn", exact=True)
        turn.click()
        assert turn.get_attribute("aria-pressed") == "true"
        first = picture()
        page.wait_for_timeout(500)
        assert page.evaluate(DIFFERENT, [first, picture()]) > 100
        turn.click()
        assert turn.get_attribute("aria-pressed") == "false"
        # with Inertia on, it slows down to rest within a second
        slowing = picture()
        page.wait_for_timeout(1200)
        still = picture()
        assert page.evaluate(DIFFERENT, [slowing, still]) > 0
        page.wait_for_timeout(500)
        assert page.evaluate(DIFFERENT, [still, picture()]) == 0
        # T turns, Esc stops
        page.locator("body").press("t")
        assert turn.get_attribute("aria-pressed") == "true"
        page.locator("body").press("Escape")
        assert turn.get_attribute("aria-pressed") == "false"

    turns(page.get_by_role("main", name="Viewport"))
    page.get_by_role("button", name="Solve", exact=True).click()
    shown = page.get_by_role("button", name="Show results")
    shown.wait_for(timeout=120_000)
    shown.click()
    page.locator(".app-scalar-bar .fv-bar-title:visible").wait_for(timeout=60_000)
    turns(page.get_by_role("main", name="Results"))
    assert page.errors == []


# the rows of the app and the viewport in the window, and whether the page scrolls
def open_bar(page):
    """Open the sample *Bar of two materials*, ready to solve."""
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    title = page.get_by_role("heading", name="Bar of two materials", exact=True)
    page.get_by_role("dialog").locator("li").filter(has=title).get_by_role(
        "button", name="Open"
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    # the shortcuts work once the dialog of the samples has closed
    page.wait_for_function("!document.querySelector('[role=dialog][aria-modal=true]')")


def test_saving_with_the_save_dialog(url, page):
    """Save and export with the save dialog of the system (#400): the first save
    asks, the next one writes into the chosen file without asking, an export asks in
    the folder of the exports, and Cancel saves nothing. The real dialog of Chromium
    checks the options of each."""
    page.context.add_init_script(RECORD_SAVES)
    page.goto(url)
    open_bar(page)
    header = page.get_by_role("banner")

    # the first save asks; the name chosen there is the name of the project
    page.evaluate("window.chosen = 'block.felupe.zip'")
    name, data = saved(page, lambda: page.keyboard.press("Control+s"))
    assert name == "block.felupe.zip"
    assert data.startswith(b"PK")
    assert page.evaluate("window.picked") == [
        {
            "suggestedName": "two-materials.felupe.zip",
            "id": "felupe-studio-projects",
            "types": [
                {
                    "description": "Project archive",
                    "accept": {"application/zip": [".felupe.zip"]},
                }
            ],
        }
    ]
    assert "block.felupe.zip" in header.inner_text()

    # the next save writes into the same file without asking
    page.evaluate("window.chosen = undefined")
    save = header.get_by_role("button", name="Save project")
    name, data = saved(page, save.click)
    assert name == "block.felupe.zip"
    assert data.startswith(b"PK")
    assert page.evaluate("window.picked.length") == 1

    # an export asks, in the folder of the exports; then the script is made
    name, data = saved(page, lambda: export(page, "Python script"))
    assert name == "block.py"
    assert b"import felupe" in data
    assert page.evaluate("window.picked[1]") == {
        "suggestedName": "block.py",
        "id": "felupe-studio-exports",
        "types": [
            {"description": "Python script", "accept": {"text/x-python": [".py"]}}
        ],
    }

    # Cancel saves nothing and shows no error
    page.evaluate("window.cancel = true")
    export(page, "Picture of the view")
    page.wait_for_function("window.picked.length === 3")
    page.wait_for_timeout(500)
    # the two saves and the script
    assert page.evaluate("window.saved.length") == 3
    assert page.get_by_role("alert").count() == 0
    assert page.errors == []


def test_downloads_without_the_save_dialog(url, page):
    """A browser without the save dialog (Firefox, Safari) downloads the files as
    before (#400)."""
    page.context.add_init_script("delete window.showSaveFilePicker")
    page.goto(url)
    assert page.evaluate("typeof window.showSaveFilePicker") == "undefined"
    open_bar(page)
    with page.expect_download() as download:
        page.keyboard.press("Control+s")
    assert download.value.suggested_filename == "two-materials.felupe.zip"
    assert Path(download.value.path()).read_bytes().startswith(b"PK")
    with page.expect_download() as download:
        export(page, "Python script")
    assert download.value.suggested_filename == "two-materials.py"
    assert page.errors == []


def test_downloads_where_the_browser_refuses_the_save_dialog(url, tmp_path):
    """Chromium with the site setting *File editing* blocked, like a policy does,
    refuses the save dialog with a NotAllowedError (#439): the files are downloaded,
    after a note once, and the next ones without trying the dialog."""
    profile = tmp_path / "profile"
    (profile / "Default").mkdir(parents=True)
    settings = {"default_content_setting_values": {"file_system_write_guard": 2}}
    (profile / "Default" / "Preferences").write_text(json.dumps({"profile": settings}))
    with sync_api.sync_playwright() as playwright:
        # the headless shell of Playwright has no site settings: it cancels the
        # dialog instead of refusing it
        context = playwright.chromium.launch_persistent_context(
            str(profile), viewport=VIEWPORT, accept_downloads=True, **options(full=True)
        )
        page = new_page(context)
        # the dialog of the browser, which records its calls
        context.add_init_script(
            """(() => {
              const real = window.showSaveFilePicker.bind(window);
              window.picked = 0;
              window.showSaveFilePicker = (options) => (window.picked++, real(options));
            })()"""
        )
        page.goto(url)
        open_bar(page)
        with page.expect_download() as download:
            page.keyboard.press("Control+s")
        assert download.value.suggested_filename == "two-materials.felupe.zip"
        assert Path(download.value.path()).read_bytes().startswith(b"PK")
        note = page.get_by_role("status", name="Note")
        assert "so files are downloaded" in note.inner_text()
        assert "site setting File editing" in note.inner_text()
        assert page.get_by_role("alert").count() == 0
        # the next save and an export download without the dialog
        note.get_by_role("button", name="Dismiss").click()
        with page.expect_download() as download:
            page.keyboard.press("Control+s")
        assert download.value.suggested_filename == "two-materials.felupe.zip"
        with page.expect_download() as download:
            export(page, "Python script")
        assert download.value.suggested_filename == "two-materials.py"
        assert page.evaluate("window.picked") == 1
        assert page.get_by_role("status", name="Note").count() == 0
        assert page.errors == []
        context.close()


LAYOUT = """() => {
    const box = (selector) => {
        const element = [...document.querySelectorAll(selector)].find(
            (e) => !e.hidden,
        );
        const { top, bottom } = element.getBoundingClientRect();
        return { top, bottom };
    };
    const page = document.scrollingElement;
    return {
        width: innerWidth,
        height: innerHeight,
        scrolls: page.scrollWidth > innerWidth || page.scrollHeight > innerHeight,
        compact: document.querySelector(".shell").classList.contains("compact"),
        viewport: box(".viewport"),
        footer: box(".footer"),
    };
}"""


def test_the_menus_of_the_header_stay_in_the_window(url, page):
    """Every menu of the header is inside the window with a margin of 8 px, also on
    a phone in portrait (#402); on a desktop, a menu opens at its button as before.
    A phone has one menu, File, with Help and the theme (#533), which scrolls in a
    window lower than it."""
    page.goto(url)
    page.get_by_role("button", name="Theme", exact=True).wait_for()

    def opened(name):
        button = page.get_by_role("button", name=name, exact=True)
        button.click()
        menu = page.get_by_role("menu", name=name, exact=True)
        menu.wait_for()
        return button.bounding_box(), menu

    for width, height in [(390, 844), (360, 740), (844, 390)]:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(300)
        # Help and the theme are in File
        for name in ["Help", "Theme"]:
            assert not page.get_by_role("button", name=name, exact=True).count()
        _, menu = opened("File")
        whole = menu.bounding_box()
        assert whole["y"] + whole["height"] <= height, (width, whole)
        # every item too, i.e. its label and its hint are not cut off
        for box in [whole] + [
            item.bounding_box()
            for item in menu.get_by_role("menuitem").all()
            + menu.get_by_role("menuitemradio").all()
        ]:
            assert box["x"] >= 8 - 0.5, (width, box)
            assert box["x"] + box["width"] <= width - 8 + 0.5, (width, box)
        # the last item, the theme System, is reached by scrolling the menu
        last = menu.get_by_role("menuitemradio", name="System")
        last.scroll_into_view_if_needed()
        box = last.bounding_box()
        assert box["y"] + box["height"] <= height, (width, box)
        page.keyboard.press("Escape")
        menu.wait_for(state="detached")

    page.set_viewport_size({"width": 1280, "height": 800})
    page.wait_for_timeout(300)
    for name, end in [("File", False), ("Help", False), ("Theme", True)]:
        button, menu = opened(name)
        box = menu.bounding_box()
        if end:
            assert abs(box["x"] + box["width"] - button["x"] - button["width"]) < 1
        else:
            assert abs(box["x"] - button["x"]) < 1
        page.keyboard.press("Escape")
        menu.wait_for(state="detached")
    # an Esc right after the click closes the menu: its focus and its keys are there
    # before it is painted
    for name in ["File", "Help", "Theme"]:
        page.get_by_role("button", name=name, exact=True).click()
        page.keyboard.press("Escape")
        page.get_by_role("menu", name=name, exact=True).wait_for(state="detached")


def test_the_logo_hides_the_browser_of_the_desktop(url, page):
    """The logo of the header shows or hides the browser of a wide window (#579),
    also with Ctrl+B: the viewport takes its width, and the choice is kept after a
    reload. In a narrow window, the logo opens the drawer of the browser."""
    page.set_viewport_size({"width": 1280, "height": 800})
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    logo = page.get_by_role("button", name="Browser", exact=True)
    viewport = page.locator("main[aria-label='Viewport']")
    browser = page.locator("#browser")
    wide = viewport.bounding_box()["width"]
    assert browser.is_visible() and logo.get_attribute("aria-expanded") == "true"

    logo.click()
    assert not browser.is_visible()
    assert viewport.bounding_box()["width"] > wide + 200
    page.reload()
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    assert not browser.is_visible()
    assert logo.get_attribute("aria-expanded") == "false"
    page.locator("body").press("Control+b")
    assert browser.is_visible()
    assert abs(viewport.bounding_box()["width"] - wide) < 1

    # a narrow window: the logo opens and closes the drawer
    page.set_viewport_size({"width": 900, "height": 700})
    page.wait_for_timeout(300)
    assert not browser.is_visible()
    logo.click()
    assert browser.is_visible()
    logo.click()
    assert not browser.is_visible()
    assert page.errors == []


def test_the_compact_layout_of_a_phone(url, page):
    """The compact layout of phones and short windows (#378): the page does not
    scroll, the footer is below the viewport, which has at least 70 % of the height
    in portrait, and every control is in the window."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    title = page.get_by_role("heading", name="Bar of two materials", exact=True)
    page.get_by_role("dialog").locator("li").filter(has=title).get_by_role(
        "button", name="Open"
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    # the desktop keeps its layout
    assert not page.evaluate(LAYOUT)["compact"]
    assert page.get_by_role("button", name="Undo").is_visible()
    # the command line behind its button, also on the desktop (#527)
    assert page.get_by_role("button", name="Command line").is_visible()
    assert not page.get_by_role("combobox", name="Command").is_visible()

    def inside(name, width, height, role="button"):
        box = page.get_by_role(role, name=name, exact=True).bounding_box()
        assert box, name
        assert box["x"] >= 0 and box["x"] + box["width"] <= width, name
        assert box["y"] >= 0 and box["y"] + box["height"] <= height, name

    tabs = ["Mesh", "Materials", "Sections", "Loads & BCs", "Steps & Job", "Script"]
    for width, height, compact in [
        (390, 844, True),
        (844, 390, True),
        (768, 1024, False),
    ]:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(300)
        layout = page.evaluate(LAYOUT)
        assert layout["compact"] == compact, (width, height)
        assert not layout["scrolls"], (width, height)
        assert layout["footer"]["bottom"] <= height
        assert layout["viewport"]["bottom"] <= layout["footer"]["top"]
        share = (layout["viewport"]["bottom"] - layout["viewport"]["top"]) / height
        if height > width:
            assert share >= 0.7, (width, height, share)
        # Help and the theme of a phone are in File (#533)
        menus = ["File"] if compact else ["File", "Help", "Theme"]
        # the logo opens the drawer of the browser (#579)
        for name in ["Browser", "Solve", *menus, "Model", "Results"]:
            inside(name, width, height)
        # every tab, in a row that scrolls; a compact one opens its commands
        for name in tabs:
            tab = page.get_by_role("tab", name=name, exact=True)
            tab.click()
            assert tab.get_attribute("aria-selected") == "true"
            inside(name, width, height, role="tab")
        page.get_by_role("tab", name="Mesh", exact=True).click()
        if compact:
            panel = page.locator("#ribbon-panel")
            assert panel.is_visible()
            assert not page.evaluate(LAYOUT)["scrolls"]
            panel.get_by_role("button", name="Point set").click()
            page.get_by_role("dialog").get_by_role("button", name="Cancel").click()
            assert not panel.is_visible()
            # the command line behind its button
            command = page.get_by_role("combobox", name="Command")
            assert not command.is_visible()
            page.get_by_role("button", name="Command line").click()
            assert command.is_visible()
            assert page.evaluate("document.activeElement.id") == "command"
            assert not page.evaluate(LAYOUT)["scrolls"]
            page.get_by_role("button", name="Command line").click()

    # the results: the contour and the substep in one row, the other controls behind
    # a button, the toolbar of the view in one row, the curve below or beside the view
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("button", name="Solve", exact=True).click()
    page.get_by_role("button", name="Show results").click(timeout=120_000)
    page.get_by_role("toolbar", name="View").wait_for(timeout=60_000)
    for width, height, compact in [
        (390, 844, True),
        (844, 390, True),
        (768, 1024, False),
    ]:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(300)
        layout = page.evaluate(LAYOUT)
        assert not layout["scrolls"], (width, height)
        assert layout["viewport"]["bottom"] <= layout["footer"]["top"]
        share = (layout["viewport"]["bottom"] - layout["viewport"]["top"]) / height
        if height > width:
            assert share >= 0.7, (width, height, share)
        for name in ["Model", "Results", "Play", "Contour settings"]:
            inside(name, width, height)
        inside("Contour", width, height, role="combobox")
        inside("Substep 10 of 11", width, height, role="slider")
        if not compact:
            continue
        toolbar = page.get_by_role("toolbar", name="View")
        assert toolbar.bounding_box()["height"] < 50, (width, height)
        toolbar.get_by_role("button", name="Min/Max").scroll_into_view_if_needed()
        inside("Min/Max", width, height)
        more = page.get_by_role("button", name="More controls")
        more.click()
        for name in ["Scale", "Undeformed", "Curve", "Live results"]:
            field = page.get_by_label(name, exact=True)
            if name != "Scale":
                field = page.get_by_role("button", name=name, exact=True)
            box = field.bounding_box()
            assert box and box["x"] + box["width"] <= width, name
            assert box["y"] + box["height"] <= height, name
        assert not page.evaluate(LAYOUT)["scrolls"]
        # the curve is off on a phone; it takes a part of the view, not covers it
        curve = page.get_by_role("button", name="Curve", exact=True)
        assert curve.get_attribute("aria-pressed") == "false"
        curve.click()
        more.click()
        card = page.get_by_role("region", name="Force-displacement curve")
        sheet, viewer = page.evaluate(
            """() => [".overlay-side", 'main[aria-label="Results"] .viewer'].map(
                (s) => document.querySelector(s).getBoundingClientRect().toJSON())"""
        )
        if height > width:
            assert viewer["bottom"] <= sheet["top"] + 1
        else:
            assert viewer["right"] <= sheet["left"] + 1
        assert card.bounding_box()["x"] + card.bounding_box()["width"] <= width
        assert not page.evaluate(LAYOUT)["scrolls"]
        card.get_by_role("button", name="Close the curve").click()
    assert page.errors == []


def test_the_color_bar_of_a_phone(url, page):
    """On a narrow view the color bar has the short name of the contour in one line
    and keeps the space of the axes; the picture of the view has the full title
    (#535)."""
    # the texts that the picture export draws
    page.add_init_script(
        """(() => {
          window.drawnTexts = [];
          const fill = CanvasRenderingContext2D.prototype.fillText;
          CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
            window.drawnTexts.push(String(text));
            return fill.call(this, text, ...rest);
          };
        })()"""
    )
    page.context.add_init_script(RECORD_SAVES)
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    # a sample with units, whose full title of the scalar bar is long
    title = page.get_by_role(
        "heading", name="Hyperelastic mount on a plate", exact=True
    )
    page.get_by_role("dialog").locator("li").filter(has=title).get_by_role(
        "button", name="Open"
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    page.get_by_role("button", name="Solve", exact=True).click()
    page.get_by_role("button", name="Show results").click(timeout=120_000)
    page.get_by_role("combobox", name="Contour").select_option("stress_mises")
    short = page.locator(".app-scalar-bar .fv-bar-short")
    page.wait_for_function(
        "document.querySelector('.app-scalar-bar .fv-bar-short')?.textContent"
        " === 'Von Mises stress [MPa]'",
        timeout=60_000,
    )
    assert short.is_visible()
    assert not page.locator(".app-scalar-bar .fv-bar-full").is_visible()
    assert short.get_attribute("title") == "Von Mises equivalent Cauchy stress [MPa]"
    # one line, right of the axes, inside the view
    box = short.bounding_box()
    assert box["height"] < 20, box
    bars = page.locator(".app-scalar-bar").bounding_box()
    axes = page.locator(".app-scalar-bar").locator("xpath=..").locator(".fv-axes")
    axes = axes.bounding_box()
    assert bars["x"] >= axes["x"] + axes["width"] - 1, (bars, axes)
    assert bars["x"] + bars["width"] <= 390, bars

    # the picture has the full title, and the view keeps the short one
    page.evaluate("window.drawnTexts = []")
    _, data = saved(
        page,
        lambda: (
            page.get_by_role("button", name="File", exact=True).click(),
            page.get_by_role("menuitem", name="Picture of the view").click(),
        ),
    )
    assert data.startswith(b"\x89PNG")
    drawn = page.evaluate("window.drawnTexts")
    assert "Von Mises equivalent Cauchy stress [MPa]" in drawn, drawn
    assert "Von Mises stress [MPa]" not in drawn, drawn
    assert short.is_visible()

    # a wide view keeps the full title
    page.set_viewport_size({"width": 1280, "height": 800})
    page.wait_for_timeout(300)
    assert page.locator(".app-scalar-bar .fv-bar-full").is_visible()
    assert not short.is_visible()


def test_the_properties_of_a_phone_as_a_sheet(url, page):
    """On a phone in portrait the properties are a sheet from the bottom over the
    whole width at half the height, the view above it; its handle gives it the full
    height, and the labels of a form are above their fields (#534). A phone in
    landscape keeps the drawer from the right."""
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    title = page.get_by_role("heading", name="Bar of two materials", exact=True)
    page.get_by_role("dialog").locator("li").filter(has=title).get_by_role(
        "button", name="Open"
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    page.get_by_role("button", name="Browser").click()
    page.get_by_role("navigation", name="Model browser").get_by_text(
        "fixed", exact=True
    ).click()
    sheet = page.get_by_role("region", name="Properties")
    sheet.wait_for()
    page.wait_for_timeout(300)

    def boxes():
        return (
            sheet.bounding_box(),
            page.get_by_role("main", name="Viewport").bounding_box(),
            page.locator(".footer").bounding_box(),
        )

    box, view, footer = boxes()
    assert box["x"] == 0 and box["width"] == 390, box
    assert abs(box["y"] + box["height"] - footer["y"]) < 1, (box, footer)
    # half of the height between the ribbon and the footer, the view above it
    assert abs(box["height"] - view["height"]) < 2, (box, view)
    assert view["y"] + view["height"] <= box["y"] + 1, (view, box)

    # the labels above their fields, the fields of the whole width
    label = sheet.get_by_text("Point set", exact=True).bounding_box()
    field = sheet.get_by_label("Point set", exact=True).bounding_box()
    assert label["y"] + label["height"] <= field["y"], (label, field)
    assert abs(field["x"] - label["x"]) < 1 and field["width"] > 330, field

    # the full height by the handle, and back
    handle = sheet.get_by_role("button", name="Full height")
    handle.click()
    assert handle.get_attribute("aria-expanded") == "true"
    page.wait_for_timeout(400)
    full, view, footer = boxes()
    assert full["height"] > 1.9 * box["height"], (full, box)
    handle.click()
    page.wait_for_timeout(400)
    assert abs(sheet.bounding_box()["height"] - box["height"]) < 1

    # a drag to the top gives the full height too
    grip = handle.bounding_box()
    x, y = grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x, y - 200, steps=5)
    page.mouse.up()
    page.wait_for_timeout(400)
    assert handle.get_attribute("aria-expanded") == "true"

    # a phone in landscape: the drawer from the right, without the handle
    page.set_viewport_size({"width": 844, "height": 390})
    page.wait_for_timeout(400)
    box = sheet.bounding_box()
    assert abs(box["x"] + box["width"] - 844) < 1 and box["width"] < 400, box
    assert not handle.is_visible()


def test_a_stacked_profile_revolved_and_solved(url, page):
    """A profile of three rectangles stacked into one mesh with the ribbon, revolved
    and solved (#394): the next operation takes the stacked mesh, not all meshes."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)

    def command(text, done):
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(done).first.wait_for(timeout=60_000)

    for name, x in [("left", 0), ("middle", 1), ("right", 2)]:
        parameters = f'{{"a": [{x}, 1], "b": [{x + 1}, 2], "n": [3, 3]}}'
        command(
            f'mesh.generate {{"name": "{name}", "tool": "Rectangle", '
            f'"parameters": {parameters}}}',
            f"Created {name}.",
        )

    def operation(tool, name):
        page.get_by_role("button", name="Operations").click()
        page.get_by_role("menuitem", name=tool, exact=True).click()
        dialog = page.get_by_role("dialog")
        dialog.get_by_label("Name", exact=True).fill(name)
        return dialog

    # the meshes that no other tool takes, each a checkbox
    dialog = operation("Stack", "profile")
    for name in ["left", "middle", "right"]:
        assert dialog.get_by_role("checkbox", name=name, exact=True).is_checked()
    # two or more
    for name in ["middle", "right"]:
        dialog.get_by_role("checkbox", name=name, exact=True).uncheck()
    dialog.get_by_text("Select at least two.").wait_for()
    for name in ["middle", "right"]:
        dialog.get_by_role("checkbox", name=name, exact=True).check()
    dialog.get_by_role("button", name="Create").click()
    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("stack left, middle, right · construction").wait_for()

    dialog = operation("Revolve", "body")
    assert dialog.locator("select[id$='-inputs']").input_value() == "profile"
    dialog.get_by_label("n", exact=True).fill("5")
    dialog.get_by_label("φ [°]").fill("90")
    dialog.get_by_role("button", name="Create").click()
    tree.get_by_text("revolve profile · n = 5").wait_for()
    for text in [
        'cellset.from_file {"name": "cells", "mesh": "body"}',
        'material.add {"name": "rubber", "model": "NeoHooke", "parameters": {"mu": 1}}',
        'section.add {"name": "solid", "cellset": "cells", "material": "rubber", '
        '"formulation": "u-p-J", "bulk": 5000}',
        'pointset.add {"name": "start", "select": {"axis": "x", "value": 0}}',
        'pointset.add {"name": "end", "select": {"axis": "x", "value": 3}}',
        'boundary.add {"name": "fixed", "pointset": "start", '
        '"constrained": ["x", "y", "z"]}',
        'boundary.add {"name": "pull", "pointset": "end", "constrained": ["x"]}',
        'step.add {"name": "tension", "ramp": {"num": 3, '
        '"items": [{"target": "pull", "end": 0.3}]}}',
        'job.add {"name": "job", "steps": ["tension"], "curve": "pull"}',
    ]:
        name = text.split('"name": "')[1].split('"')[0]
        command(text, f"Created {name}.")
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("button", name="Solve", exact=True).click()
    results = page.get_by_role("button", name="Show results")
    results.wait_for(timeout=120_000)
    summary = page.get_by_text("substeps in").first.inner_text()
    assert "4 substeps" in summary and "Last substep: ux = 0.3" in summary
    results.click()
    page.locator(
        ".app-scalar-bar .fv-bar-title:visible", has_text="Displacement"
    ).wait_for(timeout=60_000)
    assert page.errors == []


def test_a_bar_extruded_along_an_arc(url, page):
    """A square section extruded along a quarter of a circle with the mesh tools
    (#516): the section, a point revolved into the arc, and the extrusion with its
    three inputs, in the app and in the browser."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)

    def command(text, done):
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(done).first.wait_for(timeout=60_000)

    def tool(name, kind, parameters, inputs=None):
        fields = {"name": name, "tool": kind, "parameters": parameters}
        if inputs:
            fields["inputs"] = inputs
        command(f"mesh.generate {json.dumps(fields)}", f"Created {name}.")

    tool("flat", "Rectangle", {"a": [1.5, 0.5], "b": [2.5, 1.5], "n": [3, 3]})
    tool("section", "embed", {"value": 0}, ["flat"])
    tool("point", "Point", {"a": 2})
    tool("point_2d", "embed", {"value": 1}, ["point"])
    tool("arc", "revolve", {"n": 7, "phi": 90, "axis": "x"}, ["point_2d"])
    tool("bar", "extrude", {}, ["section", "arc"])

    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("bar", exact=True).click()
    properties = page.get_by_role("region", name="Properties")
    assert properties.get_by_label("Section", exact=True).input_value() == "section"
    assert properties.get_by_label("Path", exact=True).input_value() == "arc"
    assert properties.get_by_label("End section (optional)").input_value() == ""
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    page.locator(".viewport:visible canvas").first.wait_for()
    assert page.errors == []


def test_a_cube_triangulated_with_the_ribbon(url, page):
    """A cube made into tetrahedrons with the ribbon (#516): its mesh is the input of
    the tool, which the worker makes without issues."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    fields = {"name": "block", "tool": "Cube", "parameters": {"n": [3, 3, 3]}}
    line = command_line(page)
    line.fill(f"mesh.generate {json.dumps(fields)}")
    line.press("Enter")
    page.get_by_text("Created block.").first.wait_for(timeout=60_000)

    page.get_by_role("button", name="Operations").click()
    page.get_by_role("menuitem", name="Triangulate", exact=True).click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Name", exact=True).fill("tets")
    assert dialog.locator("select[id$='-inputs']").input_value() == "block"
    dialog.get_by_role("button", name="Create").click()
    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("triangulate block").wait_for()
    tree.get_by_text("tets", exact=True).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    page.locator(".viewport:visible canvas").first.wait_for()
    assert page.errors == []


def test_a_cube_subdivided_with_the_ribbon(url, page):
    """A cube refined with the ribbon (#516): its mesh is the input of the tool, which
    the worker makes without issues."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    fields = {"name": "block", "tool": "Cube", "parameters": {"n": [3, 3, 3]}}
    line = command_line(page)
    line.fill(f"mesh.generate {json.dumps(fields)}")
    line.press("Enter")
    page.get_by_text("Created block.").first.wait_for(timeout=60_000)

    page.get_by_role("button", name="Operations").click()
    page.get_by_role("menuitem", name="Subdivide", exact=True).click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Name", exact=True).fill("fine")
    assert dialog.locator("select[id$='-inputs']").input_value() == "block"
    dialog.get_by_role("button", name="Create").click()
    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("subdivide block").wait_for()
    tree.get_by_text("fine", exact=True).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    page.locator(".viewport:visible canvas").first.wait_for()
    assert page.errors == []


def test_a_cube_converted_with_the_ribbon(url, page):
    """A cube converted into quadratic cells with the ribbon (#605, #661), with
    points at the middle of the faces: the worker makes its hexahedron27 cells
    without issues, and the browser names the tool and the cell types."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    fields = {"name": "block", "tool": "Cube", "parameters": {"n": [3, 3, 3]}}
    line = command_line(page)
    line.fill(f"mesh.generate {json.dumps(fields)}")
    line.press("Enter")
    page.get_by_text("Created block.").first.wait_for(timeout=60_000)

    page.get_by_role("button", name="Operations").click()
    # Convert cells, not Convert, kept for the projects that have it (#661)
    assert page.get_by_role("menuitem", name="Convert", exact=True).count() == 0
    page.get_by_role("menuitem", name="Convert cells", exact=True).click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Name", exact=True).fill("quadratic")
    assert dialog.locator("select[id$='-inputs']").input_value() == "block"
    # the cell types that hexahedrons convert to, the first one by default
    target = dialog.get_by_label("To cell type")
    assert target.input_value() == "hexahedron20"
    options = target.locator("option").all_inner_texts()
    assert [o for o in options if o] == ["hexahedron20", "hexahedron27"]
    dialog.get_by_text("From hexahedron, the cells of 'block'").wait_for()
    target.select_option("hexahedron27")
    dialog.get_by_role("button", name="Create").click()
    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("convert_cells block · hexahedron → hexahedron27").wait_for()
    tree.get_by_text("quadratic", exact=True).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    page.locator(".viewport:visible canvas").first.wait_for()
    assert page.errors == []


def test_an_imported_half_mirrored_stacked_and_solved(url, page):
    """The half of a bar of a file, mirrored and stacked into the whole with the
    ribbon, and solved (#438): the mesh tools take a mesh of a file like a mesh made
    by them, shown below the mesh that uses it."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)

    def command(text, done):
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(done).first.wait_for(timeout=60_000)

    command('mesh.import {"name": "half", "file": "half.vtu"}', "Created half.")
    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("half", exact=True).click()
    half = Path(__file__).parents[1] / "golden" / "bar_mirrored_half" / "half.vtu"
    page.get_by_test_id("mesh-file").set_input_files(str(half))
    page.get_by_text("hexahedron", exact=False).first.wait_for(timeout=60_000)

    def operation(tool, name):
        page.get_by_role("button", name="Operations").click()
        page.get_by_role("menuitem", name=tool, exact=True).click()
        dialog = page.get_by_role("dialog")
        dialog.get_by_label("Name", exact=True).fill(name)
        return dialog

    # the imported mesh is the input of the mirror
    dialog = operation("Mirror", "other")
    assert dialog.locator("select[id$='-inputs']").input_value() == "half"
    dialog.get_by_label("value", exact=True).fill("1.5")
    dialog.get_by_role("button", name="Create").click()
    tree.get_by_text("mirror half").wait_for()
    dialog = operation("Stack", "bar")
    dialog.get_by_role("checkbox", name="half", exact=True).check()
    assert dialog.get_by_role("checkbox", name="other", exact=True).is_checked()
    dialog.get_by_role("button", name="Create").click()
    tree.get_by_text("stack half, other").wait_for()
    for text in [
        'cellset.from_file {"name": "cells", "mesh": "bar"}',
        'material.add {"name": "rubber", "model": "NeoHookeCompressible", '
        '"parameters": {"mu": 1, "lmbda": 2}}',
        'section.add {"name": "body", "cellset": "cells", "material": "rubber", '
        '"formulation": "u"}',
        'pointset.add {"name": "left", "select": {"axis": "x", "value": 0}}',
        'pointset.add {"name": "right", "select": {"axis": "x", "value": 3}}',
        'boundary.add {"name": "fixed", "pointset": "left", '
        '"constrained": ["x", "y", "z"]}',
        'boundary.add {"name": "move", "pointset": "right", "constrained": ["x"]}',
        'step.add {"name": "step_1", "ramp": {"num": 5, '
        '"items": [{"target": "move", "end": 0.5}]}}',
        'job.add {"name": "job_1", "steps": ["step_1"], "curve": "move"}',
    ]:
        name = text.split('"name": "')[1].split('"')[0]
        command(text, f"Created {name}.")
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("button", name="Solve", exact=True).click()
    results = page.get_by_role("button", name="Show results")
    results.wait_for(timeout=120_000)
    summary = page.get_by_text("substeps in").first.inner_text()
    # the force of the bar of the golden cases, made of one piece
    assert "6 substeps" in summary
    assert "Last substep: ux = 0.5, Fx = 0.4005" in summary
    assert page.errors == []


def test_the_cell_sets_of_a_half_moved_to_the_whole_and_solved(url, page):
    """The half of a bar of two materials of a file with a cell tag, imported with a
    cell set per tag value, mirrored and stacked into the whole, which keeps the tag
    (#438): the cell sets move to the whole in their properties."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)

    page.get_by_role("tabpanel").get_by_role("button", name="Import mesh").click()
    dialog = page.get_by_role("dialog")
    golden = Path(__file__).parents[1] / "golden"
    half = golden / "bar_two_materials_mirrored" / "half.vtu"
    dialog.get_by_test_id("file-picker").set_input_files(str(half))
    dialog.get_by_text("material = 2, 48 cells").wait_for(timeout=60_000)
    dialog.get_by_role("button", name="Import", exact=True).click()
    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("half.vtu · tag material").wait_for()

    def command(text):
        name = text.split('"name": "')[1].split('"')[0]
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(f"Created {name}.").first.wait_for(timeout=60_000)

    command(
        'mesh.generate {"name": "other", "tool": "mirror", "inputs": ["half"], '
        '"parameters": {"axis": "y", "value": 0.5}}'
    )
    command(
        'mesh.generate {"name": "bar", "tool": "stack", "inputs": ["half", "other"], '
        '"parameters": {"decimals": 10}}'
    )
    tree.get_by_text("stack half, other · tag material").wait_for()
    properties = page.get_by_role("region", name="Properties")
    for name in ["material_1", "material_2"]:
        tree.get_by_text(name, exact=True).click()
        properties.locator("select[id$='-mesh']").select_option("bar")
        properties.get_by_role("button", name="Apply").click()
        properties.locator("select[id$='-mesh']").filter(has_text="bar").wait_for()
    for text in [
        'material.add {"name": "steel_like", "model": "LinearElasticLargeStrain", '
        '"parameters": {"E": 10, "nu": 0.3}}',
        'material.add {"name": "rubber", "model": "NeoHooke", "parameters": {"mu": 1}}',
        'section.add {"name": "hard_body", "cellset": "material_1", '
        '"material": "steel_like", "formulation": "u"}',
        'section.add {"name": "soft_body", "cellset": "material_2", '
        '"material": "rubber", "formulation": "u-p-J", "bulk": 5000}',
        'pointset.add {"name": "left", "select": {"axis": "x", "value": 0}}',
        'pointset.add {"name": "right", "select": {"axis": "x", "value": 3}}',
        'boundary.add {"name": "fixed", "pointset": "left", '
        '"constrained": ["x", "y", "z"]}',
        'boundary.add {"name": "move", "pointset": "right", "constrained": ["x"]}',
        'step.add {"name": "step_1", "ramp": {"num": 5, '
        '"items": [{"target": "move", "end": 0.5}]}}',
        'job.add {"name": "job_1", "steps": ["step_1"], "curve": "move"}',
    ]:
        command(text)
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("button", name="Solve", exact=True).click()
    results = page.get_by_role("button", name="Show results")
    results.wait_for(timeout=120_000)
    summary = page.get_by_text("substeps in").first.inner_text()
    # the force of the bar of two materials of the golden cases, of one file
    assert "6 substeps" in summary
    assert "Last substep: ux = 0.5, Fx = 0.6632" in summary, summary
    assert page.errors == []


def test_a_profile_of_a_file_revolved_and_solved(url, page):
    """A profile of quads with z = 0 imported into a 3D model as a construction mesh
    with the import dialog, revolved with the ribbon and solved (#438)."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)

    page.get_by_role("tabpanel").get_by_role("button", name="Import mesh").click()
    dialog = page.get_by_role("dialog")
    golden = Path(__file__).parents[1] / "golden"
    profile = golden / "tube_revolved_profile" / "profile.vtu"
    dialog.get_by_test_id("file-picker").set_input_files(str(profile))
    construction = dialog.get_by_label("Construction mesh", exact=False)
    construction.wait_for(timeout=60_000)
    assert construction.is_checked()
    dialog.get_by_text("quad, 12 cells, construction").wait_for()
    dialog.get_by_role("button", name="Import", exact=True).click()
    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("profile.vtu · construction").wait_for()

    page.get_by_role("button", name="Operations").click()
    page.get_by_role("menuitem", name="Revolve", exact=True).click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Name", exact=True).fill("body")
    assert dialog.locator("select[id$='-inputs']").input_value() == "profile"
    dialog.get_by_label("n", exact=True).fill("5")
    dialog.get_by_label("φ [°]").fill("90")
    dialog.get_by_role("button", name="Create").click()
    tree.get_by_text("revolve profile · n = 5").wait_for()

    def command(text):
        name = text.split('"name": "')[1].split('"')[0]
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(f"Created {name}.").first.wait_for(timeout=60_000)

    for text in [
        'cellset.from_file {"name": "cells", "mesh": "body"}',
        'material.add {"name": "rubber", "model": "NeoHooke", "parameters": {"mu": 1}}',
        'section.add {"name": "solid", "cellset": "cells", "material": "rubber", '
        '"formulation": "u-p-J", "bulk": 5000}',
        'pointset.add {"name": "start", "select": {"axis": "x", "value": 0}}',
        'pointset.add {"name": "end", "select": {"axis": "x", "value": 3}}',
        'boundary.add {"name": "fixed", "pointset": "start", '
        '"constrained": ["x", "y", "z"]}',
        'boundary.add {"name": "pull", "pointset": "end", "constrained": ["x"]}',
        'step.add {"name": "tension", "ramp": {"num": 3, '
        '"items": [{"target": "pull", "end": 0.3}]}}',
        'job.add {"name": "job", "steps": ["tension"], "curve": "pull"}',
    ]:
        command(text)
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("button", name="Solve", exact=True).click()
    results = page.get_by_role("button", name="Show results")
    results.wait_for(timeout=120_000)
    summary = page.get_by_text("substeps in").first.inner_text()
    assert "4 substeps" in summary and "Last substep: ux = 0.3" in summary
    assert page.errors == []


def test_a_step_that_releases_a_boundary_solved(url, page):
    """A step without a boundary, made with its form, and solved (#393): the
    viewport fades the boundary with the step selected, the free end springs back,
    and the curve of the boundary gets a note."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)

    def command(text):
        name = text.split('"name": "')[1].split('"')[0]
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(f"Created {name}.").first.wait_for(timeout=60_000)

    for text in [
        'mesh.generate {"name": "bar", "tool": "Cube", '
        '"parameters": {"a": [0, 0, 0], "b": [3, 1, 1], "n": [4, 2, 2]}}',
        'cellset.from_file {"name": "cells", "mesh": "bar"}',
        'material.add {"name": "rubber", "model": "NeoHooke", "parameters": {"mu": 1}}',
        'section.add {"name": "solid", "cellset": "cells", "material": "rubber", '
        '"formulation": "u-p-J", "bulk": 5000}',
        'pointset.add {"name": "start", "select": {"axis": "x", "value": 0}}',
        'pointset.add {"name": "end", "select": {"axis": "x", "value": 3}}',
        'boundary.add {"name": "fixed", "pointset": "start", '
        '"constrained": ["x", "y", "z"]}',
        'boundary.add {"name": "pull", "pointset": "end", "constrained": ["x"]}',
        'step.add {"name": "tension", "ramp": {"num": 3, '
        '"items": [{"target": "pull", "end": 0.3}]}}',
    ]:
        command(text)

    # the boundaries of the step: all by default, here only fixed
    page.get_by_role("tab", name="Steps & Job", exact=True).click()
    page.locator("#ribbon-panel").get_by_role("button", name="Step", exact=True).click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Name", exact=True).fill("release")
    boundaries = dialog.get_by_role("group", name="Boundaries")
    every = boundaries.get_by_role("checkbox", name="All", exact=True)
    assert every.is_checked()
    assert boundaries.get_by_role("checkbox", name="pull").is_disabled()
    switched_on = dialog.get_by_label("Switched on")
    assert switched_on.locator("option").all_inner_texts() == [
        "At the start of the step (default)",
        "At the start of the job",
    ]
    # unchecked, All keeps every boundary checked, to leave one out (#563)
    every.uncheck()
    boundaries.get_by_role("checkbox", name="pull").uncheck()
    assert boundaries.get_by_role("checkbox", name="fixed", exact=True).is_checked()
    dialog.get_by_role("button", name="Create").click()
    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("no ramp · off: pull").wait_for()
    # selected, the viewport fades what is off in the step
    tree.get_by_text("release", exact=True).click()
    page.get_by_role("main", name="Viewport").get_by_text(
        "Off in release (faded): pull", exact=True
    ).wait_for()

    command('job.add {"name": "job", "steps": ["tension", "release"], "curve": "pull"}')
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    # the note of the curve, in the properties of the job
    page.get_by_text(
        "job 'job' records the curve of 'pull', which is off in step 'release': "
        "its force is zero there."
    ).wait_for()

    page.get_by_role("button", name="Solve", exact=True).click()
    results = page.get_by_role("button", name="Show results")
    results.wait_for(timeout=120_000)
    summary = page.get_by_text("substeps in").first.inner_text()
    # the free end springs back: no displacement and no force
    assert "5 substeps" in summary
    last = summary.split("Last substep: ")[1]
    ux, fx = (float(part.split(" = ")[1]) for part in last.split(", "))
    assert abs(ux) < 1e-8 and abs(fx) < 1e-8
    results.click()
    page.locator(
        ".app-scalar-bar .fv-bar-title:visible", has_text="Displacement"
    ).wait_for(timeout=60_000)
    assert page.errors == []


def test_a_section_switched_to_the_three_field_variation_solved(url, page):
    """A section of a material with its bulk modulus switched from the displacement
    formulation to the three-field variation in its properties, and solved (#420):
    the form shows when to use it and no bulk modulus of the section, and the script
    has fem.ThreeFieldVariation."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)

    def command(text):
        name = text.split('"name": "')[1].split('"')[0]
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(f"Created {name}.").first.wait_for(timeout=60_000)

    for text in [
        'mesh.generate {"name": "bar", "tool": "Cube", '
        '"parameters": {"a": [0, 0, 0], "b": [3, 1, 1], "n": [4, 2, 2]}}',
        'cellset.from_file {"name": "cells", "mesh": "bar"}',
        'material.add {"name": "rubber", "model": "NeoHooke", '
        '"parameters": {"mu": 1, "bulk": 5000}}',
        'section.add {"name": "solid", "cellset": "cells", "material": "rubber", '
        '"formulation": "u"}',
        'pointset.add {"name": "start", "select": {"axis": "x", "value": 0}}',
        'pointset.add {"name": "end", "select": {"axis": "x", "value": 3}}',
        'boundary.add {"name": "fixed", "pointset": "start", '
        '"constrained": ["x", "y", "z"]}',
        'boundary.add {"name": "pull", "pointset": "end", "constrained": ["x"]}',
        'step.add {"name": "tension", "ramp": {"num": 3, '
        '"items": [{"target": "pull", "end": 0.3}]}}',
        'job.add {"name": "job", "steps": ["tension"], "curve": "pull"}',
    ]:
        command(text)

    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("solid", exact=True).click()
    properties = page.get_by_role("region", name="Properties")
    properties.get_by_label("Formulation").select_option(label="Three-field variation")
    properties.get_by_text(
        "Any material with a volumetric part, also compressible or strain-based; "
        "the slowest"
    ).wait_for()
    assert properties.get_by_label("Bulk modulus").count() == 0
    properties.get_by_role("button", name="Apply").click()
    tree.get_by_text("rubber · u-p-J-three-field").wait_for()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("tab", name="Script", exact=True).click()
    page.get_by_text(
        "solid_solid = fem.SolidBody(fem.ThreeFieldVariation(rubber), field_solid)"
    ).wait_for(timeout=60_000)

    page.get_by_role("button", name="Solve", exact=True).click()
    results = page.get_by_role("button", name="Show results")
    results.wait_for(timeout=120_000)
    summary = page.get_by_text("substeps in").first.inner_text()
    assert "4 substeps" in summary and "Last substep: ux = 0.3" in summary
    results.click()
    page.locator(
        ".app-scalar-bar .fv-bar-title:visible", has_text="Displacement"
    ).wait_for(timeout=60_000)
    assert page.errors == []


def test_a_cut_of_the_model(url, page):
    """A cut of the view in the Model workspace (#395): the meshes are cut by the
    local Python, and without the cut the view is the same as before."""
    page.context.add_init_script(RECORD_SAVES)
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    title = page.get_by_role("heading", name="Bushing made with mesh tools", exact=True)
    page.get_by_role("dialog").locator("li").filter(has=title).get_by_role(
        "button", name="Open"
    ).click()
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    # the meshes of the script are drawn
    cut = page.get_by_role("combobox", name="Cut")
    cut.wait_for(timeout=60_000)
    page.locator(".viewport-status").wait_for(state="detached", timeout=60_000)

    def picture():
        _, data = saved(page, lambda: export(page, "Picture of the view"))
        return base64.b64encode(data).decode()

    def changed(before):
        # the cut arrives from Python after the request
        for _ in range(50):
            after = picture()
            if page.evaluate(DIFFERENT, [before, after]) > 1000:
                return after
            page.wait_for_timeout(100)
        raise AssertionError("The view did not change.")

    whole = picture()
    assert cut.locator("option").all_inner_texts() == [
        "No cut",
        "Cut x",
        "Cut y",
        "Cut z",
    ]
    # by x at the middle of the bushing, through its rubber and its sleeves
    cut.select_option("x")
    field = page.get_by_role("spinbutton", name="Cut coordinate x")
    assert field.input_value() == "0"
    half = changed(whole)
    page.get_by_role("button", name="Hide x >").click()
    page.get_by_role("button", name="Hide x <").wait_for()
    changed(half)
    # without the cut, the view of the whole model again
    cut.select_option("")
    assert page.evaluate(DIFFERENT, [whole, picture()]) == 0
    assert page.errors == []


def test_a_cut_of_the_results(url, page):
    """A cut of the view in the Results workspace (#395): the bushing with steel
    sleeves cut at z = 0 through its axis, the von Mises stress inside its rubber,
    the cut face moving with the material from substep to substep."""
    page.context.add_init_script(RECORD_SAVES)
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    title = page.get_by_role("heading", name="Bushing made with mesh tools", exact=True)
    page.get_by_role("dialog").locator("li").filter(has=title).get_by_role(
        "button", name="Open"
    ).click()
    page.get_by_role("dialog", name=re.compile("^Parameters")).get_by_role(
        "button", name="Open", exact=True
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    # the cut of the Model workspace, by z at the middle: through the axis x
    page.get_by_role("combobox", name="Cut").select_option("z")
    assert page.get_by_role("spinbutton", name="Cut coordinate z").input_value() == "0"

    page.get_by_role("button", name="Solve", exact=True).click()
    shown = page.get_by_role("button", name="Show results")
    shown.wait_for(timeout=120_000)
    shown.click()
    choose_job(page, "twist")
    page.locator(".results-controls select").filter(
        has=page.locator("option[value=stress_mises]")
    ).select_option("stress_mises")
    page.locator(".app-scalar-bar .fv-bar-full", has_text="Von Mises").wait_for(
        timeout=60_000
    )
    view = page.get_by_role("main", name="Results")
    # the same cut in the results, a setting of the view
    cut = view.get_by_role("combobox", name="Cut")
    assert cut.input_value() == "z"
    set_pressed(page.get_by_role("button", name="Curve", exact=True), False)
    set_pressed(page.get_by_role("button", name="Undeformed", exact=True), False)
    # onto the cut face: the xy-plane, seen from the hidden half
    view.get_by_role("button", name="Views").click()
    page.get_by_role("menuitem", name="View of the xy-plane").click()
    page.locator(".viewport-status").wait_for(state="detached", timeout=60_000)

    def picture():
        _, data = saved(page, lambda: export(page, "Picture of the view"))
        assert data.startswith(b"\x89PNG")
        return base64.b64encode(data).decode()

    def values():
        # the values under the pointer along a line down the middle of the view,
        # across the sleeves and the rubber between them
        box = view.locator("canvas.fv-gl").first.bounding_box()
        tip = page.locator(".probe-tooltip")
        found = {}
        for i in range(2, 19):
            y = box["y"] + box["height"] * i / 20
            page.mouse.move(box["x"] + box["width"] * 0.5, y)
            page.wait_for_timeout(100)
            # the values of the cells, not the control point at the axis
            lines = tip.inner_text().splitlines() if tip.count() else []
            if len(lines) == 2 and lines[1].startswith("Cell "):
                found[i] = tuple(lines)
        page.mouse.move(box["x"] + 5, box["y"] + box["height"] - 5)
        return found

    last = picture()
    inside = values()
    # the rubber and the steel of the cut face, with their stresses
    assert any(w.endswith("of soft_body") for _, w in inside.values()), inside
    assert any(w.endswith("_steel") for _, w in inside.values()), inside
    assert all(v.startswith("Von Mises") for v, _ in inside.values())

    # the controls after the readouts stay in place from substep to substep (#577)
    undeformed = page.get_by_role("button", name="Undeformed", exact=True)
    left = undeformed.bounding_box()["x"]

    # an earlier substep: the cut face moved with the material
    substep = page.get_by_role("slider", name=re.compile("^Substep"))
    substep.fill("2")
    page.get_by_text("Substep 2 of 7").wait_for()
    assert abs(undeformed.bounding_box()["x"] - left) < 1
    page.locator(".viewport-status").wait_for(state="detached", timeout=60_000)
    earlier = picture()
    assert page.evaluate(DIFFERENT, [last, earlier]) > 1000
    assert values() != inside

    # without the cut: the whole bushing; with it again, the same picture as before
    cut.select_option("")
    page.locator(".viewport-status").wait_for(state="detached", timeout=60_000)
    assert page.evaluate(DIFFERENT, [earlier, picture()]) > 1000
    cut.select_option("z")
    page.locator(".viewport-status").wait_for(state="detached", timeout=60_000)
    assert page.evaluate(DIFFERENT, [earlier, picture()]) == 0
    substep.fill("0")
    page.get_by_text("Substep 0 of 7").wait_for()
    assert abs(undeformed.bounding_box()["x"] - left) < 1
    assert page.errors == []


def test_the_results_of_a_file_without_their_model(url, page):
    """The results of a job exported as XDMF and imported again (#414) in a new
    project: the elastic-plastic plate with a hole, with the units and the section
    of the file."""
    page.context.add_init_script(RECORD_SAVES)
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    card = page.locator(".sample-card").filter(
        has_text="Elastic-plastic plate with a hole"
    )
    card.get_by_role("button", name="Open").click()
    page.get_by_role("dialog").get_by_role("button", name="Open", exact=True).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    page.get_by_role("button", name="Solve", exact=True).click()
    page.get_by_role("button", name="Show results").wait_for(timeout=120_000)
    # with the strain tensor, which is not exported by default (#720)
    export(page, re.compile("Results of the job"))
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Strain tensor").check()
    button = dialog.get_by_role("button", name="Export", exact=True)
    name, data = saved(page, button.click)
    # the XDMF file and the HDF5 file of its data in a ZIP archive (#659)
    assert name.endswith("-job.xdmf.zip")
    stem = name.removesuffix(".xdmf.zip")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        assert sorted(archive.namelist()) == [f"{stem}.h5", f"{stem}.xdmf"]
        assert b'Name="felupe-studio"' in archive.read(f"{stem}.xdmf")

    # a new project without a model, its results imported from the file
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="New project").click()
    page.locator(".welcome").wait_for(timeout=60_000)
    page.get_by_role("button", name="Results", exact=True).click()
    page.get_by_test_id("import-results").set_input_files(
        files=[{"name": name, "mimeType": "application/zip", "buffer": data}]
    )
    page.get_by_text(f"Results of {name}").wait_for(timeout=60_000)
    page.get_by_text("Substep 21 of 22").wait_for()
    controls = page.locator(".results-controls")
    # a 2D model: no displacement in z
    assert controls.locator("option[value=displacement_z]").count() == 0
    # the components of the strain tensor of the file, not those of the stress (#720)
    assert controls.locator("option[value=strain_12]").count() == 1
    assert controls.locator("option[value=strain_23]").count() == 0
    assert controls.locator("option[value=stress_12]").count() == 0
    controls.locator("select").filter(
        has=page.locator("option[value=stress_mises]")
    ).select_option("stress_mises")
    # the units of the file
    page.locator(".app-scalar-bar .fv-bar-full", has_text="[MPa]").wait_for(
        timeout=60_000
    )
    page.locator(".viewport-status").wait_for(state="detached", timeout=60_000)

    # the values of the cells of the section of the file under the pointer
    view = page.get_by_role("main", name="Results")
    box = view.locator("canvas.fv-gl").first.bounding_box()
    tip = page.locator(".probe-tooltip")
    found = []
    for i in range(2, 19):
        page.mouse.move(box["x"] + box["width"] * i / 20, box["y"] + box["height"] / 2)
        page.wait_for_timeout(100)
        found += tip.inner_text().splitlines() if tip.count() else []
    assert any(line.endswith("of plate") for line in found), found
    assert page.errors == []


def test_the_results_of_a_file_of_felupe(url, page, tmp_path, monkeypatch):
    """The results of a job of FElupe, written by its XDMFWriterPlugin (#659): the
    XDMF file and the HDF5 file of its data, chosen together, a section of its
    cells."""
    import felupe as fem

    monkeypatch.chdir(tmp_path)
    mesh = fem.Cube(n=3)
    field = fem.FieldContainer([fem.Field(fem.RegionHexahedron(mesh), dim=3)])
    bounds = fem.dof.uniaxial(field, clamped=True)
    solid = fem.SolidBody(fem.NeoHooke(mu=1, bulk=2), field)
    move = fem.math.linsteps([0, 0.3], num=3)
    step = fem.Step(items=[solid], ramp={bounds["move"]: move}, boundaries=bounds)
    fem.Job([step]).evaluate(filename="result.xdmf", verbose=0)

    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="Results", exact=True).click()
    page.get_by_test_id("import-results").set_input_files(
        files=[tmp_path / "result.xdmf", tmp_path / "result.h5"]
    )
    page.get_by_text("Results of result.xdmf").wait_for(timeout=60_000)
    page.get_by_text("Substep 3 of 4").wait_for()
    controls = page.locator(".results-controls")
    contour = controls.locator("select").filter(
        has=page.locator("option[value=strain_max]")
    )
    assert contour.locator("option[value=stress_mises]").count() == 0
    contour.select_option("strain_max")
    page.locator(".viewport-status").wait_for(state="detached", timeout=60_000)
    # the further data of the file (#659), e.g. the deformation gradient of FElupe
    group = contour.locator("optgroup[label='Data of the file']")
    assert group.locator("option").count() == 6 + 9
    contour.select_option("data:Deformation Gradient:11")
    page.locator(".app-scalar-bar", has_text="Deformation Gradient 11").wait_for(
        timeout=60_000
    )
    page.locator(".viewport-status").wait_for(state="detached", timeout=60_000)
    assert page.errors == []


def test_a_cartesian_constraint_ramped_and_recorded(url, page):
    """A Cartesian constraint (#421) at the end of a bar, ramped along its first
    direction and recorded by the job: the ribbon has it, the browser and the script
    show it, and the job panel shows the displacement in direction 1."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("tab", name="Loads & BCs").click()
    # in the menu Constraints of the ribbon (#454)
    page.get_by_role("button", name="Constraints").click()
    page.get_by_role("menuitem", name=re.compile("^Cartesian constraint")).wait_for()
    page.keyboard.press("Escape")

    def command(text):
        name = text.split('"name": "')[1].split('"')[0]
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(f"Created {name}.").first.wait_for(timeout=60_000)

    for text in [
        'mesh.generate {"name": "bar", "tool": "Cube", '
        '"parameters": {"a": [0, 0, 0], "b": [3, 1, 1], "n": [4, 2, 2]}}',
        'cellset.from_file {"name": "cells", "mesh": "bar"}',
        'material.add {"name": "rubber", "model": "NeoHooke", '
        '"parameters": {"mu": 1, "bulk": 5}}',
        'section.add {"name": "solid", "cellset": "cells", "material": "rubber", '
        '"formulation": "u"}',
        'pointset.add {"name": "start", "select": {"axis": "x", "value": 0}}',
        'pointset.add {"name": "end", "select": {"axis": "x", "value": 3}}',
        'boundary.add {"name": "fixed", "pointset": "start", '
        '"constrained": ["x", "y", "z"]}',
        'cartesian.add {"name": "slide", "points": "end", "e1": [1, 0, 0], '
        '"e2": [0, 1, 0], "constrained": ["1"], "multiplier": 100000}',
        'step.add {"name": "tension", "ramp": {"num": 3, '
        '"items": [{"target": "slide", "end": 0.3}]}}',
        'job.add {"name": "job", "steps": ["tension"], "curve": "slide"}',
    ]:
        command(text)

    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("slide", exact=True).click()
    tree.get_by_text("end · 1 of e1 (1, 0, 0) e2 (0, 1, 0)").wait_for()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("tab", name="Script", exact=True).click()
    page.get_by_text("slide = fem.CartesianConstraint(").wait_for(timeout=60_000)

    page.get_by_role("button", name="Solve", exact=True).click()
    results = page.get_by_role("button", name="Show results")
    results.wait_for(timeout=120_000)
    summary = page.get_by_text("substeps in").first.inner_text()
    assert "4 substeps" in summary and "Last substep: u1 = 0.3" in summary
    assert page.errors == []


def test_a_cylindrical_constraint_turned_and_recorded(url, page):
    """A cylindrical constraint (#422) at the end of a tube in a rigid sleeve, turned
    around its axis and recorded by the job: the ribbon has it, the browser and the
    script show it, and the job panel shows the arc length and the force around the
    axis."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("tab", name="Loads & BCs").click()
    # in the menu Constraints of the ribbon (#454)
    page.get_by_role("button", name="Constraints").click()
    page.get_by_role("menuitem", name=re.compile("^Cylindrical constraint")).wait_for()
    page.keyboard.press("Escape")

    def command(text):
        name = text.split('"name": "')[1].split('"')[0]
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(f"Created {name}.").first.wait_for(timeout=60_000)

    for text in [
        'mesh.generate {"name": "profile", "tool": "Rectangle", '
        '"parameters": {"a": [0, 1], "b": [3, 2], "n": [4, 2]}}',
        'mesh.generate {"name": "tube", "tool": "revolve", "inputs": ["profile"], '
        '"parameters": {"n": 13, "phi": 360, "axis": "x"}}',
        'cellset.from_file {"name": "cells", "mesh": "tube"}',
        'material.add {"name": "rubber", "model": "NeoHooke", '
        '"parameters": {"mu": 1, "bulk": 5}}',
        'section.add {"name": "solid", "cellset": "cells", "material": "rubber", '
        '"formulation": "u"}',
        'pointset.add {"name": "start", "select": {"axis": "x", "value": 0}}',
        'pointset.add {"name": "end", "select": {"axis": "x", "value": 3}}',
        'pointset.add {"name": "outside", "select": {"radius": 2, "axis": "x"}}',
        'boundary.add {"name": "fixed", "pointset": "start", '
        '"constrained": ["x", "y", "z"]}',
        'cylindrical.add {"name": "sleeve", "points": "outside", "axis": [1, 0, 0], '
        '"constrained": ["r"]}',
        'cylindrical.add {"name": "twist", "points": "end", "axis": [1, 0, 0], '
        '"constrained": ["theta"]}',
        'step.add {"name": "turn", "ramp": {"num": 3, '
        '"items": [{"target": "twist", "end": 0.3}]}}',
        'job.add {"name": "job", "steps": ["turn"], "curve": "twist"}',
    ]:
        command(text)

    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("twist", exact=True).click()
    tree.get_by_text("end · θ about (1, 0, 0)").wait_for()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("tab", name="Script", exact=True).click()
    page.get_by_text("twist = fem.CylindricalConstraint(").wait_for(timeout=60_000)
    page.get_by_text("job = CylindricalCurve(").wait_for()

    page.get_by_role("button", name="Solve", exact=True).click()
    results = page.get_by_role("button", name="Show results")
    results.wait_for(timeout=120_000)
    summary = page.get_by_text("substeps in").first.inner_text()
    assert "4 substeps" in summary and "Last substep: uθ = 0.3" in summary
    assert "Fθ = " in summary
    assert page.errors == []


def test_a_material_of_a_script_solved(url, page, tmp_path):
    """A user-defined material of a Python file (ADR 0025): the template of a
    constitutive model, created with the ribbon, downloaded and chosen in its
    properties, run once with the parameters of the model (#423), and solved: the
    curve of the golden case."""
    page.context.add_init_script(RECORD_SAVES)
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)

    def command(text):
        name = text.split('"name": "')[1].split('"')[0]
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(f"Created {name}.").first.wait_for(timeout=60_000)

    for text in [
        'parameter.add {"name": "mu", "value": 1.0}',
        'parameter.add {"name": "bulk", "value": 50.0}',
        'mesh.generate {"name": "bar", "tool": "Cube", '
        '"parameters": {"a": [0, 0, 0], "b": [3, 1, 1], "n": [13, 5, 5]}}',
        'cellset.from_file {"name": "cells", "mesh": "bar"}',
    ]:
        command(text)

    page.get_by_role("tab", name="Materials").click()
    page.get_by_role("button", name="User-defined").click()
    page.get_by_role("menuitem", name="Constitutive model (Python)").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Name", exact=True).fill("rubber")
    dialog.get_by_label("Script", exact=True).fill("material_constitutive.py")
    assert dialog.get_by_label("Volumetric part").is_checked()
    dialog.get_by_role("button", name="Create").click()
    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("material_constitutive.py").wait_for()
    properties = page.get_by_role("region", name="Properties")
    properties.get_by_text("not loaded").wait_for()
    template = (
        Path(__file__).parents[2]
        / "python"
        / "felupe_studio"
        / "templates"
        / "material_constitutive.py"
    )
    # the template of the package, under the name of the file of the material
    # the button beside Choose file…, and the link in the hint of Script (#453)
    downloads = properties.get_by_role("button", name="Download template")
    assert downloads.count() == 2
    name, data = saved(page, downloads.first.click)
    assert (name, data) == ("material_constitutive.py", template.read_bytes())

    # a file with an error: an issue of the material before a job, with its traceback
    broken = tmp_path / "broken.py"
    broken.write_text("import felupe as fem\n\numat = fem.NeoHooke(mu=nu)\n")
    page.get_by_test_id("mesh-file").set_input_files(str(broken))
    properties.get_by_text("NameError: name 'nu' is not defined").first.wait_for(
        timeout=60_000
    )
    properties.get_by_text("Script traceback").click()
    assert "line 3, in <module>" in properties.locator(".traceback pre").inner_text()

    page.get_by_test_id("mesh-file").set_input_files(str(template))
    properties.get_by_text("umat: NeoHooke · no state variables").wait_for(
        timeout=60_000
    )
    assert properties.get_by_text("Script traceback").count() == 0

    for text in [
        'section.add {"name": "body", "cellset": "cells", "material": "rubber", '
        '"formulation": "u"}',
        'pointset.add {"name": "left", "select": {"axis": "x", "value": 0}}',
        'pointset.add {"name": "right", "select": {"axis": "x", "value": 3}}',
        'boundary.add {"name": "fixed", "pointset": "left", '
        '"constrained": ["x", "y", "z"]}',
        'boundary.add {"name": "move", "pointset": "right", "constrained": ["x"]}',
        'step.add {"name": "step_1", "ramp": {"num": 5, '
        '"items": [{"target": "move", "end": 0.5}]}}',
        'job.add {"name": "job_1", "steps": ["step_1"], "curve": "move"}',
    ]:
        command(text)
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("tab", name="Script", exact=True).click()
    page.get_by_text(
        'rubber = run_material_script("material_constitutive.py", {"mu": mu, "bulk": '
        "bulk})"
    ).wait_for(timeout=60_000)

    page.get_by_role("button", name="Solve", exact=True).click()
    results = page.get_by_role("button", name="Show results")
    results.wait_for(timeout=120_000)
    summary = page.get_by_text("substeps in").first.inner_text()
    # the force of the golden case bar_material_script
    assert "6 substeps" in summary
    assert "Last substep: ux = 0.5, Fx = 0.4725" in summary
    assert page.errors == []


def test_a_script_edited_in_the_app_and_solved(url, page):
    """The script of a sample changed in the script editor (#756): a mesh with an
    error, and one with a layer less that is saved with the project and solved."""
    page.context.add_init_script(RECORD_SAVES)
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name=re.compile("^Open Sandwich spring with")).click()
    page.get_by_role("dialog").get_by_role("button", name="Open", exact=True).click()
    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("soft_mesh", exact=True).click()
    properties = page.get_by_role("region", name="Properties")
    cells = properties.get_by_text(re.compile("hexahedron cells"))
    before = cells.inner_text(timeout=60_000)

    properties.get_by_role("button", name="Edit", exact=True).click()
    view = page.get_by_role("main", name="Script")
    editor = view.get_by_role("textbox", name="sandwich_spring.py")
    script = editor.input_value()
    status = view.get_by_role("status")
    save = view.get_by_role("button", name="Save", exact=True)
    assert save.is_disabled()

    # the text lies over its highlighted lines
    sizes = editor.evaluate(
        "(area) => [area.scrollWidth - area.clientWidth,"
        " area.scrollHeight - area.clientHeight]"
    )
    assert sizes == [0, 0]

    # an error after the end of the script: of its meshes, and in the editor
    editor.press("Control+End")
    editor.press_sequentially("if True:\nraise ValueError('no mesh')")
    assert editor.input_value().endswith("if True:\n    raise ValueError('no mesh')")
    assert "not saved" in status.inner_text()
    assert cells.inner_text() == before
    editor.press("Control+s")
    errors = view.get_by_role("alert")
    errors.get_by_text("ValueError: no mesh").first.wait_for(timeout=60_000)
    properties.get_by_text("ValueError: no mesh").first.wait_for()

    # the undo of the browser, also of the indentation
    while editor.input_value() != script:
        editor.press("Control+z")
    editor.press("Control+s")
    errors.wait_for(state="detached", timeout=60_000)
    assert cells.inner_text(timeout=60_000) == before

    # one layer less, saved with the project
    layers = 'globals().get("layers", 3)'
    editor.fill(script.replace(layers, f"{layers} - 1"))
    editor.press("Control+s")
    page.wait_for_function(
        "([cells, before]) => cells.innerText !== before",
        arg=[cells.element_handle(), before],
        timeout=60_000,
    )
    save_project = page.get_by_role("button", name="Save project", exact=True)
    _, data = saved(page, save_project.click)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        assert f"{layers} - 1" in archive.read("sandwich_spring.py").decode()

    page.get_by_role("button", name="Solve", exact=True).click()
    page.get_by_role("button", name="Show results").wait_for(timeout=180_000)


def test_the_page_of_a_failed_test(page, tmp_path, monkeypatch):
    # a screenshot and the text of the page of a failed test, for CI (#690): the
    # properties, the open dialogs, the errors and the console messages
    page.set_content(
        '<section role="region" aria-label="Properties">not loaded</section>'
        '<div role="dialog">Create</div><div role="dialog" hidden>Gone</div>'
        "<script>console.warn('a warning')</script>"
    )
    name = "tests/e2e/test_serve_app.py::test[a b]"
    png, txt = save_failure(page, tmp_path, name)
    assert png.name == "tests_e2e_test_serve_app.py_test_a_b.png"
    assert png.read_bytes().startswith(b"\x89PNG")
    text = txt.read_text(encoding="utf-8")
    assert "## Properties\n\nnot loaded\n" in text
    assert "## Dialogs\n\nCreate\n" in text and "Gone" not in text
    assert "warning: a warning" in text and "## Page errors\n\n(none)" in text
    # only of a failed call, into the folder of E2E_FAILURES
    folder = tmp_path / "failures"
    monkeypatch.setenv(FAILURES, str(folder))

    def request(outcome):
        report = SimpleNamespace(failed=outcome == "failed")
        return SimpleNamespace(node=SimpleNamespace(nodeid=name, rep_call=report))

    keep_failure(request("passed"), page)
    assert not folder.exists()
    keep_failure(request("failed"), page)
    assert sorted(p.suffix for p in folder.iterdir()) == [".png", ".txt"]
    monkeypatch.delenv(FAILURES)


def test_a_strain_energy_function_of_a_script_solved(url, page):
    """A strain energy function of a Python file (#424): the template, created with
    the ribbon, downloaded and chosen in its properties, whose argument mu is a field
    of the material once the file ran, an expression of a parameter; solved: the
    curve of the golden case."""
    page.context.add_init_script(RECORD_SAVES)
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)

    def command(text):
        name = text.split('"name": "')[1].split('"')[0]
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(f"Created {name}.").first.wait_for(timeout=60_000)

    for text in [
        'parameter.add {"name": "mu", "value": 1.0}',
        'parameter.add {"name": "bulk", "value": 50.0}',
        'mesh.generate {"name": "bar", "tool": "Cube", '
        '"parameters": {"a": [0, 0, 0], "b": [3, 1, 1], "n": [13, 5, 5]}}',
        'cellset.from_file {"name": "cells", "mesh": "bar"}',
    ]:
        command(text)

    page.get_by_role("tab", name="Materials").click()
    page.get_by_role("button", name="User-defined").click()
    page.get_by_role("menuitem", name="Strain energy function (Python)").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Name", exact=True).fill("rubber")
    dialog.get_by_label("Script", exact=True).fill("material_hyperelastic.py")
    dialog.get_by_label("K", exact=True).fill("bulk")
    dialog.get_by_role("button", name="Create").click()
    properties = page.get_by_role("region", name="Properties")
    properties.get_by_text("not loaded").wait_for()
    template = (
        Path(__file__).parents[2]
        / "python"
        / "felupe_studio"
        / "templates"
        / "material_hyperelastic.py"
    )
    # the button beside Choose file…, and the link in the hint of Script (#453)
    downloads = properties.get_by_role("button", name="Download template")
    assert downloads.count() == 2
    name, data = saved(page, downloads.first.click)
    assert (name, data) == ("material_hyperelastic.py", template.read_bytes())

    # the file runs: its argument mu is a field, which needs a value
    page.get_by_test_id("mesh-file").set_input_files(str(template))
    properties.get_by_text(
        "material_hyperelastic.py: The function strain_energy needs a value of its "
        "argument 'mu'."
    ).wait_for(timeout=60_000)
    field = properties.get_by_label("mu", exact=True)
    field.fill("mu")
    properties.get_by_role("button", name="Apply").click()
    properties.get_by_text(
        "umat: Hyperelastic(strain_energy) & Volumetric · no state variables"
    ).wait_for(timeout=60_000)

    for text in [
        'section.add {"name": "body", "cellset": "cells", "material": "rubber", '
        '"formulation": "u"}',
        'pointset.add {"name": "left", "select": {"axis": "x", "value": 0}}',
        'pointset.add {"name": "right", "select": {"axis": "x", "value": 3}}',
        'boundary.add {"name": "fixed", "pointset": "left", '
        '"constrained": ["x", "y", "z"]}',
        'boundary.add {"name": "move", "pointset": "right", "constrained": ["x"]}',
        'step.add {"name": "step_1", "ramp": {"num": 5, '
        '"items": [{"target": "move", "end": 0.5}]}}',
        'job.add {"name": "job_1", "steps": ["step_1"], "curve": "move"}',
    ]:
        command(text)
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("button", name="Solve", exact=True).click()
    page.get_by_role("button", name="Show results").wait_for(timeout=120_000)
    summary = page.get_by_text("substeps in").first.inner_text()
    # the force of the golden case bar_material_function, that of NeoHooke
    assert "Last substep: ux = 0.5, Fx = 0.4725" in summary
    assert page.errors == []


def test_a_strain_based_function_of_a_script_solved(url, page, tmp_path):
    """A strain-based function of a Python file (#425): its template saved from the
    dialog of the ribbon as material.py (#453), created in the Total-Lagrange
    framework and the file chosen in its properties, whose arguments E and nu are
    fields of the material once the file ran, expressions of parameters; solved: the
    curve of the golden case."""
    page.context.add_init_script(RECORD_SAVES)
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)

    def command(text):
        name = text.split('"name": "')[1].split('"')[0]
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(f"Created {name}.").first.wait_for(timeout=60_000)

    for text in [
        'parameter.add {"name": "E", "value": 210000.0}',
        'parameter.add {"name": "nu", "value": 0.3}',
        'mesh.generate {"name": "bar", "tool": "Cube", '
        '"parameters": {"a": [0, 0, 0], "b": [3, 1, 1], "n": [13, 5, 5]}}',
        'cellset.from_file {"name": "cells", "mesh": "bar"}',
    ]:
        command(text)

    page.get_by_role("tab", name="Materials").click()
    page.get_by_role("button", name="User-defined").click()
    page.get_by_role("menuitem", name="Strain-based function (Python)").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Name", exact=True).fill("steel")
    assert dialog.get_by_label("Function", exact=True).get_attribute("placeholder") == (
        "material"
    )
    # the template of the kind from the link in the hint of Script (#453), saved as
    # material.py, which Script takes
    template = (
        Path(__file__).parents[2]
        / "python"
        / "felupe_studio"
        / "templates"
        / "material_strain.py"
    )
    script = dialog.get_by_label("Script", exact=True)
    assert script.get_attribute("placeholder") == "e.g. material.py"
    download = dialog.get_by_role("button", name="Download template")
    name, data = saved(page, download.click)
    assert (name, data) == ("material.py", template.read_bytes())
    assert script.input_value() == "material.py"
    dialog.get_by_label("Framework").select_option(
        label="Total Lagrange (large rotations)"
    )
    dialog.get_by_role("button", name="Create").click()
    properties = page.get_by_role("region", name="Properties")
    properties.get_by_text("not loaded").wait_for()

    # the saved file runs: its arguments E and nu are fields, which need values
    (tmp_path / name).write_bytes(data)
    page.get_by_test_id("mesh-file").set_input_files(str(tmp_path / name))
    properties.get_by_text(
        "material.py: The function material needs a value of its arguments "
        "'E' and 'nu'."
    ).wait_for(timeout=60_000)
    properties.get_by_label("E", exact=True).fill("E")
    properties.get_by_label("nu", exact=True).fill("nu")
    # the shapes of the state variables as a tuple of Python: none of the template
    properties.get_by_label("State variables", exact=True).fill("(1, (3, 3)")
    properties.get_by_text("Enter a tuple of whole numbers").wait_for()
    properties.get_by_label("State variables", exact=True).fill("")
    properties.get_by_role("button", name="Apply").click()
    properties.get_by_text(
        "umat: MaterialStrain(material) · no state variables"
    ).wait_for(timeout=60_000)

    for text in [
        'section.add {"name": "body", "cellset": "cells", "material": "steel", '
        '"formulation": "u"}',
        'pointset.add {"name": "left", "select": {"axis": "x", "value": 0}}',
        'pointset.add {"name": "right", "select": {"axis": "x", "value": 3}}',
        'boundary.add {"name": "fixed", "pointset": "left", '
        '"constrained": ["x", "y", "z"]}',
        'boundary.add {"name": "move", "pointset": "right", "constrained": ["x"]}',
        'step.add {"name": "step_1", "ramp": {"num": 5, '
        '"items": [{"target": "move", "end": 0.03}]}}',
        'job.add {"name": "job_1", "steps": ["step_1"], "curve": "move"}',
    ]:
        command(text)
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("button", name="Solve", exact=True).click()
    page.get_by_role("button", name="Show results").wait_for(timeout=120_000)
    summary = page.get_by_text("substeps in").first.inner_text()
    # the force of the golden case bar_material_strain, that of LinearElastic
    assert "Last substep: ux = 0.03, Fx = 2161" in summary
    assert page.errors == []


def test_a_job_from_the_end_of_another_one_solved(url, page):
    """A job that starts from the end of another one (#572): the browser shows its
    start, its properties choose it with *Start from*, the script restores the state
    of the first job for a third one from it, and the jobs solve."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)

    def command(text):
        name = text.split('"name": "')[1].split('"')[0]
        line = command_line(page)
        line.fill(text)
        line.press("Enter")
        page.get_by_text(f"Created {name}.").first.wait_for(timeout=60_000)

    for text in [
        'mesh.generate {"name": "bar", "tool": "Cube", '
        '"parameters": {"a": [0, 0, 0], "b": [3, 1, 1], "n": [4, 2, 2]}}',
        'cellset.from_file {"name": "cells", "mesh": "bar"}',
        'material.add {"name": "rubber", "model": "NeoHooke", "parameters": {"mu": 1}}',
        'section.add {"name": "solid", "cellset": "cells", "material": "rubber", '
        '"formulation": "u-p-J", "bulk": 5000}',
        'pointset.add {"name": "start", "select": {"axis": "x", "value": 0}}',
        'pointset.add {"name": "end", "select": {"axis": "x", "value": 3}}',
        'boundary.add {"name": "fixed", "pointset": "start", '
        '"constrained": ["x", "y", "z"]}',
        'boundary.add {"name": "pull", "pointset": "end", "constrained": ["x"]}',
        'step.add {"name": "tension", "ramp": {"num": 2, '
        '"items": [{"target": "pull", "end": 0.3}]}}',
        'step.add {"name": "further", "ramp": {"num": 2, '
        '"items": [{"target": "pull", "start": 0.3, "end": 0.6}]}}',
        'job.add {"name": "first", "steps": ["tension"], "curve": "pull"}',
        'job.add {"name": "second", "start": "first", "steps": ["further"], '
        '"curve": "pull"}',
        'job.add {"name": "third", "steps": ["further"], "curve": "pull"}',
    ]:
        command(text)

    tree = page.get_by_role("navigation", name="Model browser")
    tree.get_by_text("further · curve pull · from end of first").wait_for()
    # third from the undeformed model, then from the end of first by its properties
    tree.get_by_text("third", exact=True).click()
    properties = page.get_by_role("region", name="Properties")
    start = properties.get_by_label("Start from")
    assert start.input_value() == ""
    assert start.locator("option").all_inner_texts() == [
        "undeformed model",
        "first",
        "second",
    ]
    start.select_option("first")
    properties.get_by_role("button", name="Apply").click()
    expect = "further · curve pull · from end of first"
    tree.get_by_text(expect).nth(1).wait_for()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)

    page.get_by_role("tab", name="Script", exact=True).click()
    page.get_by_text("# third from the end of first").wait_for(timeout=60_000)
    page.get_by_text(
        'restored(states["first"], exclude=["first", "second"])'
    ).wait_for()

    page.get_by_role("button", name="Solve", exact=True).click()
    page.get_by_role("button", name="Show results").wait_for(timeout=120_000)
    assert page.errors == []


def test_the_force_stretch_curves_of_a_material(url, page):
    """The properties of a hyperelastic material show its force-stretch curves,
    evaluated by Python, and follow its parameters (#644)."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    title = page.get_by_role("heading", name="Bar of two materials", exact=True)
    page.get_by_role("dialog").locator("li").filter(has=title).get_by_role(
        "button", name="Open"
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    browser = page.get_by_role("navigation", name="Model browser")
    browser.get_by_text("hyperelastic", exact=True).click()
    curves = page.get_by_role("region", name="Force-stretch curves")
    chart = curves.get_by_role("img")
    chart.wait_for(timeout=60_000)
    assert "Incompressible" in curves.inner_text()
    assert chart.locator("path.curve").count() == 3
    legend = curves.get_by_role("list", name="Load cases").inner_text()
    assert legend.split("\n") == ["Uniaxial", "Planar shear", "Biaxial"]
    label = chart.get_attribute("aria-label")
    assert label.startswith("Force per undeformed area N/A over the stretch")
    if os.environ.get("SCREENSHOT_DIR"):
        curves.screenshot(path=Path(os.environ["SCREENSHOT_DIR"]) / "curves.png")
    # with a bulk modulus, a material is compressible
    uniaxial = chart.locator("path.load-case-ux").get_attribute("d")
    line = command_line(page)
    line.fill(
        'material.add {"name": "rubber", "model": "MooneyRivlin", '
        '"parameters": {"C10": 0.4, "C01": 0.1, "bulk": 5}}'
    )
    line.press("Enter")
    browser.get_by_text("rubber", exact=True).click()
    curves.get_by_text("Compressible", exact=True).wait_for(timeout=60_000)
    assert chart.locator("path.load-case-ux").get_attribute("d") != uniaxial
    # a time-dependent material at its stretch rate, loaded and unloaded (#683)
    line.fill(
        'material.add {"name": "damper", "model": "FiniteStrainViscoelastic", '
        '"parameters": {"mu": 1, "eta": 10}}'
    )
    line.press("Enter")
    browser.get_by_text("damper", exact=True).click()
    rate = curves.get_by_label("Stretch rate", exact=True)
    rate.wait_for(timeout=60_000)
    chart.locator("path.curve").first.wait_for(timeout=60_000)
    slow = chart.locator("path.load-case-ux").get_attribute("d")
    if os.environ.get("SCREENSHOT_DIR"):
        path = Path(os.environ["SCREENSHOT_DIR"]) / "curves_viscoelastic.png"
        curves.screenshot(path=path)
    rate.fill("1")
    rate.press("Enter")
    changed = (
        "d => { const e = document.querySelector("
        "'.material-curves path.load-case-ux'); return e && e.getAttribute('d') !== d }"
    )
    page.wait_for_function(changed, arg=slow, timeout=60_000)
    # cycles of increasing amplitudes
    fast = chart.locator("path.load-case-ux").get_attribute("d")
    curves.get_by_label("Amplitude").select_option("increasing")
    page.wait_for_function(changed, arg=fast, timeout=60_000)
    if os.environ.get("SCREENSHOT_DIR"):
        path = Path(os.environ["SCREENSHOT_DIR"]) / "curves_increasing.png"
        curves.screenshot(path=path)
    # a section has none
    browser.get_by_text("soft_half", exact=True).click()
    page.get_by_role("region", name="Properties").get_by_text(
        "section.add", exact=True
    ).wait_for()
    assert curves.count() == 0
    assert page.errors == []


def test_a_measurement_of_a_csv_file(url, page, tmp_path):
    """A measurement reads the CSV file of a test of a load case with its detected
    format and shows its points, also in the chart of a material (ADR 0029)."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    title = page.get_by_role("heading", name="Bar of two materials", exact=True)
    page.get_by_role("dialog").locator("li").filter(has=title).get_by_role(
        "button", name="Open"
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    # an export of a test machine: a header, semicolons and decimal commas
    rows = [f"{0.1 * i:.1f};{1.5 * i:.1f};{0.04 * i:.3f}" for i in range(11)]
    text = "Zeit;Weg;Kraft\ns;mm;kN\n" + "\n".join(rows).replace(".", ",")
    csv = tmp_path / "tension.csv"
    csv.write_bytes(text.encode("latin-1"))
    line = command_line(page)
    line.fill(
        'measurement.import {"name": "tension_test", "file": "tension.csv", '
        '"load_case": "ux", "x_column": 2, "x_quantity": "displacement", '
        '"gauge_length": 10, "y_column": 3, "y_quantity": "force", "area": 20, '
        '"factor": 1000}'
    )
    line.press("Enter")
    browser = page.get_by_role("navigation", name="Model browser")
    browser.get_by_text("tension_test", exact=True).click()
    page.get_by_test_id("mesh-file").set_input_files(str(csv))
    card = page.get_by_role("region", name="Measurement")
    chart = card.get_by_role("img")
    chart.wait_for(timeout=60_000)
    assert "Semicolon · decimal comma · 2 header rows" in card.inner_text()
    columns = card.get_by_role("list", name="Columns")
    assert columns.locator("li.used").all_inner_texts() == [
        "2 Weg (mm)",
        "3 Kraft (kN)",
    ]
    assert chart.locator("circle").count() == 11
    # the stretch 1 + 15/10 and the stress 0.4 kN · 1000 / 20 mm² at the end
    ticks = [
        float(t)
        for t in chart.locator("g.ticks text:not(.axis-label)").all_text_contents()
    ]
    assert max(ticks[: ticks.index(0)]) >= 2.5 and 20 in ticks
    if os.environ.get("SCREENSHOT_DIR"):
        card.screenshot(path=Path(os.environ["SCREENSHOT_DIR"]) / "measurement.png")
    # the points of the measurement in the chart of a material
    browser.get_by_text("hyperelastic", exact=True).click()
    curves = page.get_by_role("region", name="Force-stretch curves")
    material = curves.get_by_role("img")
    material.wait_for(timeout=60_000)
    assert material.locator("g.measured.load-case-ux circle").count() == 11
    legend = curves.get_by_role("list", name="Load cases").inner_text()
    assert "tension_test" in legend.split("\n")
    if os.environ.get("SCREENSHOT_DIR"):
        curves.screenshot(path=Path(os.environ["SCREENSHOT_DIR"]) / "measured.png")
    assert page.errors == []


def test_a_step_ramped_by_a_table(url, page, tmp_path):
    """A step takes the values of its ramp from the columns of a CSV file: its
    properties choose the file and chart its columns, a wrong column blocks Solve,
    and its job reads the file when it runs (#684, ADR 0031)."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    title = page.get_by_role("heading", name="Bar of two materials", exact=True)
    page.get_by_role("dialog").locator("li").filter(has=title).get_by_role(
        "button", name="Open"
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    # a load history: the time and the pull of the bar in a cycle
    csv = tmp_path / "history.csv"
    csv.write_text("Zeit;Weg\ns;mm\n0;0\n1;2\n2;4\n3;2\n4;0\n")
    line = command_line(page)
    line.fill(
        'step.add {"name": "history", "ramp": {"table": {"file": "history.csv", '
        '"time_column": 1}, "items": [{"target": "pull", "column": 2, '
        '"factor": 0.5}]}}'
    )
    line.press("Enter")
    line.fill('job.add {"name": "history_job", "steps": ["history"], "curve": "pull"}')
    line.press("Enter")
    browser = page.get_by_role("navigation", name="Model browser")
    browser.get_by_text("history", exact=True).click()
    properties = page.get_by_role("region", name="Properties")
    # the rows of the items of a table: a column and its factor
    properties.locator(".rows-head").first.wait_for()
    headers = properties.locator(".rows-head").all_inner_texts()
    assert "Column" in headers and "Factor" in headers and "End" not in headers
    page.get_by_test_id("mesh-file").set_input_files(str(csv))
    card = page.get_by_role("region", name="Table")
    chart = card.get_by_role("img")
    chart.wait_for(timeout=60_000)
    assert "Semicolon · decimal point · 2 header rows" in card.inner_text()
    columns = card.get_by_role("list", name="Columns")
    assert columns.locator("li.used").all_inner_texts() == ["1 Zeit (s)", "2 Weg (mm)"]
    assert chart.locator("path.curve").count() == 1
    assert "pull · column 2 (Weg (mm)) × 0.5" in card.inner_text()
    if os.environ.get("SCREENSHOT_DIR"):
        card.screenshot(path=Path(os.environ["SCREENSHOT_DIR"]) / "table.png")
    # a column that is not in the file blocks Solve
    line.fill(
        'step.add {"name": "wrong", "ramp": {"table": {"file": "history.csv"}, '
        '"items": [{"target": "pull", "column": 3}]}}'
    )
    line.press("Enter")
    page.get_by_text("The table has 2 columns, not the column 3.").first.wait_for(
        timeout=60_000
    )
    line.fill("delete wrong")
    line.press("Enter")
    # the job reads the file when it runs: a substep per row
    browser.get_by_text("history_job", exact=True).click()
    page.get_by_role("button", name="Solve this job", exact=True).click()
    panel = page.get_by_role("region", name="Job")
    page.get_by_role("button", name="Show results").wait_for(timeout=180_000)
    assert "history_job:" in panel.inner_text(), panel.inner_text()
    assert page.errors == []


def test_a_material_fitted_on_a_measurement(url, page, tmp_path):
    """The parameters of a material are fitted on the measurements of the project,
    shown as dashed curves, and applied as one undo step (#646)."""
    page.goto(url)
    page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
    page.get_by_role("button", name="File", exact=True).click()
    page.get_by_role("menuitem", name="Samples…").click()
    title = page.get_by_role("heading", name="Bar of two materials", exact=True)
    page.get_by_role("dialog").locator("li").filter(has=title).get_by_role(
        "button", name="Open"
    ).click()
    page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
    # the uniaxial tension of an incompressible Neo-Hooke material with mu = 0.5
    stretches = [1 + 0.1 * i for i in range(21)]
    rows = [f"{s:.3f},{0.5 * (s - 1 / s**2):.6f}" for s in stretches]
    csv = tmp_path / "tension.csv"
    csv.write_text("stretch,stress\n" + "\n".join(rows))
    for name, command in (
        (
            "rubber",
            'material.add {"name": "rubber", "model": "NeoHooke", '
            '"parameters": {"mu": 1.0}}',
        ),
        (
            "tension_test",
            'measurement.import {"name": "tension_test", "file": "tension.csv", '
            '"load_case": "ux", "x_column": 1, "x_quantity": "stretch", '
            '"y_column": 2, "y_quantity": "stress"}',
        ),
    ):
        # one after the other: the next one once the app created the last one
        line = command_line(page)
        line.fill(command)
        line.press("Enter")
        page.get_by_text(f"Created {name}.").first.wait_for(timeout=60_000)
    browser = page.get_by_role("navigation", name="Model browser")
    browser.get_by_text("tension_test", exact=True).click()
    page.get_by_test_id("mesh-file").set_input_files(str(csv))
    page.get_by_role("region", name="Measurement").get_by_role("img").wait_for(
        timeout=60_000
    )
    browser.get_by_text("rubber", exact=True).click()
    curves = page.get_by_role("region", name="Force-stretch curves")
    fit = curves.get_by_role("group", name="Fit to measurements")
    fit.wait_for(timeout=60_000)
    assert fit.get_by_role("checkbox", name="μ").is_checked()
    assert fit.get_by_role("checkbox", name="tension_test Uniaxial").is_checked()
    fit.get_by_role("button", name="Fit parameters").click()
    result = fit.locator("table")
    result.wait_for(timeout=60_000)
    assert result.locator("tbody td").nth(1).inner_text().startswith("0.5")
    chart = curves.get_by_role("img")
    chart.locator("path.curve.preview").first.wait_for(timeout=60_000)
    # the curves cover the stretches of the measurement, 1 to 3
    ticks = [
        float(t)
        for t in chart.locator("g.ticks text:not(.axis-label)").all_text_contents()
    ]
    assert max(ticks[: ticks.index(0)]) >= 3
    if os.environ.get("SCREENSHOT_DIR"):
        curves.screenshot(path=Path(os.environ["SCREENSHOT_DIR"]) / "fitted.png")
    fit.get_by_role("button", name="Apply").click()
    assert result.count() == 0
    form = page.get_by_role("region", name="Properties").locator("form")
    assert form.get_by_label("μ", exact=True).input_value() == "0.5"
    # undo restores the parameter
    page.keyboard.press("Control+z")
    assert form.get_by_label("μ", exact=True).input_value() == "1"
    assert page.errors == []
