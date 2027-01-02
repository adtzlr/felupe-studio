"""The dialog of the samples on a phone in portrait (#768): the cards are not wider
than the dialog. Needs the built app, like ``test_serve_app.py``."""

import os

import pytest

pytestmark = pytest.mark.e2e

sync_api = pytest.importorskip("playwright.sync_api")
pytest.importorskip("uvicorn")

TOKEN = "e2e-token"


@pytest.fixture(scope="module")
def url(serve):
    return f"http://127.0.0.1:{serve(token=TOKEN)}/?token={TOKEN}"


@pytest.mark.parametrize("width", [360, 412])
def test_the_samples_do_not_scroll_sideways(url, width):
    chrome = os.environ.get("CHROME")
    with sync_api.sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            **({"executable_path": chrome} if chrome else {}),
        )
        page = browser.new_page(
            viewport={"width": width, "height": 780}, has_touch=True, is_mobile=True
        )
        page.goto(url)
        page.get_by_role("button", name="File", exact=True).click()
        page.get_by_role("menuitem", name="Samples").click()
        samples = page.get_by_role("dialog").locator(".samples-scroll")
        # a long word of a description breaks
        samples.locator("p").first.evaluate("e => (e.textContent = 'x'.repeat(100))")
        assert samples.evaluate("e => e.scrollWidth - e.clientWidth") == 0
        browser.close()
