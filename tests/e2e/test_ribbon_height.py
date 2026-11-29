"""The ribbon keeps its height in every tab (#474): its buttons have room for two
lines of a label, so the workspace below does not move when the tab changes, on the
desktop and on a phone. Needs the built app, like ``test_serve_app.py``."""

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


CLAMPED = """[...document.querySelectorAll('.ribbon-button > span')]
    .filter((label) => label.scrollHeight > label.clientHeight + 1)
    .map((label) => label.textContent)"""


def heights(page):
    """The height of the ribbon and the top of the view below it, per tab; a label
    that needs a third line is clamped, which would hide a part of it."""
    result = {}
    for tab in TABS:
        page.get_by_role("tab", name=tab).click()
        assert page.evaluate(CLAMPED) == [], tab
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
