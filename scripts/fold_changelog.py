#!/usr/bin/env python3
"""Fold the changelog fragments in ``changelog.d/`` into ``CHANGELOG-DMC-EV.md``.

Each pull request adds its fork changelog entry as its own file in
``changelog.d/`` instead of editing ``CHANGELOG-DMC-EV.md``, so parallel pull
requests no longer conflict on the top of that file. Now and then a maintainer
runs this script, which moves every fragment into the changelog (newest first,
above the existing entries) and deletes the fragment files.

Order: by the date at the start of the file name (``YYYY-MM-DD-<slug>.md``),
newest first. Fragments with the same date go in the order their files were
added to git, the latest first. ``README.md`` in the folder is never folded.

Usage:
    python scripts/fold_changelog.py            # fold and delete the fragments
    python scripts/fold_changelog.py --dry-run  # print the result, change nothing
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
CHANGELOG = REPO_ROOT / "CHANGELOG-DMC-EV.md"
FRAGMENT_DIR = REPO_ROOT / "changelog.d"
_DATE_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})-")


def _added_at(path: Path) -> int:
    """Commit time (seconds) of the commit that added ``path``; 0 when unknown."""
    try:
        out = subprocess.run(
            ["git", "log", "--diff-filter=A", "--format=%ct", "-1", "--", str(path)],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
            check=False,
        ).stdout.strip()
    except OSError:
        return 0
    return int(out) if out.isdigit() else 0


def fragment_files(fragment_dir: Path) -> list[Path]:
    """The fragments to fold, newest first."""
    files = [p for p in fragment_dir.glob("*.md") if p.is_file() and p.name.lower() != "readme.md"]

    def key(p: Path) -> tuple[str, int, str]:
        match = _DATE_RE.match(p.name)
        return (match.group(1) if match else "0000-00-00", _added_at(p), p.name)

    return sorted(files, key=key, reverse=True)


def fold(changelog_text: str, fragments: list[str]) -> str:
    """Insert the fragments above the first ``## `` entry of the changelog."""
    blocks = [f.strip("\n") for f in fragments if f.strip()]
    if not blocks:
        return changelog_text
    lines = changelog_text.split("\n")
    insert_at = next((i for i, line in enumerate(lines) if line.startswith("## ")), len(lines))
    head = "\n".join(lines[:insert_at]).rstrip("\n")
    tail = "\n".join(lines[insert_at:]).lstrip("\n")
    parts = [head, *blocks]
    if tail:
        parts.append(tail)
    return "\n\n".join(parts).rstrip("\n") + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--dry-run", action="store_true", help="print, change nothing")
    args = parser.parse_args(argv)

    files = fragment_files(FRAGMENT_DIR)
    if not files:
        print("No changelog fragments to fold.")
        return 0
    # Bytes in and out: keep LF line endings on every platform.
    fragments = [p.read_bytes().decode("utf-8").replace("\r\n", "\n") for p in files]
    current = CHANGELOG.read_bytes().decode("utf-8").replace("\r\n", "\n")
    result = fold(current, fragments)
    if args.dry_run:
        # UTF-8 bytes: the changelog holds emoji, which a Windows console
        # code page cannot encode.
        sys.stdout.buffer.write(result.encode("utf-8"))
        sys.stdout.flush()
        return 0
    CHANGELOG.write_bytes(result.encode("utf-8"))
    for p in files:
        p.unlink()
    print(f"Folded {len(files)} fragment(s) into {CHANGELOG.name}:")
    for p in files:
        print(f"  {p.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
