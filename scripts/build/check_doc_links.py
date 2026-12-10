#!/usr/bin/env python3
"""Check relative links, images and heading anchors in the repository's Markdown docs.

Checks README*.md, CONTRIBUTING.md, every Markdown file under docs/ (except the
untracked working folders docs/audit/ and docs/plans/) and the in-app User Guide
(frontend/src/content/manual/*.md). For each relative link or image it checks
that the target exists, and for a `#anchor` on a Markdown target (or on the same
file) that a heading with that GitHub anchor exists. External links
(http, mailto, ...) are not fetched.

Anchors follow GitHub: lowercase, punctuation dropped, spaces to hyphens, and
-1, -2 for repeats. The User Guide's `<!-- id: x -->` markers are not anchors on
GitHub (only on the Pages site and in the app), so they do not count.

Standard library only. Exit code 1 when a problem is found:
  python3 scripts/build/check_doc_links.py
"""

from __future__ import annotations

import argparse
import posixpath
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

SKIP_DIRS = ("docs/audit/", "docs/plans/")
FENCE = re.compile(r"^\s*(`{3,}|~{3,})")
ATX = re.compile(r"^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$")
INLINE_CODE = re.compile(r"(`+)(?:.+?)\1")
LINK = re.compile(r"!?\[(?:[^\[\]]|\[[^\]]*\])*\]\(\s*(<[^>]*>|[^()\s]+(?:\([^()\s]*\)[^()\s]*)*)")
REF_DEF = re.compile(r"^ {0,3}\[[^\]]+\]:[ \t]*(<[^>]*>|\S+)")
HTML_ATTR = re.compile(r"\s(?:src|href)=([\"'])(.*?)\1")
SCHEME = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*:")


def plain_text(md: str) -> str:
    """Rendered text of a heading, close enough to GitHub for anchors."""
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", md)
    text = re.sub(r"<[^>]+>", "", text)
    text = text.replace("`", "").replace("**", "")
    text = re.sub(r"(?<!\w)\*(\S[^*]*)\*(?!\w)", r"\1", text)
    return text.strip()


def github_slug(text: str) -> str:
    return re.sub(r"[^\w\- ]", "", text.lower()).replace(" ", "-")


def doc_files(root: Path) -> list[Path]:
    files = sorted(root.glob("README*.md")) + [root / "CONTRIBUTING.md"]
    for path in sorted((root / "docs").rglob("*.md")):
        rel = path.relative_to(root).as_posix()
        if not rel.startswith(SKIP_DIRS):
            files.append(path)
    files += sorted((root / "frontend" / "src" / "content" / "manual").glob("*.md"))
    return [f for f in files if f.is_file()]


def scan(text: str) -> tuple[set[str], list[tuple[int, str]]]:
    """Return (anchors, [(line number, link target)]) of one Markdown file."""
    anchors: set[str] = set()
    counts: dict[str, int] = {}
    links: list[tuple[int, str]] = []
    fence: str | None = None
    for number, line in enumerate(text.splitlines(), start=1):
        fm = FENCE.match(line)
        if fence is not None:
            if fm and fm.group(1)[0] == fence[0] and len(fm.group(1)) >= len(fence):
                fence = None
            continue
        if fm:
            fence = fm.group(1)
            continue
        heading = ATX.match(line)
        if heading:
            base = github_slug(plain_text(heading.group(2)))
            n = counts.get(base, 0)
            counts[base] = n + 1
            anchors.add(base if n == 0 else f"{base}-{n}")
        ref = REF_DEF.match(line)
        if ref:
            links.append((number, ref.group(1)))
            continue
        bare = INLINE_CODE.sub("", line)
        links += [(number, m.group(1)) for m in LINK.finditer(bare)]
        links += [(number, m.group(2)) for m in HTML_ATTR.finditer(bare)]
    return anchors, links


def check(root: Path) -> list[str]:
    files = doc_files(root)
    parsed = {f: scan(f.read_text(encoding="utf-8")) for f in files}
    anchor_cache: dict[Path, set[str]] = {f: a for f, (a, _) in parsed.items()}
    problems: list[str] = []

    def anchors_of(path: Path) -> set[str]:
        if path not in anchor_cache:
            anchor_cache[path] = scan(path.read_text(encoding="utf-8"))[0]
        return anchor_cache[path]

    for source, (_anchors, links) in parsed.items():
        src_rel = source.relative_to(root).as_posix()
        for number, raw in links:
            target = raw[1:-1] if raw.startswith("<") and raw.endswith(">") else raw
            if not target or target.startswith("//") or SCHEME.match(target):
                continue
            path_part, _, fragment = target.partition("#")
            path_part = path_part.split("?", 1)[0]
            where = f"{src_rel}:{number}"
            if path_part:
                rel = posixpath.normpath(posixpath.join(posixpath.dirname(src_rel), path_part))
                if rel == ".." or rel.startswith("../"):
                    problems.append(f"{where}: {raw} points outside the repository")
                    continue
                dest = root / rel
                if not dest.exists():
                    problems.append(f"{where}: {raw} does not exist")
                    continue
            else:
                dest = source
            is_markdown = dest.is_file() and dest.suffix.lower() == ".md"
            if fragment and is_markdown and fragment not in anchors_of(dest):
                problems.append(f"{where}: {raw} has no heading #{fragment}")
    return problems


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--root", default=str(REPO_ROOT), help="repository root")
    args = parser.parse_args()
    root = Path(args.root).resolve()
    problems = check(root)
    for problem in problems:
        print(problem)
    print(f"Checked {len(doc_files(root))} files: {len(problems)} problem(s).")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
