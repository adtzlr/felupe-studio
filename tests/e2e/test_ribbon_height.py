"""The ribbon keeps its height in every tab (#474): its buttons have room for one
line of a label (#578), so the workspace below does not move when the tab changes, on
the desktop and on a phone. Needs the built app, like ``test_serve_app.py``."""

import os

import pytest

pytestmark = pytest.mark.e2e

sync_api = pytest.importorskip("playwright.sync_api")
pytest.importorskip("uvicorn")

TOKEN = "e2e-token"

TABS = ["Mesh", "Materials", "Sections", "Loads & BCs", "Steps & Job"]
SIZES = {"desktop": (1280, 800), "narrow": (1100, 700), "phone": (390, 780)}


@pytest.fixture(scope="module")
def url(serve):
    return f"http://127.0.0.1:{serve(token=TOKEN)}/?token={TOKEN}"


def launch(playwright):
    """Chromium with WebGL without a GPU, or the Chrome of ``CHROME``."""
    chrome = os.environ.get("CHROME")
    return playwright.chromium.launch(
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        **({"executable_path": chrome} if chrome else {}),
    )


# the labels that need more than one line: clamped, which would hide a part of them,
# or higher than one line
CLAMPED = """[...document.querySelectorAll('.ribbon-button > span')]
    .filter((label) => {
      const line = parseFloat(getComputedStyle(label).lineHeight);
      return label.scrollHeight > label.clientHeight + 1 ||
        label.getBoundingClientRect().height > line + 1;
    })
    .map((label) => label.textContent)"""

# the buttons higher than their least height of one line of a label
HIGHER = """[...document.querySelectorAll('.ribbon-button')]
    .filter((button) => button.getBoundingClientRect().height >
      parseFloat(getComputedStyle(button).minHeight) + 1)
    .map((button) => button.textContent)"""


def heights(page):
    """The height of the ribbon and the top of the view below it, per tab; every
    label of a ribbon button is one line (#578)."""
    result = {}
    for tab in TABS:
        page.get_by_role("tab", name=tab).click()
        assert page.evaluate(CLAMPED) == [], tab
        # every button has the height of the icon and one line, no more
        assert page.evaluate(HIGHER) == [], tab
        ribbon = page.locator(".ribbon")
        result[tab] = (
            ribbon.bounding_box()["height"],
            page.locator(".views").bounding_box()["y"],
        )
    return result


@pytest.mark.parametrize("size", SIZES)
def test_the_ribbon_has_the_same_height_in_every_tab(url, size):
    width, height = SIZES[size]
    with sync_api.sync_playwright() as playwright:
        browser = launch(playwright)
        context = browser.new_context(viewport={"width": width, "height": height})
        context.add_init_script(
            "localStorage.setItem('felupe-studio.tip.pick', 'seen')"
        )
        page = context.new_page()
        page.errors = []
        page.on("pageerror", lambda error: page.errors.append(str(error)))
        page.goto(url)
        page.get_by_role("tab", name="Mesh").wait_for()
        measured = heights(page)
        assert len(set(measured.values())) == 1, measured
        assert not page.errors


@pytest.mark.parametrize("size", ["desktop", "narrow"])
def test_the_workspaces_are_a_segmented_control_before_the_tabs(url, size):
    """The workspaces in the row of the tabs, before them (#528): the commands of a
    tab below both start at the left edge of the ribbon."""
    width, height = SIZES[size]
    with sync_api.sync_playwright() as playwright:
        browser = launch(playwright)
        page = browser.new_page(viewport={"width": width, "height": height})
        page.goto(url)
        page.get_by_role("tab", name="Mesh").wait_for()
        group = page.get_by_role("group", name="Workspace").bounding_box()
        tabs = page.get_by_role("tablist", name="Ribbon").bounding_box()
        panel = page.locator("#ribbon-panel").bounding_box()
        # one row: the control left of the tabs, and centred on them
        assert group["x"] + group["width"] <= tabs["x"]
        middle = group["y"] + group["height"] / 2
        assert tabs["y"] <= middle <= tabs["y"] + tabs["height"]
        # the commands below, from the left edge of the control
        assert panel["y"] >= group["y"] + group["height"] - 1
        assert abs(panel["x"] - group["x"]) <= 8
        # both workspaces in one row, the active one pressed
        model = page.get_by_role("button", name="Model", exact=True)
        results = page.get_by_role("button", name="Results", exact=True)
        assert model.get_attribute("aria-pressed") == "true"
        assert model.bounding_box()["y"] == results.bounding_box()["y"]
        results.click()
        assert results.get_attribute("aria-pressed") == "true"
        assert page.get_by_role("tab", name="Results").is_visible()
        browser.close()
