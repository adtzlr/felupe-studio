"""The pages of the failed end-to-end tests (#690): a test that fails in CI only
leaves a screenshot and the text of its page, which CI uploads as an artifact."""

import os
import re
from pathlib import Path

FAILURES = "E2E_FAILURES"
"""The environment variable of a folder for the pages of the failed tests (#690): a
screenshot and a text of each, which CI uploads as an artifact."""


def watch(page):
    """Record the errors and the console messages of a page (``page.errors``,
    ``page.console``)."""
    page.errors = []
    page.console = []
    page.on("pageerror", lambda error: page.errors.append(str(error)))
    page.on("console", lambda m: page.console.append(f"{m.type}: {m.text}"))
    return page


def _text(locator):
    """The text of the visible elements of a locator, one per element."""
    texts = []
    for element in locator.all():
        if element.is_visible():
            texts.append(element.inner_text(timeout=2_000))
    return "\n\n".join(texts) or "(none)"


def save_failure(page, folder, name):
    """Save the page of a failed test into a folder (#690): a screenshot
    ``<name>.png`` and ``<name>.txt`` with its URL, its errors, its last console
    messages, the text of the properties and of the open dialogs and of the whole
    page. Returns the paths of the files."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    stem = re.sub(r"[^\w.-]+", "_", name).strip("_")
    png, txt = folder / f"{stem}.png", folder / f"{stem}.txt"
    page.screenshot(path=png, full_page=True)
    sections = {
        "URL": page.url,
        "Page errors": "\n".join(getattr(page, "errors", [])) or "(none)",
        "Console (last 100)": "\n".join(getattr(page, "console", [])[-100:])
        or "(none)",
        "Properties": _text(page.get_by_role("region", name="Properties")),
        "Dialogs": _text(page.get_by_role("dialog")),
        "Page": page.locator("body").inner_text(timeout=2_000),
    }
    txt.write_text(
        "".join(f"## {key}\n\n{value}\n\n" for key, value in sections.items()),
        encoding="utf-8",
    )
    return png, txt


def keep_failure(request, page):
    """Save the page of a test whose call failed, into the folder of
    :data:`FAILURES` if it is set. A page that cannot be saved does not hide the
    failure of the test."""
    folder = os.environ.get(FAILURES)
    report = getattr(request.node, "rep_call", None)
    if not folder or report is None or not report.failed:
        return
    try:
        save_failure(page, folder, request.node.nodeid)
    except Exception as error:  # e.g. a closed page
        print(f"The page of {request.node.nodeid} was not saved: {error}")
