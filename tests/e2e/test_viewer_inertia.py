"""The inertia of the view (#513): after a quick drag the model goes on turning and
comes to rest, and with *Inertia* off it stops with the pointer. Needs the built app,
like ``test_serve_app.py``."""

import contextlib
import hashlib
import os

import pytest

pytestmark = pytest.mark.e2e

sync_api = pytest.importorskip("playwright.sync_api")
pytest.importorskip("uvicorn")

TOKEN = "e2e-token"


@pytest.fixture(scope="module")
def url(serve):
    return f"http://127.0.0.1:{serve(token=TOKEN)}/?token={TOKEN}"


def picture(canvas):
    return hashlib.sha256(canvas.screenshot()).hexdigest()


def flick(page, canvas, touch=None):
    """A quick drag across the canvas that ends with the pointer still moving: with
    the mouse, or with a finger (touch events of the protocol of the browser)."""
    box = canvas.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    if touch is None:
        page.mouse.move(x, y)
        page.mouse.down()
    else:
        touch.send(
            "Input.dispatchTouchEvent",
            {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]},
        )
    for step in range(1, 9):
        if touch is None:
            page.mouse.move(x + 14 * step, y + 3 * step)
        else:
            touch.send(
                "Input.dispatchTouchEvent",
                {
                    "type": "touchMove",
                    "touchPoints": [{"x": x + 14 * step, "y": y + 3 * step}],
                },
            )
        page.wait_for_timeout(16)
    if touch is None:
        page.mouse.up()
    else:
        touch.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})


@contextlib.contextmanager
def model(url, phone=False):
    """The plate with a hole open in the Model workspace: the page, its canvas, and
    on a phone the session of the protocol that sends the touch events."""
    chrome = os.environ.get("CHROME")
    with sync_api.sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
            **({"executable_path": chrome} if chrome else {}),
        )
        size = (
            {"width": 390, "height": 780} if phone else {"width": 1280, "height": 800}
        )
        context = browser.new_context(viewport=size, has_touch=phone, is_mobile=phone)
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
        canvas = page.locator(".viewport:visible canvas").first
        canvas.wait_for()
        page.wait_for_timeout(1000)
        touch = context.new_cdp_session(page) if phone else None
        yield page, canvas, touch
        assert errors == []


def goes_on_and_rests(page, canvas, touch):
    flick(page, canvas, touch)
    after_release = picture(canvas)
    page.wait_for_timeout(250)
    # it goes on turning after the release
    assert picture(canvas) != after_release
    # and comes to rest, within some seconds
    page.wait_for_timeout(4000)
    rest = picture(canvas)
    page.wait_for_timeout(300)
    assert picture(canvas) == rest


def test_the_model_goes_on_turning_after_a_flick_and_comes_to_rest(url):
    with model(url) as (page, canvas, touch):
        goes_on_and_rests(page, canvas, touch)


def test_the_model_goes_on_turning_after_a_swipe_of_a_finger(url):
    with model(url, phone=True) as (page, canvas, touch):
        goes_on_and_rests(page, canvas, touch)


def test_the_model_stops_with_the_pointer_without_inertia(url):
    with model(url) as (page, canvas, touch):
        # a setting of the menu Camera of the toolbar (#530)
        camera = page.locator(".view-toolbar:visible").first.get_by_role(
            "button", name="Camera"
        )
        camera.click()
        item = page.get_by_role("menuitemcheckbox", name="Inertia")
        assert item.get_attribute("aria-checked") == "true"
        item.click()
        camera.click()
        assert item.get_attribute("aria-checked") == "false"
        page.keyboard.press("Escape")
        flick(page, canvas)
        page.wait_for_timeout(300)
        after_release = picture(canvas)
        page.wait_for_timeout(300)
        assert picture(canvas) == after_release
