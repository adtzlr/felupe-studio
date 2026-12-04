"""The value under a finger in the results (#476): a long press reads it like the
hover of a mouse, it follows the finger without turning the view, stays after the
finger is lifted, and goes with the next tap into the view. Needs the built app,
like ``test_serve_app.py``."""

import os

import pytest

pytestmark = pytest.mark.e2e

sync_api = pytest.importorskip("playwright.sync_api")
pytest.importorskip("uvicorn")

TOKEN = "e2e-token"


@pytest.fixture(scope="module")
def url(serve):
    return f"http://127.0.0.1:{serve(token=TOKEN)}/?token={TOKEN}"


def test_a_long_press_reads_the_value_under_a_finger(url):
    chrome = os.environ.get("CHROME")
    with sync_api.sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
            **({"executable_path": chrome} if chrome else {}),
        )
        context = browser.new_context(
            viewport={"width": 390, "height": 780}, has_touch=True, is_mobile=True
        )
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
        card = page.locator(".sample-card").filter(
            has_text="Elastic-plastic plate with a hole"
        )
        card.get_by_role("button", name="Open").first.click()
        page.get_by_role("dialog").get_by_role(
            "button", name="Open", exact=True
        ).click()
        page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
        page.get_by_role("button", name="Solve", exact=True).click()
        page.get_by_role("button", name="Show results").click(timeout=120_000)
        page.locator(
            ".app-scalar-bar .fv-bar-title:visible", has_text="Displacement"
        ).wait_for(timeout=60_000)

        # the tip names the gesture
        tip = page.get_by_role("note", name="Tip")
        assert "Long-press" in tip.inner_text()

        canvas = page.locator("main[aria-label=Results] canvas").first
        box = canvas.bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        touch = context.new_cdp_session(page)

        def send(kind, at=None):
            points = [{"x": at[0], "y": at[1]}] if at else []
            touch.send(
                "Input.dispatchTouchEvent", {"type": kind, "touchPoints": points}
            )

        tooltip = page.get_by_role("tooltip")
        # a finger that moves at once turns the view: no value
        send("touchStart", (x, y))
        send("touchMove", (x + 30, y))
        page.wait_for_timeout(700)
        send("touchEnd")
        assert tooltip.count() == 0

        # a finger that is held shows the value, and it follows the finger
        send("touchStart", (x, y))
        page.wait_for_timeout(700)
        tooltip.wait_for(timeout=5_000)
        first = tooltip.inner_text()
        assert "Displacement" in first
        before = tooltip.bounding_box()
        send("touchMove", (x + 40, y + 30))
        page.wait_for_timeout(300)
        assert tooltip.bounding_box() != before
        # the value stays after the finger is lifted, and the tip is gone
        send("touchEnd")
        page.wait_for_timeout(300)
        assert tooltip.count() == 1
        assert tip.count() == 0

        # the next tap into the view takes it away
        send("touchStart", (x - 60, y))
        send("touchEnd")
        page.wait_for_timeout(300)
        assert tooltip.count() == 0
        assert errors == []
