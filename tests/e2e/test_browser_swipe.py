"""The model browser of a phone by a swipe of a finger (#769): to the right from the
left edge of the view opens it, to the left closes it, and beside the edge a finger
still turns the model. Needs the built app, like ``test_serve_app.py``."""

import os
from pathlib import Path

import pytest

pytestmark = pytest.mark.e2e

sync_api = pytest.importorskip("playwright.sync_api")
pytest.importorskip("uvicorn")

TOKEN = "e2e-token"

# the left edge of the browser, in px
LEFT = "document.getElementById('browser').getBoundingClientRect().left"


@pytest.fixture(scope="module")
def url(serve):
    return f"http://127.0.0.1:{serve(token=TOKEN)}/?token={TOKEN}"


def test_a_swipe_opens_and_closes_the_browser(url):
    chrome = os.environ.get("CHROME")
    with sync_api.sync_playwright() as playwright:
        chromium = playwright.chromium.launch(
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
            **({"executable_path": chrome} if chrome else {}),
        )
        context = chromium.new_context(
            viewport={"width": 360, "height": 780}, has_touch=True, is_mobile=True
        )
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
        card = page.locator(".sample-card").filter(has_text="Engine mount")
        card.get_by_role("button", name="Open").click()
        view = page.get_by_role("main", name="Viewport")
        view.get_by_role("toolbar", name="View").wait_for(timeout=60_000)
        page.wait_for_timeout(500)
        browser = page.locator("#browser")
        touch = context.new_cdp_session(page)

        def send(kind, *points):
            points = [{"x": x, "y": y} for x, y in points]
            touch.send(
                "Input.dispatchTouchEvent", {"type": kind, "touchPoints": points}
            )

        def swipe(start, end, steps=5):
            """Move a finger from a point to another one, still down there."""
            send("touchStart", start)
            for i in range(1, steps + 1):
                way = [a + (b - a) * i / steps for a, b in zip(start, end, strict=True)]
                send("touchMove", way)

        # the browser follows the finger, and the model rests under it
        still = view.screenshot()
        swipe((36, 400), (186, 400))
        page.wait_for_function(f"{LEFT} < 0 && {LEFT} > -200")
        if os.environ.get("SCREENSHOT_DIR"):
            page.screenshot(path=Path(os.environ["SCREENSHOT_DIR"]) / "swipe.png")
        send("touchEnd")
        page.wait_for_function(f"{LEFT} === 0")

        # it scrolls with a finger and stays open
        tree = browser.get_by_role("tree")
        before = tree.bounding_box()["y"]
        swipe((200, 600), (190, 300))
        send("touchEnd")
        page.wait_for_timeout(300)
        assert tree.bounding_box()["y"] < before - 100
        assert page.evaluate(LEFT) == 0

        # closed without a tap on the object under the finger
        swipe((250, 400), (60, 400))
        send("touchEnd")
        browser.wait_for(state="hidden")
        assert page.get_by_role("region", name="Properties").count() == 0
        assert view.screenshot() == still

        # beside the edge a finger turns the model
        swipe((120, 400), (270, 400))
        send("touchEnd")
        page.wait_for_timeout(300)
        assert not browser.is_visible()
        assert view.screenshot() != still
        assert errors == []
        chromium.close()
