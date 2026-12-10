"""Replace hand-typed font sizes in frontend/src with the font-size tokens.

Usage (from the repo root):
    python scripts/font_size_tokens.py            # rewrite, then prettier on the changed files
    python scripts/font_size_tokens.py --dry-run  # list what would change, write nothing
    python scripts/font_size_tokens.py --check    # list hand-typed sizes left; exit 1 if any
                                                  # is not an exception
    python scripts/font_size_tokens.py --stats    # counts per distinct value

The mapping, the folds and the exceptions live in frontend/font-size-tokens.json,
which eslint.config.js reads too. The token values are in frontend/src/index.css.

What it rewrites (outside the skipped folders and the listed exceptions):
- Tailwind classes `text-[<len>]` with a mapped value, keeping any variant
  prefix and `!`: `sm:text-[11px]` -> `sm:text-tiny`.
- Inline style values `fontSize: '<len>'`, `fontSize: <n>` and `font-size: <len>`
  in strings, with a mapped value: -> `var(--text-<token>)`.
Unmapped values are left alone; --check lists them.

Idempotent: a second run changes nothing. Files are read and written as bytes,
so line endings stay as they are. No dependencies beyond the standard library;
the prettier pass uses the frontend's own prettier (skip it with --no-format).
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
FRONTEND = REPO / "frontend"
SRC = FRONTEND / "src"
CONFIG = FRONTEND / "font-size-tokens.json"

LEN = r"\d*\.?\d+(?:px|rem|em)"
# A Tailwind arbitrary font size. The look-behind keeps `foo-text-[..]` out;
# variant prefixes (`sm:`, `hover:`) and `!` sit before it and stay untouched.
CLASS_RE = re.compile(r"(?<![\w-])text-\[(" + LEN + r")\]")
# Inline style values in object literals: `fontSize: '11px'`, `fontSize: 11`.
INLINE_STR_RE = re.compile(r"(\bfontSize\s*:\s*)(['\"])(" + LEN + r")\2")
INLINE_NUM_RE = re.compile(r"(\bfontSize\s*:\s*)(\d*\.?\d+)(?=\s*[,}\n\r])")
# CSS text in strings: `font-size: 11px` / `font-size:11px`.
CSS_RE = re.compile(r"(\bfont-size\s*:\s*)(" + LEN + r")")
# For --check only: SVG attributes and DOM style assignments with a literal.
JSX_ATTR_RE = re.compile(r"\bfontSize=(?:\{\s*(\d*\.?\d+)\s*\}|(['\"])(\d*\.?\d+(?:px|rem|em)?)\2)")
STYLE_ASSIGN_RE = re.compile(r"\.fontSize\s*=\s*(['\"])(" + LEN + r")\1")


def load_config() -> dict:
    return json.loads(CONFIG.read_bytes().decode("utf-8"))


def rel(path: Path) -> str:
    return path.relative_to(FRONTEND).as_posix()


def source_files(cfg: dict, include_tests: bool) -> list[Path]:
    skip = [d for d in cfg["skipDirs"] if include_tests is False or d != "src/test/"]
    out = []
    for path in sorted(SRC.rglob("*")):
        if path.suffix not in (".ts", ".tsx") or not path.is_file():
            continue
        r = rel(path)
        if any(r.startswith(d) for d in skip):
            continue
        out.append(path)
    return out


def rewrite(text: str, r: str, cfg: dict) -> tuple[str, Counter]:
    mapping = cfg["map"]
    allowed = cfg["classExceptions"].get(r, {})
    changes: Counter = Counter()

    def cls(m: re.Match) -> str:
        value = m.group(1)
        token = mapping.get(value)
        if token is None or value in allowed:
            return m.group(0)
        changes[f"text-[{value}] -> text-{token}"] += 1
        return f"text-{token}"

    text = CLASS_RE.sub(cls, text)
    # Tests follow the classes of the code they render; their inline values are
    # data (expected chart settings), never rewritten.
    if r in cfg["inlineExceptions"] or r.startswith("src/test/"):
        return text, changes

    def inline_str(m: re.Match) -> str:
        token = mapping.get(m.group(3))
        if token is None:
            return m.group(0)
        changes[f"fontSize '{m.group(3)}' -> var(--text-{token})"] += 1
        return f"{m.group(1)}{m.group(2)}var(--text-{token}){m.group(2)}"

    def inline_num(m: re.Match) -> str:
        token = mapping.get(f"{m.group(2)}px")
        if token is None:
            return m.group(0)
        changes[f"fontSize {m.group(2)} -> var(--text-{token})"] += 1
        return f"{m.group(1)}'var(--text-{token})'"

    def css(m: re.Match) -> str:
        token = mapping.get(m.group(2))
        if token is None:
            return m.group(0)
        changes[f"font-size: {m.group(2)} -> var(--text-{token})"] += 1
        return f"{m.group(1)}var(--text-{token})"

    text = INLINE_STR_RE.sub(inline_str, text)
    text = INLINE_NUM_RE.sub(inline_num, text)
    text = CSS_RE.sub(css, text)
    return text, changes


def find_sizes(text: str) -> list[tuple[int, str, str]]:
    """Every hand-typed size in the text: (line, kind, value)."""
    found = []
    patterns = [
        ("class", CLASS_RE, 1),
        ("inline", INLINE_STR_RE, 3),
        ("inline", INLINE_NUM_RE, 2),
        ("css", CSS_RE, 2),
        ("style", STYLE_ASSIGN_RE, 2),
    ]
    for kind, regex, group in patterns:
        for m in regex.finditer(text):
            found.append((text.count("\n", 0, m.start()) + 1, kind, m.group(group)))
    for m in JSX_ATTR_RE.finditer(text):
        value = m.group(1) or m.group(3)
        found.append((text.count("\n", 0, m.start()) + 1, "svg-attr", value))
    return sorted(found)


def is_exception(r: str, kind: str, value: str, cfg: dict) -> bool:
    if kind == "class":
        return value in cfg["classExceptions"].get(r, {})
    return r in cfg["inlineExceptions"]


def run_prettier(paths: list[Path]) -> int:
    npx = shutil.which("npx")
    if npx is None:
        print("npx not found: run `npm run format` in frontend/ yourself.", file=sys.stderr)
        return 1
    rels = [rel(p) for p in paths]
    # Batches keep the Windows command line short.
    for i in range(0, len(rels), 60):
        result = subprocess.run(
            [npx, "prettier", "--write", "--log-level", "warn", *rels[i : i + 60]], cwd=FRONTEND
        )
        if result.returncode != 0:
            return result.returncode
    return 0


def cmd_rewrite(cfg: dict, dry_run: bool, fmt: bool) -> int:
    total: Counter = Counter()
    changed: list[Path] = []
    for path in source_files(cfg, include_tests=True):
        raw = path.read_bytes()
        text = raw.decode("utf-8")
        new, changes = rewrite(text, rel(path), cfg)
        if new == text:
            continue
        changed.append(path)
        total.update(changes)
        print(f"{rel(path)}: {sum(changes.values())}")
        if not dry_run:
            path.write_bytes(new.encode("utf-8"))
    print(f"\n{sum(total.values())} replacements in {len(changed)} files")
    for key, n in sorted(total.items(), key=lambda kv: (-kv[1], kv[0])):
        print(f"  {n:5d}  {key}")
    if changed and fmt and not dry_run:
        return run_prettier(changed)
    return 0


def cmd_check(cfg: dict) -> int:
    remaining = []
    allowed: Counter = Counter()
    for path in source_files(cfg, include_tests=False):
        r = rel(path)
        for line, kind, value in find_sizes(path.read_bytes().decode("utf-8")):
            if is_exception(r, kind, value, cfg):
                allowed[(r, kind, value)] += 1
            else:
                remaining.append(f"{r}:{line}: {kind} {value}")
    print(f"Exceptions (allowed by font-size-tokens.json): {sum(allowed.values())}")
    for (r, kind, value), n in sorted(allowed.items()):
        print(f"  {n:3d}  {r}  {kind} {value}")
    print(f"\nHand-typed sizes outside the exceptions: {len(remaining)}")
    for item in remaining:
        print(f"  {item}")
    return 1 if remaining else 0


def cmd_stats(cfg: dict) -> int:
    counts: Counter = Counter()
    files: dict = {}
    for path in source_files(cfg, include_tests=False):
        for _line, kind, value in find_sizes(path.read_bytes().decode("utf-8")):
            counts[(kind, value)] += 1
            files.setdefault((kind, value), set()).add(rel(path))
    print(
        f"{sum(counts.values())} hand-typed sizes in {len({f for s in files.values() for f in s})} files"
    )
    for (kind, value), n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])):
        print(f"  {n:5d}  {kind:8s} {value}  ({len(files[(kind, value)])} files)")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--check",
        action="store_true",
        help="list hand-typed sizes left; exit 1 outside the exceptions",
    )
    mode.add_argument("--stats", action="store_true", help="counts per distinct value")
    mode.add_argument(
        "--dry-run", action="store_true", help="show what would change, write nothing"
    )
    parser.add_argument(
        "--no-format", action="store_true", help="skip the prettier pass on changed files"
    )
    args = parser.parse_args()
    cfg = load_config()
    if args.check:
        return cmd_check(cfg)
    if args.stats:
        return cmd_stats(cfg)
    return cmd_rewrite(cfg, args.dry_run, not args.no_format)


if __name__ == "__main__":
    sys.exit(main())
