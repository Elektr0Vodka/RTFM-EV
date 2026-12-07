"""Tests for scripts/fold_changelog.py (changelog fragments in changelog.d/)."""

import importlib.util
from pathlib import Path

_SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "fold_changelog.py"
_spec = importlib.util.spec_from_file_location("fold_changelog", _SCRIPT)
assert _spec is not None and _spec.loader is not None
fold_changelog = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(fold_changelog)

HEADER = "# Changelog\n\nIntro text.\n"
OLD = "## Update 2026-12-01 (old)\n\n- old entry\n"


def test_fold_inserts_fragments_above_the_first_entry_in_order():
    result = fold_changelog.fold(
        HEADER + "\n" + OLD,
        ["## Update 2026-12-07 (b)\n\n- b\n", "## Update 2026-12-06 (a)\n\n- a\n"],
    )
    assert result == (
        "# Changelog\n\nIntro text.\n\n"
        "## Update 2026-12-07 (b)\n\n- b\n\n"
        "## Update 2026-12-06 (a)\n\n- a\n\n"
        "## Update 2026-12-01 (old)\n\n- old entry\n"
    )


def test_fold_without_fragments_changes_nothing():
    text = HEADER + "\n" + OLD
    assert fold_changelog.fold(text, []) == text
    assert fold_changelog.fold(text, ["\n\n"]) == text


def test_fold_into_a_changelog_without_entries_appends():
    result = fold_changelog.fold(HEADER, ["## Update 2026-12-07 (x)\n\n- x\n"])
    assert result == "# Changelog\n\nIntro text.\n\n## Update 2026-12-07 (x)\n\n- x\n"


def test_fragment_files_sorts_by_date_newest_first_and_skips_readme(tmp_path, monkeypatch):
    for name in (
        "README.md",
        "2026-12-05-older.md",
        "2026-12-07-newer.md",
        "notes.txt",
    ):
        (tmp_path / name).write_text("x", encoding="utf-8")
    monkeypatch.setattr(fold_changelog, "_added_at", lambda _p: 0)
    names = [p.name for p in fold_changelog.fragment_files(tmp_path)]
    assert names == ["2026-12-07-newer.md", "2026-12-05-older.md"]


def test_same_date_fragments_follow_git_add_order(tmp_path, monkeypatch):
    for name in ("2026-12-07-a.md", "2026-12-07-b.md"):
        (tmp_path / name).write_text("x", encoding="utf-8")
    added = {"2026-12-07-a.md": 200, "2026-12-07-b.md": 100}
    monkeypatch.setattr(fold_changelog, "_added_at", lambda p: added[p.name])
    names = [p.name for p in fold_changelog.fragment_files(tmp_path)]
    assert names == ["2026-12-07-a.md", "2026-12-07-b.md"]


def test_main_folds_and_deletes_fragments(tmp_path, monkeypatch):
    changelog = tmp_path / "CHANGELOG-DMC-EV.md"
    changelog.write_bytes((HEADER + "\n" + OLD).encode("utf-8"))
    frag_dir = tmp_path / "changelog.d"
    frag_dir.mkdir()
    (frag_dir / "README.md").write_text("keep", encoding="utf-8")
    frag = frag_dir / "2026-12-07-new.md"
    frag.write_bytes(b"## Update 2026-12-07 (new)\r\n\r\n- new\r\n")
    monkeypatch.setattr(fold_changelog, "CHANGELOG", changelog)
    monkeypatch.setattr(fold_changelog, "FRAGMENT_DIR", frag_dir)
    monkeypatch.setattr(fold_changelog, "_added_at", lambda _p: 0)

    assert fold_changelog.main([]) == 0

    text = changelog.read_bytes().decode("utf-8")
    assert "\r" not in text
    assert text.index("## Update 2026-12-07 (new)") < text.index("## Update 2026-12-01 (old)")
    assert not frag.exists()
    assert (frag_dir / "README.md").exists()


def test_dry_run_changes_nothing(tmp_path, monkeypatch, capsys):
    changelog = tmp_path / "CHANGELOG-DMC-EV.md"
    changelog.write_bytes(OLD.encode("utf-8"))
    frag_dir = tmp_path / "changelog.d"
    frag_dir.mkdir()
    frag = frag_dir / "2026-12-07-new.md"
    frag.write_text("## Update 2026-12-07 (new)\n", encoding="utf-8")
    monkeypatch.setattr(fold_changelog, "CHANGELOG", changelog)
    monkeypatch.setattr(fold_changelog, "FRAGMENT_DIR", frag_dir)
    monkeypatch.setattr(fold_changelog, "_added_at", lambda _p: 0)

    assert fold_changelog.main(["--dry-run"]) == 0

    assert "## Update 2026-12-07 (new)" in capsys.readouterr().out
    assert changelog.read_bytes().decode("utf-8") == OLD
    assert frag.exists()
