"""The cards of the results with long names and long vectors (#511): the row of the
axes of the curve stays in the card with *Axes*, in one line on the desktop with the
long name cut (#628), and the table of the control points scrolls in the card, with
the force reached to its last component. Needs the built app, like
``test_serve_app.py``."""

import os

import pytest

pytestmark = pytest.mark.e2e

sync_api = pytest.importorskip("playwright.sync_api")
pytest.importorskip("uvicorn")

TOKEN = "e2e-token"
LONG = "my_super_long_name_pull"


def set_pressed(button, pressed):
    """Press a toggle button of the results (#529), or release it."""
    if (button.get_attribute("aria-pressed") == "true") != pressed:
        button.click()


@pytest.fixture(scope="module")
def url(serve):
    return f"http://127.0.0.1:{serve(token=TOKEN)}/?token={TOKEN}"


@pytest.mark.parametrize("size", [(1280, 800), (360, 640)])
def test_long_names_and_vectors_stay_in_the_cards(url, size):
    chrome = os.environ.get("CHROME")
    with sync_api.sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
            **({"executable_path": chrome} if chrome else {}),
        )
        phone = size[0] < 600
        context = browser.new_context(
            viewport={"width": size[0], "height": size[1]},
            has_touch=phone,
            is_mobile=phone,
        )
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        page.wait_for_selector("text=/ready, local Python/", timeout=60_000)
        card = page.locator(".sample-card").filter(
            has_text="Bushing made with mesh tools"
        )
        card.get_by_role("button", name="Open").first.click()
        dialog = page.get_by_role("dialog")
        dialog.get_by_role("button", name="Open", exact=True).click()
        page.get_by_text("0 issues", exact=True).wait_for(timeout=120_000)
        page.get_by_role("button", name="Solve", exact=True).click()
        page.get_by_role("button", name="Show results").click(timeout=300_000)
        page.locator(
            ".app-scalar-bar .fv-bar-title:visible", has_text="Displacement"
        ).wait_for(timeout=60_000)

        if phone:
            page.get_by_role("button", name="More controls").click()
        set_pressed(page.get_by_role("button", name="Curve", exact=True), True)
        if phone:
            page.keyboard.press("Escape")
        toggle = page.get_by_role("button", name="Points", exact=True).first
        if toggle.get_attribute("aria-pressed") != "true":
            toggle.click()
        curve = page.locator(".curve-card")
        points = page.locator(".points-card")
        curve.wait_for()
        points.wait_for()

        # a boundary with a name of 24 characters: the select shows its name
        page.evaluate(
            """name => {
                const select = document.querySelector(
                    ".curve-card select[aria-label='Curve of']");
                select.options[select.selectedIndex].text = name;
            }""",
            LONG,
        )
        card_box = curve.bounding_box()
        axes = curve.locator(".curve-axes")
        for control in axes.locator("select, button").all():
            box = control.bounding_box()
            assert box["x"] >= card_box["x"] - 1
            assert box["x"] + box["width"] <= card_box["x"] + card_box["width"] + 1
        assert axes.get_by_role("button", name="Curve settings").is_visible()
        assert curve.evaluate("e => e.scrollWidth <= e.clientWidth + 1")
        if not phone:
            # one line on the desktop: the long name is cut, y does not wrap (#628),
            # also in a wider font where Inter is not installed
            for font in [None, "DejaVu Sans"]:
                if font:
                    page.evaluate(
                        "f => document.documentElement.style"
                        ".setProperty('--font-sans', f)",
                        font,
                    )
                    page.wait_for_timeout(100)
                tops = [
                    box["y"]
                    for box in map(
                        lambda s: s.bounding_box(), axes.locator("select").all()
                    )
                ]
                assert max(tops) - min(tops) <= 1, (font, tops)

        # the force of a point with a long vector: the table scrolls in the card,
        # and its last cell is reached
        table = points.locator(".points-scroll")
        page.evaluate(
            """() => {
                const cell = document.querySelector(".points-card td:last-child");
                const values = Array(8).fill("-1.2345e+5").join(", ");
                cell.textContent = "F = (" + values + ") N";
            }"""
        )
        assert table.evaluate("e => e.scrollWidth > e.clientWidth")
        assert points.evaluate("e => e.scrollWidth <= e.clientWidth + 1")
        table.evaluate("e => { e.scrollLeft = e.scrollWidth; }")
        last = points.locator("td:last-child").first.bounding_box()
        edge = table.bounding_box()
        assert last["x"] + last["width"] <= edge["x"] + edge["width"] + 1
        assert errors == []
