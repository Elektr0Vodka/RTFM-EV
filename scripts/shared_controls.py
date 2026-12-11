"""Move hand-made controls in frontend/src onto the shared components/ui ones.

Usage (from the repo root):
    python scripts/shared_controls.py            # rewrite, then prettier on the changed files
    python scripts/shared_controls.py --dry-run  # list what would change, write nothing
    python scripts/shared_controls.py --only checkbox   # one rewrite: checkbox, button-xs, focus
    python scripts/shared_controls.py --check    # raw checkboxes left outside the exceptions;
                                                 # exit 1 if any
    python scripts/shared_controls.py --stats    # counts per pattern (before/after numbers)

Rewrites (outside src/test/, src/components/ui/ and the exceptions in
frontend/shared-controls.json, which eslint.config.js reads too):

- checkbox: `<input type="checkbox" .../>` becomes `<Checkbox .../>` from
  components/ui/checkbox. Every other attribute (checked, onChange, id, aria-*)
  stays as it is: the shared Checkbox is a native input underneath and passes
  onChange through. In a literal className the box classes are dropped (the
  component draws the box) and the size is kept: `h-4 w-4` stays 16px, anything
  else (`h-3.5 w-3.5`, the browser's 13px) becomes size="sm" (14px).
  `accent-destructive` becomes tone="destructive". Margins and other layout
  classes stay. A checkbox whose className is an expression is not touched and
  is listed by --check.
- button-xs: `<Button size="sm" className="h-7 ...">` becomes size="xs" when
  the result has the same height, padding and font size (h-7, px-2 or the sm
  padding px-3, the text size from the className or text-sm).
- focus: the class triple `focus-visible:outline-hidden focus-visible:ring-2
  focus-visible:ring-ring` (with no ring-offset, ring-inset or ring-1 next to
  it) is removed from string literals: the global `:focus-visible` rule in
  src/index.css draws the same ring for every element.

Idempotent: a second run changes nothing. Files are read and written as bytes,
so line endings stay as they are. Standard library only; the prettier pass uses
the frontend's own prettier (skip it with --no-format).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
FRONTEND = REPO / "frontend"
SRC = FRONTEND / "src"
CONFIG = FRONTEND / "shared-controls.json"
SKIP_DIRS = ("src/test/", "src/components/ui/")

# Classes the Checkbox component draws itself, or that only styled the native box.
BOX_CLASSES = {
    "rounded",
    "rounded-sm",
    "accent-primary",
    "accent-current",
    "cursor-pointer",
    "border",
    "border-input",
    "border-border",
    "border-primary",
    "shrink-0",
    "h-4",
    "w-4",
    "h-3.5",
    "w-3.5",
}
FOCUS_TRIPLE = (
    "focus-visible:outline-hidden",
    "focus-visible:ring-2",
    "focus-visible:ring-ring",
)
FOCUS_KEEP_MARKERS = ("ring-offset", "ring-inset", "focus-visible:ring-1")


def load_config() -> dict:
    return json.loads(CONFIG.read_bytes().decode("utf-8"))


def rel(path: Path) -> str:
    return path.relative_to(FRONTEND).as_posix()


def source_files() -> list[Path]:
    out = []
    for path in sorted(SRC.rglob("*.tsx")):
        r = rel(path)
        if any(r.startswith(d) for d in SKIP_DIRS):
            continue
        out.append(path)
    return out


def line_of(text: str, pos: int) -> int:
    return text.count("\n", 0, pos) + 1


# ---------------------------------------------------------------- JSX scanning


def tag_end(text: str, start: int) -> int:
    """Index just past the `>` that closes the JSX opening tag at `start`."""
    depth = 0
    i = start
    quote = ""
    while i < len(text):
        c = text[i]
        if quote:
            if c == "\\" and quote != '"':
                i += 2
                continue
            if c == quote:
                quote = ""
            elif quote == "`" and c == "$" and text[i + 1 : i + 2] == "{":
                # template expression: treat as nested braces until its `}`
                pass
        elif c in "'`" and depth > 0 or c == '"':
            quote = c
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
        elif c == ">" and depth == 0 and text[i - 1] != "=":
            return i + 1
        i += 1
    raise ValueError(f"unclosed tag at {start}")


def opening_tags(text: str, name: str):
    for m in re.finditer(r"<" + name + r"(?=[\s/>])", text):
        try:
            end = tag_end(text, m.start())
        except ValueError:
            continue  # `<input` in a comment or string, not a tag
        yield m.start(), end, text[m.start() : end]


def top_level_attr(tag: str, attr: str) -> re.Match | None:
    """A `attr="..."` or `attr={...}` at brace depth 0 of the tag."""
    for m in re.finditer(r"(\s)" + attr + r"=", tag):
        depth = tag[: m.start()].count("{") - tag[: m.start()].count("}")
        if depth == 0:
            return m
    return None


def attr_literal(tag: str, attr: str) -> tuple[int, int, str] | None:
    """(start, end, value) of `attr="value"` (start at the leading space)."""
    m = top_level_attr(tag, attr)
    if not m:
        return None
    rest = tag[m.end() :]
    lit = re.match(r'"([^"]*)"', rest)
    if not lit:
        return None
    start = m.start()
    while start > 0 and tag[start - 1].isspace():
        start -= 1  # take the whole run of whitespace, so no blank line is left
    return start, m.end() + lit.end(), lit.group(1)


def is_checkbox(tag: str) -> bool:
    lit = attr_literal(tag, "type")
    return bool(lit and lit[2] == "checkbox")


# ------------------------------------------------------------------- rewrites


def import_line(path: Path, module: str, names: str) -> str:
    target = SRC / "components" / "ui" / module
    rel_mod = os.path.relpath(target, path.parent).replace(os.sep, "/")
    if not rel_mod.startswith("."):
        rel_mod = "./" + rel_mod
    return f"import {{ {names} }} from '{rel_mod}';"


def ensure_import(text: str, path: Path, module: str, name: str) -> str:
    pat = re.compile(
        r"import\s*\{([^}]*)\}\s*from\s*'(?:@/components/ui|[./]+(?:components/)?ui)/"
        + module
        + r"';"
    )
    m = pat.search(text)
    if m:
        names = [n.strip() for n in m.group(1).split(",") if n.strip()]
        if name in names:
            return text
        names.append(name)
        new = m.group(0).replace(m.group(1), " " + ", ".join(names) + " ")
        return text[: m.start()] + new + text[m.end() :]
    imports = list(re.finditer(r"^import\b[^;]*;[ \t]*\r?\n", text, re.M))
    nl = "\r\n" if "\r\n" in text else "\n"
    line = import_line(path, module, name) + nl
    if not imports:
        return line + text
    at = imports[-1].end()
    return text[:at] + line + text[at:]


def rewrite_checkbox(tag: str) -> tuple[str | None, str]:
    """New tag, or None with the reason it was left alone."""
    cls_m = top_level_attr(tag, "className")
    lit = attr_literal(tag, "className")
    if cls_m and not lit:
        return None, "className is an expression"
    tokens = lit[2].split() if lit else []
    size = "default" if ("h-4" in tokens and "w-4" in tokens) else "sm"
    tone = "destructive" if "accent-destructive" in tokens else None
    keep = [t for t in tokens if t not in BOX_CLASSES and t != "accent-destructive"]
    new = tag
    if lit:
        start, end, _ = lit
        repl = f' className="{" ".join(keep)}"' if keep else ""
        new = new[:start] + repl + new[end:]
    tstart, tend, _ = attr_literal(new, "type")
    new = new[:tstart] + new[tend:]
    extra = ""
    if size == "sm":
        extra += ' size="sm"'
    if tone:
        extra += f' tone="{tone}"'
    new = "<Checkbox" + extra + new[len("<input") :]
    return new, ""


def rewrite_checkboxes(text: str, path: Path, exceptions: dict) -> tuple[str, Counter, list]:
    changes: Counter = Counter()
    skipped = []
    if rel(path) in exceptions:
        return text, changes, skipped
    out = []
    last = 0
    for start, end, tag in opening_tags(text, "input"):
        if not is_checkbox(tag):
            continue
        new, why = rewrite_checkbox(tag)
        if new is None:
            skipped.append((line_of(text, start), why))
            continue
        out.append(text[last:start])
        out.append(new)
        last = end
        changes["checkbox"] += 1
    if not changes:
        return text, changes, skipped
    out.append(text[last:])
    text = "".join(out)
    return ensure_import(text, path, "checkbox", "Checkbox"), changes, skipped


TEXT_SIZE = re.compile(r"^text-(micro|tiny|xs|compact|sm|base)$")
PX = re.compile(r"^px-")


def rewrite_button_xs(text: str) -> tuple[str, Counter]:
    changes: Counter = Counter()
    out = []
    last = 0
    for start, end, tag in opening_tags(text, "Button"):
        size = attr_literal(tag, "size")
        lit = attr_literal(tag, "className")
        if not size or size[2] != "sm" or not lit:
            continue
        tokens = lit[2].split()
        if "h-7" not in tokens or any(t.startswith(("py-", "p-", "w-")) for t in tokens):
            continue
        keep = [t for t in tokens if t != "h-7"]
        if not any(PX.match(t) for t in keep):
            keep.append("px-3")  # the sm padding the button had
        if "px-2" in keep:
            keep.remove("px-2")  # the xs padding
        if "text-xs" in keep:
            keep.remove("text-xs")  # the xs text size
        elif not any(TEXT_SIZE.match(t) for t in keep):
            keep.append("text-sm")  # sm inherited text-sm from the base classes
        new = tag
        cstart, cend, _ = lit
        new = new[:cstart] + (f' className="{" ".join(keep)}"' if keep else "") + new[cend:]
        sstart, send, _ = attr_literal(new, "size")
        new = new[:sstart] + ' size="xs"' + new[send:]
        out.append(text[last:start])
        out.append(new)
        last = end
        changes["button-xs"] += 1
    if not changes:
        return text, changes
    out.append(text[last:])
    return "".join(out), changes


STRING_RE = re.compile(r"'[^'\n]*'|\"[^\"\n]*\"|`[^`]*`")


def rewrite_focus(text: str) -> tuple[str, Counter]:
    changes: Counter = Counter()

    def fix(m: re.Match) -> str:
        s = m.group(0)
        body = s[1:-1]
        tokens = body.split()
        if not all(t in tokens for t in FOCUS_TRIPLE):
            return s
        if any(any(k in t for k in FOCUS_KEEP_MARKERS) for t in tokens):
            return s
        if "${" in body:
            return s
        keep = [t for t in tokens if t not in FOCUS_TRIPLE]
        changes["focus"] += 1
        lead = " " if body[:1].isspace() and keep else ""
        trail = " " if body[-1:].isspace() and keep else ""
        return s[0] + lead + " ".join(keep) + trail + s[-1]

    return STRING_RE.sub(fix, text), changes


# ------------------------------------------------------------------ commands


def run_prettier(paths: list[Path]) -> int:
    npx = shutil.which("npx")
    if npx is None:
        print("npx not found: run `npm run format` in frontend/ yourself.", file=sys.stderr)
        return 1
    rels = [rel(p) for p in paths]
    for i in range(0, len(rels), 60):
        result = subprocess.run(
            [npx, "prettier", "--write", "--log-level", "warn", *rels[i : i + 60]], cwd=FRONTEND
        )
        if result.returncode != 0:
            return result.returncode
    return 0


def cmd_rewrite(cfg: dict, only: str | None, dry_run: bool, fmt: bool) -> int:
    total: Counter = Counter()
    changed: list[Path] = []
    exceptions = cfg["checkboxExceptions"]
    for path in source_files():
        text = path.read_bytes().decode("utf-8")
        new = text
        changes: Counter = Counter()
        if only in (None, "checkbox"):
            new, c, _ = rewrite_checkboxes(new, path, exceptions)
            changes.update(c)
        if only in (None, "button-xs"):
            new, c = rewrite_button_xs(new)
            changes.update(c)
        if only in (None, "icon-button"):
            new, c = rewrite_icon_buttons(new, path)
            changes.update(c)
        if only in (None, "focus"):
            new, c = rewrite_focus(new)
            changes.update(c)
        if new == text:
            continue
        changed.append(path)
        total.update(changes)
        print(f"{rel(path)}: " + ", ".join(f"{k} {v}" for k, v in sorted(changes.items())))
        if not dry_run:
            path.write_bytes(new.encode("utf-8"))
    print(f"\n{sum(total.values())} rewrites in {len(changed)} files")
    for key, n in sorted(total.items()):
        print(f"  {n:5d}  {key}")
    if changed and fmt and not dry_run:
        return run_prettier(changed)
    return 0


def raw_checkboxes() -> list[tuple[str, int]]:
    found = []
    for path in source_files():
        text = path.read_bytes().decode("utf-8")
        for start, _end, tag in opening_tags(text, "input"):
            if is_checkbox(tag):
                found.append((rel(path), line_of(text, start)))
    return found


def cmd_check(cfg: dict) -> int:
    exceptions = cfg["checkboxExceptions"]
    allowed = [f for f in raw_checkboxes() if f[0] in exceptions]
    left = [f for f in raw_checkboxes() if f[0] not in exceptions]
    print(f"Raw checkboxes in listed exceptions: {len(allowed)}")
    for r, line in allowed:
        print(f"  {r}:{line}  ({exceptions[r]})")
    print(f"\nRaw checkboxes outside the exceptions: {len(left)}")
    for r, line in left:
        print(f"  {r}:{line}")
    return 1 if left else 0


def cmd_stats() -> int:
    counts: Counter = Counter({"raw <input type=checkbox>": 0})
    button_sizes: Counter = Counter()
    for path in source_files():
        text = path.read_bytes().decode("utf-8")
        for _s, _e, tag in opening_tags(text, "input"):
            if is_checkbox(tag):
                counts["raw <input type=checkbox>"] += 1
        counts["<Checkbox>"] += len(re.findall(r"<Checkbox(?=[\s/>])", text))
        counts["raw <select>"] += len(re.findall(r"(?<!`)<select(?=[\s/>])", text))
        counts["raw <textarea>"] += len(re.findall(r"(?<!`)<textarea(?=[\s/>])", text))
        counts["raw <button>"] += len(re.findall(r"<button(?=[\s/>])", text))
        for _s, _e, tag in opening_tags(text, "Button"):
            counts["<Button>"] += 1
            size = attr_literal(tag, "size")
            button_sizes[size[2] if size else "default"] += 1
            lit = attr_literal(tag, "className")
            if lit and re.search(r"(?<![\w-])h-\d", lit[2]):
                counts["<Button> with a height in className"] += 1
        counts["<SegmentedControl>"] += len(re.findall(r"<SegmentedControl(?=[\s/>])", text))
        counts["hand-made 'bg-muted p-0.5' pill track"] += len(
            re.findall(
                r"(?<![\w:/-])bg-muted p-0\.5(?![\w.])|(?<![\w:/-])p-0\.5 bg-muted(?![\w/])", text
            )
        )
        _new, focus = rewrite_focus(text)
        counts["focus-visible ring triple (duplicates the global rule)"] += focus["focus"]
        counts["focus-visible: classes (any)"] += len(re.findall(r"focus-visible:", text))
    print("Pattern counts in frontend/src (tests and components/ui excluded):")
    for key, n in counts.items():
        print(f"  {n:5d}  {key}")
    print("Button sizes: " + ", ".join(f"{k} {v}" for k, v in button_sizes.most_common()))
    return 0


# ------------------------------------------------------- raw button classes

ROLE_ITEMS = ("tab", "menuitem", "menuitemradio", "menuitemcheckbox", "option", "radio")


def is_single_icon(children: str) -> bool:
    """True when the button holds one self-closing component tag (an icon)."""
    body = children.strip()
    if not re.match(r"<[A-Z]\w*\b", body):
        return False
    try:
        end = tag_end(body, 0)
    except ValueError:
        return False
    return body[:end].endswith("/>") and not body[end:].strip()


def button_children(text: str, end: int) -> str:
    close = text.find("</button>", end)
    return text[end:close] if close >= 0 else ""


def classify_button(path_rel: str, tag: str, children: str) -> str:
    lit = attr_literal(tag, "className")
    cls = lit[2].split() if lit else []
    joined = " ".join(cls)
    role = attr_literal(tag, "role")
    if role and role[2] in ROLE_ITEMS:
        return "tab, menu or radio item"
    if path_rel.startswith(("src/map/", "src/wardrive/")) or "MapView" in path_rel:
        return "map or Wardrive control"
    if top_level_attr(tag, "className") and not lit:
        return "computed className (state styling, chips, toggles)"
    if not cls:
        return "unstyled (inherits from a parent rule or wraps content)"
    if "w-full" in cls or "text-left" in cls or "justify-between" in cls:
        return "list row or full-width tile"
    if "absolute" in cls or "fixed" in cls:
        return "overlay control (absolute or fixed)"
    if is_single_icon(children) and ({"p-1", "p-0.5", "p-1.5"} & set(cls)):
        return "icon button"
    if re.search(r"\b(underline|hover:underline|hover:text-primary)\b", joined) and not re.search(
        r"\bborder\b|\bbg-", joined
    ):
        return "text link"
    if re.search(r"\bpx-\d", joined) and re.search(
        r"\bborder\b|\bbg-(primary|destructive|secondary|muted)\b", joined
    ):
        return "text action button (own size)"
    return "custom (chips, badges, swatches, tiles, other sizes)"


# Classes Button variant="ghost" size="icon-sm" already gives a p-1 icon button.
ICON_DROP = {
    "p-1",
    "rounded",
    "hover:bg-accent",
    "transition-colors",
    "text-lg",
    "leading-none",
    "disabled:opacity-50",
}
ICON_HOVER_BG = ("hover:bg-accent", "hover:bg-muted", "hover:bg-destructive/10")


def icon_button_plan(r: str, tag: str, children: str) -> list[str] | None:
    """Classes to keep when this raw button can become an icon-sm Button."""
    if classify_button(r, tag, children) != "icon button":
        return None
    lit = attr_literal(tag, "className")
    cls = lit[2].split()
    if "p-1" not in cls or not any(h in cls for h in ICON_HOVER_BG):
        return None
    icon = re.search(r'className="([^"]*)"', children)
    sizes = set(icon.group(1).split()) if icon else set()
    if not ({"h-4", "w-4"} <= sizes or {"h-3.5", "w-3.5"} <= sizes):
        return None  # 24px box only fits a 14-16px icon without a size change
    if not (top_level_attr(tag, "aria-label") or top_level_attr(tag, "title")):
        return None  # needs an accessible name first
    return [t for t in cls if t not in ICON_DROP]


def rewrite_icon_buttons(text: str, path: Path) -> tuple[str, Counter]:
    changes: Counter = Counter()
    r = rel(path)
    out = []
    last = 0
    for start, end, tag in opening_tags(text, "button"):
        if start < last:
            continue
        children = button_children(text, end)
        keep = icon_button_plan(r, tag, children)
        if keep is None:
            continue
        cstart, cend, _ = attr_literal(tag, "className")
        new = tag[:cstart] + (f' className="{" ".join(keep)}"' if keep else "") + tag[cend:]
        new = '<Button variant="ghost" size="icon-sm"' + new[len("<button") :]
        close = text.index("</button>", end)
        out.append(text[last:start])
        out.append(new + text[end:close] + "</Button>")
        last = close + len("</button>")
        changes["icon-button"] += 1
    if not changes:
        return text, changes
    out.append(text[last:])
    return ensure_import("".join(out), path, "button", "Button"), changes


def cmd_classify(show: str | None) -> int:
    counts: Counter = Counter()
    for path in source_files():
        text = path.read_bytes().decode("utf-8")
        r = rel(path)
        for start, end, tag in opening_tags(text, "button"):
            kind = classify_button(r, tag, button_children(text, end))
            counts[kind] += 1
            if show and show in kind:
                print(f"  {r}:{line_of(text, start)}")
    print(f"Raw <button> by class ({sum(counts.values())}):")
    for kind, n in counts.most_common():
        print(f"  {n:5d}  {kind}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="list changes, write nothing")
    mode.add_argument("--check", action="store_true", help="list raw checkboxes left")
    mode.add_argument("--stats", action="store_true", help="counts per pattern")
    mode.add_argument(
        "--classify-buttons",
        nargs="?",
        const="",
        metavar="CLASS",
        help="count raw <button> per class; with CLASS, list those sites",
    )
    parser.add_argument("--only", choices=("checkbox", "button-xs", "icon-button", "focus"))
    parser.add_argument("--no-format", action="store_true", help="skip prettier")
    args = parser.parse_args()
    cfg = load_config()
    if args.check:
        return cmd_check(cfg)
    if args.stats:
        return cmd_stats()
    if args.classify_buttons is not None:
        return cmd_classify(args.classify_buttons or None)
    return cmd_rewrite(cfg, args.only, args.dry_run, not args.no_format)


if __name__ == "__main__":
    sys.exit(main())
