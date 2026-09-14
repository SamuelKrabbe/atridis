"""Guards the README's index of this suite against drift.

The README documents the tests file by file, so a module added, renamed or
removed here has to be added, renamed or removed there too. Nothing else
notices when the two disagree.
"""
import re
from pathlib import Path

TESTS_DIR: Path = Path(__file__).resolve().parent
README: Path = TESTS_DIR.parent.parent / "README.md"

# The README always writes a module as the path "tests/<name>.py". Requiring the
# extension keeps "api/data/tests/", the fixture directory, out of the matches.
NAMED_IN_README = re.compile(r"tests/(\w+\.py)")


def readme_text() -> str:
    return README.read_text(encoding="utf-8")


def module_names() -> set[str]:
    return {path.name for path in TESTS_DIR.glob("*.py")}


def test_the_readme_names_every_module_in_this_directory() -> None:
    named: set[str] = set(NAMED_IN_README.findall(readme_text()))
    missing: list[str] = sorted(module_names() - named)
    assert not missing, (
        f"README.md documents the test suite file by file but never names "
        f"{', '.join(missing)}. Add them to the Tests section."
    )


def test_the_readme_names_no_module_that_is_gone() -> None:
    named: set[str] = set(NAMED_IN_README.findall(readme_text()))
    stale: list[str] = sorted(named - module_names())
    assert not stale, (
        f"README.md still names {', '.join(stale)}, which no longer exists. "
        "Update the Tests section."
    )
