"""Move hand-made controls in frontend/src onto the shared components/ui ones.

Usage (from the repo root):
    python scripts/shared_controls.py            # rewrite, then prettier on the changed files
    python scripts/shared_controls.py --dry-run  # list what would change, write nothing
    python scripts/shared_controls.py --only checkbox   # one rewrite: checkbox, button-xs, focus
    python scripts/shared_controls.py --check    # raw checkboxes and <button> left outside the
                                                 # exceptions; exit 1 if any
    python scripts/shared_controls.py --report   # also list buttons moved by up to 2px, and
                                                 # those left raw with the reason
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
- icon-button: a raw icon-only button (one padding class and one icon, or an
  `h-5 w-5` box) with an aria-label or title becomes `<Button variant="ghost"
  size="icon-xs">` (20px) or size="icon-sm" (24px) when its box (icon plus
  padding) is within 2px of that. Without an accessible name, or further off,
  it is left and reported.
- chip: a raw `aria-pressed` button whose className expression styles a 12px
  chip (`px-2`, `py-0.5` or `py-1`, `text-xs`, a bg-primary or bg-accent on
  state) becomes `<ToggleChip pressed={...}>` (22px, the shared on/off look).
  The conditional classes go; other static classes (margins, touch area) stay.
- link: a raw text link (underline or hover:text-primary, no border or
  background) becomes `<Button variant="link" size="inline">`. Its colour class
  stays (no colour: text-current, so it keeps the inherited one). Icon and
  label rows (`flex`) are left.
- text-button: a raw bordered or filled text button with px/py padding and a
  text-xs/text-sm size becomes `<Button size=...>` when its rendered height is
  within 2px of a shared size (2xs 24, xs 28, sm 36, default 40). Variant from
  the fill: bg-primary default, bg-destructive destructive, a border outline
  (bg-transparent added when it had no fill), else ghost. Colour, border-colour,
  margin and layout classes stay; the larger sizes get font-normal when the
  button had no weight. Anything further off, or with an inherited font size,
  is left and reported.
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


def cmd_rewrite(cfg: dict, only: str | None, dry_run: bool, fmt: bool, verbose: bool) -> int:
    total: Counter = Counter()
    changed: list[Path] = []
    notes: list = []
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
            new, c, n = rewrite_with(new, path, small_icon_plan, "icon-button-2")
            changes.update(c)
            notes += n
        if only in (None, "chip"):
            new, c = rewrite_chips(new, path)
            changes.update(c)
        if only in (None, "link"):
            new, c, n = rewrite_with(new, path, link_plan, "link")
            changes.update(c)
            notes += n
        if only in (None, "text-button"):
            new, c, n = rewrite_with(new, path, text_button_plan, "text-button")
            changes.update(c)
            notes += n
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
    if notes and verbose:
        print("\nButtons moved to a shared size, or left raw (with the reason):")
        for r, line, why in notes:
            print(f"  {r}:{line}  {why}")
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
    button_exc = cfg.get("buttonExceptions", {})
    buttons = raw_buttons()
    held = Counter(r for r, _l in buttons if r in button_exc)
    loose = [b for b in buttons if b[0] not in button_exc]
    print(f"\nRaw <button> in listed exceptions: {sum(held.values())} in {len(held)} files")
    print(f"Raw <button> outside the exceptions: {len(loose)}")
    for r, line in loose:
        print(f"  {r}:{line}")
    stale = sorted(set(button_exc) - {r for r, _l in buttons})
    for r in stale:
        print(f"  listed but has no raw <button>: {r}")
    return 1 if left or loose or stale else 0


def raw_buttons() -> list[tuple[str, int]]:
    found = []
    for path in source_files():
        text = path.read_bytes().decode("utf-8")
        for start, _end, _tag in opening_tags(text, "button"):
            found.append((rel(path), line_of(text, start)))
    return found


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


# ------------------------------------------------- raw buttons onto <Button>

# Heights (px) of the shared Button sizes a raw text button may land on, and the
# horizontal padding each size already has.
BUTTON_SIZES = {"2xs": 24, "xs": 28, "sm": 36, "default": 40}
SIZE_PX = {"2xs": "px-2", "xs": "px-2", "sm": "px-3", "default": "px-4"}
SIZE_ROUND = {"2xs": "rounded", "xs": "rounded-md", "sm": "rounded-md", "default": "rounded-md"}
SIZE_TEXT = {"2xs": "text-xs", "xs": "text-xs", "sm": "text-sm", "default": "text-sm"}
LINE_HEIGHT = {"text-xs": 16, "text-sm": 20, "text-base": 24}
SPACING = {"0": 0, "px": 1, "0.5": 2, "1": 4, "1.5": 6, "2": 8, "2.5": 10, "3": 12}
TOLERANCE = 2  # px a control may move to land on a shared size
# Theme hooks: classes themes.css styles by name; such buttons stay as they are.
THEME_HOOKS = ("avatar-action-button", "popout-tool")
# Classes every Button already has (base classes), dropped from className.
BASE_DROP = {
    "transition-colors",
    "transition",
    "whitespace-nowrap",
    "inline-flex",
    "items-center",
    "justify-center",
    "disabled:opacity-50",
    *FOCUS_TRIPLE,
}
TEXT_COLOUR = re.compile(
    r"^text-(?!(?:xs|sm|base|lg|xl|\dxl|micro|tiny|compact|left|right|center|"
    r"justify|wrap|nowrap|ellipsis|clip|balance|pretty)$)[a-z]"
)


def classes(tag: str) -> list[str] | None:
    lit = attr_literal(tag, "className")
    if top_level_attr(tag, "className") and not lit:
        return None
    return lit[2].split() if lit else []


def spacing(token: str, prefix: str) -> int | None:
    m = re.match(r"^" + prefix + r"-(.+)$", token)
    return SPACING.get(m.group(1)) if m else None


def text_button_height(cls: list[str]) -> tuple[int | None, str]:
    """Rendered height in px of a raw text button, or None with the reason."""
    for t in cls:
        if re.match(r"^h-(\d+(?:\.5)?)$", t):
            return int(float(t[2:]) * 4), ""
    text = next((t for t in cls if t in LINE_HEIGHT), None)
    if not text:
        return None, "font size inherited or without a line height"
    py = next((spacing(t, "py") for t in cls if t.startswith("py-")), 0)
    if py is None:
        return None, "unknown vertical padding"
    border = 2 if "border" in cls and "border-none" not in cls else 0
    return LINE_HEIGHT[text] + 2 * py + border, ""


def nearest_size(height: int) -> tuple[str | None, int]:
    best = min(BUTTON_SIZES, key=lambda k: abs(BUTTON_SIZES[k] - height))
    diff = BUTTON_SIZES[best] - height
    return (best if abs(diff) <= TOLERANCE else None), diff


def variant_for(cls: list[str]) -> tuple[str, set[str], list[str]]:
    """(variant, classes the variant covers, classes to add)."""
    if "bg-primary" in cls:
        return "default", {"bg-primary", "text-primary-foreground", "hover:bg-primary/90"}, []
    if "bg-destructive" in cls:
        return (
            "destructive",
            {"bg-destructive", "text-destructive-foreground", "hover:bg-destructive/90"},
            [],
        )
    has_bg = any(t.startswith("bg-") for t in cls)
    if "border" in cls:
        # outline fills with bg-background; keep the transparent look it had.
        return (
            "outline",
            {"hover:bg-accent", "border", "border-input"},
            ([] if has_bg else ["bg-transparent"]),
        )
    return "ghost", {"hover:bg-accent"}, []


def text_button_plan(r: str, tag: str, children: str) -> tuple[dict | None, str]:
    kind = classify_button(r, tag, children)
    if kind not in (
        "text action button (own size)",
        "custom (chips, badges, swatches, tiles, other sizes)",
    ):
        return None, ""
    cls = classes(tag)
    if not cls or any(h in cls for h in THEME_HOOKS):
        return None, ""
    if is_single_icon(children):
        return None, ""
    if not any(t.startswith("px-") for t in cls):
        return None, ""
    if not ("border" in cls or any(t.startswith(("bg-", "hover:bg-")) for t in cls)):
        return None, ""
    if any(re.match(r"^(p|w|min-h|size)-", t) for t in cls) or "h-full" in cls:
        return None, ""
    height, why = text_button_height(cls)
    if height is None:
        return None, why
    size, diff = nearest_size(height)
    if size is None:
        return None, f"{height}px, no shared size within {TOLERANCE}px"
    variant, covered, add = variant_for(cls)
    drop = set(BASE_DROP) | covered | {SIZE_PX[size], SIZE_ROUND[size], SIZE_TEXT[size]}
    keep = [t for t in cls if t not in drop and not re.match(r"^(py-|h-\d)", t)]
    if size != "2xs" and not any(re.match(r"^font-(normal|medium|semibold|bold)$", t) for t in cls):
        keep.append("font-normal")  # the bigger sizes are font-medium
    keep += add
    return {"variant": variant, "size": size, "keep": keep, "diff": diff, "height": height}, ""


def link_plan(r: str, tag: str, children: str) -> tuple[dict | None, str]:
    if classify_button(r, tag, children) != "text link":
        return None, ""
    cls = classes(tag)
    if not cls or any(h in cls for h in THEME_HOOKS):
        return None, ""
    if "flex" in cls:
        return None, "icon and label action row"
    had_colour = any(TEXT_COLOUR.match(t) for t in cls)
    drop = set(BASE_DROP) | {"text-primary", "hover:underline"}
    keep = [t for t in cls if t not in drop]
    if not had_colour:
        keep.append("text-current")  # it inherited its colour; keep that
    if "truncate" in keep:
        keep.append("whitespace-nowrap")  # the inline size wraps
    return {"variant": "link", "size": "inline", "keep": keep, "diff": 0}, ""


ICON_XS_DROP = ICON_DROP | {
    "p-0.5",
    "rounded-sm",
    "bg-transparent",
    "border-none",
    "flex",
    "inline-flex",
    "items-center",
    "justify-center",
    "h-5",
    "w-5",
    "cursor-pointer",
    *BASE_DROP,
}


ICON_SIZES = {"icon-xs": 20, "icon-sm": 24}
PAD = {"p-0.5": 2, "p-1": 4, "p-1.5": 6, "p-2": 8}


def icon_px(children: str) -> int | None:
    """Size in px of the one icon a button holds (h-N w-N or size={N})."""
    body = children.strip()
    head = body[: tag_end(body, 0)]
    m = re.search(r"\bh-(3|3\.5|4|5) w-\1\b", head)
    if m:
        return int(float(m.group(1)) * 4)
    m = re.search(r"\bsize=\{(\d+)\}", head)
    return int(m.group(1)) if m else None


def small_icon_plan(r: str, tag: str, children: str) -> tuple[dict | None, str]:
    """Icon buttons onto icon-xs (20px) or icon-sm (24px) when the box stays within 2px."""
    kind = classify_button(r, tag, children)
    cls = classes(tag)
    if not cls or not is_single_icon(children) or any(h in cls for h in THEME_HOOKS):
        return None, ""
    pads = [PAD[t] for t in cls if t in PAD]
    if kind == "icon button" and len(pads) == 1:
        icon = icon_px(children)
        if icon is None:
            return None, "icon size not readable"
        box = icon + 2 * pads[0]
    elif kind.startswith("custom") and {"h-5", "w-5"} <= set(cls) and not pads:
        box = 20
    else:
        return None, ""
    size = min(ICON_SIZES, key=lambda k: abs(ICON_SIZES[k] - box))
    diff = ICON_SIZES[size] - box
    if abs(diff) > TOLERANCE:
        return None, f"{box}px icon button, no shared size within {TOLERANCE}px"
    if not (top_level_attr(tag, "aria-label") or top_level_attr(tag, "title")):
        return None, "icon-only button without an accessible name"
    keep = [t for t in cls if t not in ICON_XS_DROP and t not in PAD]
    return {"variant": "ghost", "size": size, "keep": keep, "diff": diff}, ""


def rewrite_with(text: str, path: Path, planner, key: str) -> tuple[str, Counter, list]:
    changes: Counter = Counter()
    notes = []
    r = rel(path)
    out = []
    last = 0
    for start, end, tag in opening_tags(text, "button"):
        if start < last:
            continue
        children = button_children(text, end)
        plan, why = planner(r, tag, children)
        if plan is None:
            if why:
                notes.append((r, line_of(text, start), why))
            continue
        lit = attr_literal(tag, "className")
        keep = plan["keep"]
        new = tag[: lit[0]] + (f' className="{" ".join(keep)}"' if keep else "") + tag[lit[1] :]
        attrs = ""
        if plan["variant"] != "default":
            attrs += f' variant="{plan["variant"]}"'
        if plan["size"] != "default":
            attrs += f' size="{plan["size"]}"'
        new = "<Button" + attrs + new[len("<button") :]
        close = text.index("</button>", end)
        out.append(text[last:start])
        out.append(new + text[end:close] + "</Button>")
        last = close + len("</button>")
        changes[key] += 1
        if plan.get("diff"):
            notes.append((r, line_of(text, start), f"moved {plan['diff']:+d}px to {plan['size']}"))
    if not changes:
        return text, changes, notes
    out.append(text[last:])
    return ensure_import("".join(out), path, "button", "Button"), changes, notes


# Classes ToggleChip draws itself; anything else in the static part stays.
CHIP_DROP = {
    "rounded",
    "border",
    "px-2",
    "py-0.5",
    "py-1",
    "text-xs",
    "transition",
    "transition-colors",
    "font-medium",
}


def brace_end(text: str, start: int) -> int:
    """Index just past the `}` matching the `{` at `start` (strings skipped)."""
    depth = 0
    i = start
    quote = ""
    while i < len(text):
        c = text[i]
        if quote:
            if c == "\\":
                i += 2
                continue
            if c == quote:
                quote = ""
            elif quote == "`" and text.startswith("${", i):
                i = brace_end(text, i + 1)
                continue
        elif c in "'\"`":
            quote = c
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    raise ValueError(f"unclosed brace at {start}")


def drop_unused_cn(text: str) -> str:
    """Remove the `cn` import when a rewrite took its last use."""
    if re.search(r"\bcn\(", text):
        return text
    m = re.search(r"^import\s*\{([^}]*)\}\s*from\s*'[^']*lib/utils';[ \t]*\r?\n", text, re.M)
    if not m:
        return text
    names = [n.strip() for n in m.group(1).split(",") if n.strip()]
    if "cn" not in names:
        return text
    names.remove("cn")
    if not names:
        return text[: m.start()] + text[m.end() :]
    new = m.group(0).replace(m.group(1), " " + ", ".join(names) + " ")
    return text[: m.start()] + new + text[m.end() :]


def chip_plan(r: str, tag: str, children: str) -> tuple[dict | None, str]:
    """A state-styled aria-pressed chip (12px text, px-2) onto ToggleChip."""
    pressed = top_level_attr(tag, "aria-pressed")
    cls_attr = top_level_attr(tag, "className")
    if not pressed or not cls_attr or attr_literal(tag, "className"):
        return None, ""
    if (role := attr_literal(tag, "role")) and role[2] in ROLE_ITEMS:
        return None, ""
    expr_start = cls_attr.end()
    if tag[expr_start : expr_start + 1] != "{":
        return None, ""
    expr_end = brace_end(tag, expr_start)
    expr = tag[expr_start + 1 : expr_end - 1]
    literals = [m.group(0)[1:-1] for m in STRING_RE.finditer(expr)]
    if not literals:
        return None, ""
    tokens = {t.strip("'\"`}") for lit in literals for t in lit.replace("${", " ").split()}
    if not {"text-xs", "px-2"} <= tokens or not tokens & {"py-0.5", "py-1"}:
        return None, ""
    if tokens & {"w-full", "flex-1", "text-left"}:
        return None, ""
    if not tokens & {"bg-primary", "bg-accent"}:
        return None, ""
    base = literals[0].split("${")[0].split()
    keep = [t for t in base if t not in CHIP_DROP]
    return {"keep": keep, "expr": (expr_start, expr_end), "pressed": pressed}, ""


def rewrite_chips(text: str, path: Path) -> tuple[str, Counter]:
    changes: Counter = Counter()
    r = rel(path)
    out = []
    last = 0
    for start, end, tag in opening_tags(text, "button"):
        if start < last:
            continue
        plan, _why = chip_plan(r, tag, button_children(text, end))
        if plan is None:
            continue
        # className={...}: from the attribute name to the closing brace.
        cls_m = top_level_attr(tag, "className")
        keep = plan["keep"]
        new = (
            tag[: cls_m.start()]
            + (f' className="{" ".join(keep)}"' if keep else "")
            + tag[plan["expr"][1] :]
        )
        new = re.sub(r"(\s)aria-pressed=", r"\1pressed=", new, count=1)
        new = "<ToggleChip" + new[len("<button") :]
        close = text.index("</button>", end)
        out.append(text[last:start])
        out.append(new + text[end:close] + "</ToggleChip>")
        last = close + len("</button>")
        changes["chip"] += 1
    if not changes:
        return text, changes
    out.append(text[last:])
    text = drop_unused_cn("".join(out))
    return ensure_import(text, path, "toggle-chip", "ToggleChip"), changes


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
    parser.add_argument(
        "--only",
        choices=(
            "checkbox",
            "button-xs",
            "icon-button",
            "chip",
            "link",
            "text-button",
            "focus",
        ),
    )
    parser.add_argument(
        "--report", action="store_true", help="list buttons moved or left raw, with the reason"
    )
    parser.add_argument("--no-format", action="store_true", help="skip prettier")
    args = parser.parse_args()
    cfg = load_config()
    if args.check:
        return cmd_check(cfg)
    if args.stats:
        return cmd_stats()
    if args.classify_buttons is not None:
        return cmd_classify(args.classify_buttons or None)
    return cmd_rewrite(cfg, args.only, args.dry_run, not args.no_format, args.report)


if __name__ == "__main__":
    sys.exit(main())
