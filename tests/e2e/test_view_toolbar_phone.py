"""The toolbar of the view on a phone in portrait (#502): one row that is not cut off
at the screen. With its icons (#530) it fits for a model without constraints on a
phone of 390 px; with more toggles or on a narrower phone, a finger pans it
sideways, and its edge fades while there is more behind it, so the last button is
reached. Needs the built app, like ``test_serve_app.py``."""

import os

import pytest

pytestmark = pytest.mark.e2e

sync_api = pytest.importorskip("playwright.sync_api")
pytest.importorskip("uvicorn")

TOKEN = "e2e-token"


@pytest.fixture(scope="module")
def url(serve):
    return f"http://127.0.0.1:{serve(token=TOKEN)}/?token={TOKEN}"


@pytest.mark.parametrize("size", [(390, 780), (360, 640)])
@pytest.mark.parametrize(
    "sample",
    ["Elastic-plastic plate with a hole", "Hyperelastic block with a rigid plate"],
)
def test_the_toolbar_of_the_results_fits_or_pans_on_a_phone(url, size, sample):
    chrome = os.environ.get("CHROME")
    with sync_api.sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
            **({"executable_path": chrome} if chrome else {}),
        )
        context = browser.new_context(
            viewport={"width": size[0], "height": size[1]},
            has_touch=True,
            is_mobile=True,
        )
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
        card = page.locator(".sample-card").filter(has_text=sample)
        card.get_by_role("button", name="Open").first.click()
        dialog = page.get_by_role("dialog")
        if sample.startswith("Elastic"):
            dialog.get_by_role("button", name="Open", exact=True).click()
        page.get_by_text("0 issues", exact=True).wait_for(timeout=60_000)
        page.get_by_role("button", name="Solve", exact=True).click()
        page.get_by_role("button", name="Show results").click(timeout=120_000)
        page.locator(
            ".app-scalar-bar .fv-bar-title:visible", has_text="Displacement"
        ).wait_for(timeout=60_000)

        toolbar = page.locator(".view-toolbar:visible").first
        view = page.viewport_size

        def row():
            return toolbar.evaluate(
                """e => ({scroll: e.scrollLeft, width: e.clientWidth,
                    all: e.scrollWidth, start: e.dataset.moreStart,
                    end: e.dataset.moreEnd,
                    bottom: e.getBoundingClientRect().bottom})"""
            )

        before = row()
        assert before["bottom"] < view["height"]
        if sample.startswith("Elastic") and size[0] >= 390:
            # the icons of a model without constraints fit in one row (#530), with
            # Turn (#585) on a phone of 390 px; a narrower one pans them
            assert before["all"] <= before["width"]
            assert before["start"] == "false" and before["end"] == "false"
            assert errors == []
            return

        # one row, higher than the view is not: cut off at the side, with more
        # behind its end, which it shows
        assert before["all"] > before["width"]
        assert before["start"] == "false" and before["end"] == "true"
        assert before["bottom"] < view["height"]

        # a finger pans it, to its end, and then its start has more
        touch = context.new_cdp_session(page)
        box = toolbar.bounding_box()
        y = box["y"] + box["height"] / 2
        x = box["x"] + box["width"] - 30
        for _ in range(3):
            touch.send(
                "Input.dispatchTouchEvent",
                {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]},
            )
            for step in range(1, 11):
                touch.send(
                    "Input.dispatchTouchEvent",
                    {
                        "type": "touchMove",
                        "touchPoints": [{"x": x - step * 25, "y": y}],
                    },
                )
            touch.send(
                "Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}
            )
            page.wait_for_timeout(300)
        after = row()
        assert after["scroll"] > before["scroll"]
        assert after["scroll"] + after["width"] >= after["all"] - 2
        assert after["start"] == "true" and after["end"] == "false"

        # the last button is in the view
        last = toolbar.locator(":scope > *").last.bounding_box()
        assert last["x"] + last["width"] <= box["x"] + box["width"] + 1
        assert errors == []
