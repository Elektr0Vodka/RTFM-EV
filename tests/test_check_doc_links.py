"""Tests for scripts/build/check_doc_links.py (relative links and anchors in the docs)."""

import importlib.util
from pathlib import Path

_SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "build" / "check_doc_links.py"
_spec = importlib.util.spec_from_file_location("check_doc_links", _SCRIPT)
assert _spec is not None and _spec.loader is not None
check_doc_links = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check_doc_links)


def _write(root: Path, rel: str, text: str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def test_github_slug_matches_github_anchors():
    slug = check_doc_links.github_slug
    assert slug("Remediation & Advanced Environment Variables") == (
        "remediation--advanced-environment-variables"
    )
    assert slug("TAK Stream (ATAK / WinTAK)") == "tak-stream-atak--wintak"
    assert slug("Run as a systemd service (Linux)") == "run-as-a-systemd-service-linux"


def test_reports_missing_files_and_anchors(tmp_path: Path):
    _write(
        tmp_path,
        "README.md",
        "# Top\n\n## Good one\n\n"
        "[ok](docs/a.md#sub-head) [missing](docs/nope.md) [bad anchor](docs/a.md#nope) "
        "[self](#good-one) [self bad](#nope) ![img](pic.png) `[code](ignored.md)`\n",
    )
    _write(tmp_path, "docs/a.md", "# A\n\n## Sub head\n\n[back](../README.md#good-one)\n")
    problems = check_doc_links.check(tmp_path)
    assert problems == [
        "README.md:5: docs/nope.md does not exist",
        "README.md:5: docs/a.md#nope has no heading #nope",
        "README.md:5: #nope has no heading #nope",
        "README.md:5: pic.png does not exist",
    ]


def test_ignores_external_links_code_fences_and_skipped_folders(tmp_path: Path):
    _write(
        tmp_path,
        "README.md",
        "# T\n\n[web](https://example.com/x) [mail](mailto:a@b.c)\n\n```\n[x](missing.md)\n```\n",
    )
    _write(tmp_path, "docs/audit/notes.md", "[x](missing.md)\n")
    assert check_doc_links.check(tmp_path) == []


def test_repeated_headings_get_numbered_anchors(tmp_path: Path):
    _write(
        tmp_path, "README.md", "# T\n\n## Notes\n\n## Notes\n\n[2nd](#notes-1) [3rd](#notes-2)\n"
    )
    assert check_doc_links.check(tmp_path) == ["README.md:7: #notes-2 has no heading #notes-2"]


def test_guide_id_markers_are_not_github_anchors(tmp_path: Path):
    _write(tmp_path, "frontend/src/content/manual/en.md", "<!-- id: layout -->\n\n## The layout\n")
    _write(
        tmp_path,
        "README.md",
        "# T\n\n[a](frontend/src/content/manual/en.md#the-layout) "
        "[b](frontend/src/content/manual/en.md#layout)\n",
    )
    assert check_doc_links.check(tmp_path) == [
        "README.md:3: frontend/src/content/manual/en.md#layout has no heading #layout"
    ]


def test_repository_docs_have_no_broken_links():
    root = _SCRIPT.parents[2]
    assert check_doc_links.check(root) == []
