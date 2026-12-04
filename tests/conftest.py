import pytest


def pytest_addoption(parser):
    parser.addoption(
        "--update-golden",
        action="store_true",
        help="Rewrite the expected scripts and results of the golden tests.",
    )


def pytest_configure(config):
    config.addinivalue_line("markers", "golden: golden tests (tests/golden)")
    config.addinivalue_line(
        "markers", "e2e: the app in a browser with felupe-studio serve (tests/e2e)"
    )


@pytest.fixture(autouse=True)
def _forget_kept_states():
    """Every test starts without the end states that the runner kept in the tests
    before it (#576)."""
    from felupe_studio import kept

    kept.forget()
    yield
    kept.forget()
