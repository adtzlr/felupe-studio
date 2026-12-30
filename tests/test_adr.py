"""The form of the architecture decision records (docs/adr/README.md)."""

import re
from datetime import date
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
ADR = ROOT / "docs" / "adr"
RECORDS = sorted(ADR.glob("[0-9]*.md"))
SECTIONS = ["Context", "Decision", "Consequences", "Alternatives"]
STATUSES = ["Proposed", "Accepted", "Superseded"]
INVERSE = {
    "Amends": "Amended by",
    "Amended by": "Amends",
    "Supersedes": "Superseded by",
    "Superseded by": "Supersedes",
}
MAX_WORDS = 1000


def prose(path):
    """The text of a record without its code."""
    return re.sub(r"```.*?```", "", path.read_text(encoding="utf-8"), flags=re.S)


def fields(path):
    """The list below the title of a record, e.g. ``{"Status": "Accepted"}``."""
    head = path.read_text(encoding="utf-8").split("\n## ")[0]
    return dict(re.findall(r"^- ([A-Z][a-z ]+): (.+)$", head, flags=re.M))


def anchors(path):
    """The anchors that GitHub makes of the headings of a file."""
    headings = re.findall(r"^#+ (.+)$", prose(path), flags=re.M)
    return {re.sub(r"[^\w\- ]", "", h.lower()).replace(" ", "-") for h in headings}


def test_the_numbers_are_consecutive():
    numbers = [int(path.name[:4]) for path in RECORDS]
    assert numbers == list(range(1, len(RECORDS) + 1))


@pytest.mark.parametrize("path", RECORDS, ids=lambda path: path.stem)
def test_a_record_has_the_form_of_the_template(path):
    assert path.read_text(encoding="utf-8").startswith(f"# {path.name[:4]} ")

    head = fields(path)
    assert set(head) <= {"Status", "Date", *INVERSE}
    assert head["Status"] in STATUSES
    assert (head["Status"] == "Superseded") == ("Superseded by" in head)

    sections = re.findall(r"^## (.+)$", prose(path), flags=re.M)
    assert sections in (SECTIONS, [*SECTIONS, "Amendments"])

    amendments = prose(path).partition("\n## Amendments\n")[2]
    dates = re.findall(r"^- (\S+): ", amendments, flags=re.M)
    assert len(dates) == len(re.findall(r"^- ", amendments, flags=re.M))
    dates = [date.fromisoformat(day) for day in [head["Date"], *dates]]
    assert dates == sorted(dates)

    assert len(prose(path).split()) <= MAX_WORDS


@pytest.mark.parametrize("path", RECORDS, ids=lambda path: path.stem)
def test_related_records_link_each_other(path):
    for relation, text in fields(path).items():
        if relation in INVERSE:
            for name in re.findall(r"\]\((\d{4}[\w-]+\.md)\)", text):
                assert path.name in fields(ADR / name)[INVERSE[relation]]


@pytest.mark.parametrize(
    "path", [*RECORDS, ADR / "README.md"], ids=lambda path: path.stem
)
def test_the_links_work(path):
    for link in re.findall(r"\]\(([^)]+)\)", prose(path)):
        if not link.startswith("http"):
            name, _, anchor = link.partition("#")
            target = path.parent / name if name else path
            assert target.exists(), link
            assert not anchor or anchor in anchors(target), link


def test_the_index_lists_every_record():
    rows = re.findall(
        r"^\| \[(\d{4})\]\((.+?)\) \| (.+?) \| (.+?) \| (.+?) \|$",
        (ADR / "README.md").read_text(encoding="utf-8"),
        flags=re.M,
    )
    expected = []
    for path in RECORDS:
        number, title = re.match(r"# (\d{4}) (.+)", prose(path)).groups()
        head = fields(path)
        status = head["Status"]
        for relation in ("Amended by", "Superseded by"):
            for other in re.findall(r"\[ADR (\d{4})\]", head.get(relation, "")):
                status += f", {relation.lower()} {other}"
        expected.append((number, path.name, title, head["Date"], status))
    assert rows == expected
