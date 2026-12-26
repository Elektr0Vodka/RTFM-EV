"""Replace hard-coded colours in frontend/src with the theme's colour tokens.

Usage (from the repo root):
    python scripts/colour_tokens.py             # rewrite, then prettier on the changed files
    python scripts/colour_tokens.py --dry-run   # list what would change, write nothing
    python scripts/colour_tokens.py --check     # list hard-coded colours left; exit 1 if any
                                                # is not an exception
    python scripts/colour_tokens.py --stats     # counts per kind and per file, the
                                                # utility-class selectors in themes*.css, and
                                                # every mapping whose default-theme colour differs
    python scripts/colour_tokens.py --contrast  # contrast of the new tokens on every theme

The mapping and the exceptions live in frontend/colour-tokens.json, which
eslint.config.js reads too (rule local/no-hard-coded-colour). The token values
are in frontend/src/index.css.

What it rewrites (outside the skipped folders and the listed exceptions):
- Tailwind palette classes (`text-amber-600`, `hover:bg-green-600/10`,
  `dark:text-yellow-400/70`), keeping variant prefixes, `!` and the opacity:
  a status hue becomes the status token (`bg-warning/10`; text classes become
  the readable `text-warning-text`), and in the categorical files every hue
  becomes `cat-<hue>` (text classes `cat-<hue>-text`).
  In a string it changed, it then drops a `dark:` class that repeats a plain
  one (the app always sets `.dark`, so `dark:` never adds anything) and the
  `cvd:` status classes, which only swapped the palette class for a token.
- Arbitrary values that name a token, `text-[hsl(var(--region-override))]` ->
  `text-region-override`, when the token is a Tailwind colour in index.css.
- A string that is only a colour from the Tailwind palette, `'#0ea5e9'` ->
  `'var(--cat-sky)'`, and the values in literalMap.
Everything else is left alone; --check lists it.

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
from collections import Counter, defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
FRONTEND = REPO / "frontend"
SRC = FRONTEND / "src"
CONFIG = FRONTEND / "colour-tokens.json"
INDEX_CSS = SRC / "index.css"
# The theme rules, in the order app-layers.css loads them.
THEME_FILES = [
    SRC / name
    for name in (
        "themes.css",
        "themes-mceu.css",
        "themes-mceu-shell.css",
        "themes-mceu-map.css",
        "themes-made.css",
    )
]

HUES = (
    "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|"
    "cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose"
)
PROPS = (
    r"text|bg|border(?:-[trblxyse])?|ring(?:-offset)?|fill|stroke|from|via|to|outline|"
    r"decoration|divide|accent|caret|shadow|placeholder"
)
# A palette class with its variants and opacity: `dark:hover:!bg-sky-500/20`.
PALETTE_RE = re.compile(
    r"(?<![\w/-])((?:[\w-]+:)*!?)(" + PROPS + r")-(" + HUES + r")-(\d{2,3})(/\d+)?(?![\w/-])"
)
# White and black are palette colours too.
BW_RE = re.compile(r"(?<![\w/-])((?:[\w-]+:)*!?)(" + PROPS + r")-(white|black)(/\d+)?(?![\w/-])")
# Arbitrary colour values: `text-[#fff]`, `bg-[rgb(..)]`, `text-[hsl(var(--x))]`.
ARBITRARY_RE = re.compile(
    r"(?<![\w/-])((?:[\w-]+:)*!?)(" + PROPS + r")-\[((?:#|rgba?\(|hsla?\()[^\]\s]*)\](/\d+)?"
)
TOKEN_ARBITRARY_RE = re.compile(r"hsl\(var\(--([\w-]+)\)\)")
HEX_RE = re.compile(r"(?<![\w&#/])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])")
# A colour function with literal numbers (not `hsl(var(--x))`).
FUNC_RE = re.compile(r"\b(?:rgba?|hsla?)\(\s*-?[\d.][^)]*\)")
WHOLE_HEX_RE = re.compile(r"#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})")
STATUS_CVD_RE = re.compile(
    r"^cvd:(?:[\w-]+:)*!?(?:" + PROPS + r")-(?:success|warning|info|destructive)"
    r"(?:-foreground)?(?:/\d+)?$"
)


def load_config() -> dict:
    return json.loads(CONFIG.read_bytes().decode("utf-8"))


def rel(path: Path) -> str:
    return path.relative_to(FRONTEND).as_posix()


def source_files(cfg: dict) -> list[Path]:
    out = []
    for path in sorted(SRC.rglob("*")):
        if path.suffix not in (".ts", ".tsx") or not path.is_file():
            continue
        r = rel(path)
        if any(r.startswith(d) for d in cfg["skipDirs"]):
            continue
        if any(r.endswith(s) for s in cfg["skipSuffixes"]):
            continue
        out.append(path)
    return out


def file_exception(cfg: dict, r: str) -> str | None:
    """The reason a whole file is skipped, or None."""
    for d, reason in cfg["dirExceptions"].items():
        if r.startswith(d):
            return reason
    return cfg["fileExceptions"].get(r)


def theme_colour_names() -> set[str]:
    text = INDEX_CSS.read_bytes().decode("utf-8")
    return set(re.findall(r"--color-([\w-]+)\s*:", text))


# --- string literals -------------------------------------------------------


def string_spans(text: str) -> list[tuple[int, int]]:
    """(start, end) of the contents of every string and template literal,
    skipping comments. A template literal is one span, `${...}` included."""
    spans = []
    i, n = 0, len(text)
    while i < n:
        c = text[i]
        if c == "/" and text.startswith("//", i):
            j = text.find("\n", i)
            i = n if j < 0 else j
            continue
        if c == "/" and text.startswith("/*", i):
            j = text.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        if c in "'\"`":
            j = i + 1
            while j < n and text[j] != c:
                if text[j] == "\\":
                    j += 1
                elif c != "`" and text[j] == "\n":
                    break
                j += 1
            spans.append((i + 1, j))
            i = j + 1
            continue
        i += 1
    return spans


# --- mapping ---------------------------------------------------------------


def map_palette(m: re.Match, r: str, cfg: dict, changes: Counter) -> str:
    variants, prop, hue, shade, alpha = m.groups()
    whole = m.group(0)
    if whole in cfg["valueExceptions"].get(r, {}):
        return whole
    if r in cfg["categoricalFiles"]:
        if hue not in cfg["categoricalHues"]:
            return whole
        token = f"cat-{hue}-text" if prop == "text" else f"cat-{hue}"
    else:
        status = cfg["statusHues"].get(hue)
        if status is None:
            return whole
        token = cfg["textStatusToken"][status] if prop == "text" else status
    new = f"{variants}{prop}-{token}{alpha or ''}"
    changes[f"{prop}-{hue}-{shade} -> {prop}-{token}"] += 1
    return new


def map_arbitrary(m: re.Match, names: set[str], changes: Counter) -> str:
    variants, prop, value, alpha = m.groups()
    t = TOKEN_ARBITRARY_RE.fullmatch(value)
    if not t or t.group(1) not in names:
        return m.group(0)
    changes[f"{prop}-[{value}] -> {prop}-{t.group(1)}"] += 1
    return f"{variants}{prop}-{t.group(1)}{alpha or ''}"


def literal_target(value: str, cfg: dict) -> str | None:
    if value in cfg["literalMap"]:
        return cfg["literalMap"][value]
    low = value.lower()
    for hue, shades in cfg["palette"].items():
        if hue not in cfg["categoricalHues"]:
            continue
        for shade, hexv in shades.items():
            if hexv == low and 400 <= int(shade) <= 700:
                return f"var(--cat-{hue})"
    return None


def clean_classes(s: str) -> str:
    """Drop `dark:X` when `X` is in the same string, and the `cvd:` status
    classes. Only called on strings the mapping changed."""
    parts = re.split(r"(\s+)", s)

    def split_word(w: str) -> tuple[str, str, str]:
        # Inside a template literal a class can carry the quote of a nested
        # string: `'bg-x cvd:text-y'`.
        m = re.fullmatch(r"([`'\"]*)(.*?)([`'\"]*)", w, re.S)
        return m.group(1), m.group(2), m.group(3)

    words = {split_word(w)[1] for w in parts[::2]}
    out: list[str] = []
    skip_space = False
    for i, p in enumerate(parts):
        if i % 2 == 1:
            if skip_space:
                skip_space = False
                continue
            out.append(p)
            continue
        pre, core, post = split_word(p)
        if (core.startswith("dark:") and core[5:] in words) or STATUS_CVD_RE.match(core):
            # Take the space before the dropped class with it; at the start of
            # the string, the space after it. Keep any quote it carried.
            if len(out) >= 2 and out[-1].strip() == "":
                out.pop()
            else:
                skip_space = True
            if pre or post:
                out.append(pre + post)
            continue
        out.append(p)
    return "".join(out)


def rewrite(text: str, r: str, cfg: dict, names: set[str]) -> tuple[str, Counter]:
    changes: Counter = Counter()
    if file_exception(cfg, r):
        return text, changes
    allowed = cfg["valueExceptions"].get(r, {})
    out = []
    last = 0
    for start, end in string_spans(text):
        s = text[start:end]
        before = Counter(changes)
        new = PALETTE_RE.sub(lambda m: map_palette(m, r, cfg, changes), s)
        new = ARBITRARY_RE.sub(lambda m: map_arbitrary(m, names, changes), new)
        if new != s:
            new = clean_classes(new)
        quote = text[start - 1]
        if quote != "`" and s not in allowed:
            target = (
                literal_target(s, cfg)
                if (WHOLE_HEX_RE.fullmatch(s) or s in cfg["literalMap"])
                else None
            )
            if target:
                changes[f"'{s}' -> '{target}'"] += 1
                new = target
        if changes == before:
            new = s
        out.append(text[last:start])
        out.append(new)
        last = end
    out.append(text[last:])
    text = shared_series(r, "".join(out), changes)
    return text, changes


# --- shared chart series ---------------------------------------------------

CHART_THEME = SRC / "components" / "charts" / "chartTheme.ts"
SERIES_ARRAY_RE = re.compile(
    r"\bconst (\w+)(?:\s*:\s*[^=;]+?)?\s*=\s*\[\s*((?:'var\(--cat-[\w-]+\)'\s*(?:,\s*)?)+)\](?:\s*as const)?;"
)


def chart_series() -> dict[tuple[str, ...], str]:
    """The shared series lists in chartTheme.ts, as their CSS values."""
    text = CHART_THEME.read_bytes().decode("utf-8")
    out = {}
    for m in re.finditer(r"export const (CHART_SERIES\w*)\s*:[^=]*=\s*\[([^\]]*)\]", text):
        items = tuple(f"var(--cat-{h})" for h in re.findall(r"CAT\.(\w+)", m.group(2)))
        out[items] = m.group(1)
    return out


def shared_series(r: str, text: str, changes: Counter) -> str:
    """Point a chart's own copy of a shared series list at chartTheme.ts."""
    if r == rel(CHART_THEME):
        return text
    lists = chart_series()
    used: list[str] = []

    def sub(m: re.Match) -> str:
        items = tuple(re.findall(r"'(var\(--cat-[\w-]+\))'", m.group(2)))
        name = lists.get(items)
        if not name:
            return m.group(0)
        used.append(name)
        changes[f"{m.group(1)} -> {name}"] += 1
        return f"const {m.group(1)} = {name};"

    text = SERIES_ARRAY_RE.sub(sub, text)
    return add_import(r, text, sorted(set(used))) if used else text


def add_import(r: str, text: str, names: list[str]) -> str:
    """Import `names` from chartTheme.ts, into an existing import when there is one."""
    m = re.search(r"import \{([^}]*)\} from '([./@\w]*charts/chartTheme)';", text)
    if m:
        have = [n.strip() for n in m.group(1).split(",") if n.strip()]
        missing = [n for n in names if n not in have]
        if not missing:
            return text
        return text[: m.start(1)] + " " + ", ".join(have + missing) + " " + text[m.end(1) :]
    here = (FRONTEND / r).parent
    spec = os.path.relpath(CHART_THEME.with_suffix(""), here).replace(os.sep, "/")
    if not spec.startswith("."):
        spec = "./" + spec
    line = f"import {{ {', '.join(names)} }} from '{spec}';\n"
    imports = list(re.finditer(r"^import [\s\S]*?from\s+['\"][^'\"]+['\"];[^\n]*\n", text, re.M))
    at = imports[-1].end() if imports else 0
    return text[:at] + line + text[at:]


# --- check -----------------------------------------------------------------


def find_colours(text: str) -> list[tuple[int, str, str]]:
    """Every hard-coded colour in a string literal: (line, kind, value)."""
    found = []
    for start, end in string_spans(text):
        s = text[start:end]
        for kind, rx in (
            ("palette", PALETTE_RE),
            ("palette", BW_RE),
            ("arbitrary", ARBITRARY_RE),
            ("hex", HEX_RE),
            ("function", FUNC_RE),
        ):
            for m in rx.finditer(s):
                if kind in ("hex", "function"):
                    # A shadow is drawn in black with alpha on every theme.
                    seg = s[: m.start()].rsplit(";", 1)[-1]
                    if "shadow" in seg:
                        continue
                if kind == "hex" and kind_is_ref(s, m):
                    continue
                line = text.count("\n", 0, start + m.start()) + 1
                found.append((line, kind, m.group(0)))
    return found


def kind_is_ref(s: str, m: re.Match) -> bool:
    """`#123` after a word such as `issue` or `PR` is a reference, not a colour."""
    return bool(re.search(r"(?:issue|PR|pull|upstream|see|#)\s*$", s[: m.start()], re.I))


def check(files: list[Path], cfg: dict, verbose: bool) -> int:
    bad = 0
    allowed_total = 0
    for path in files:
        r = rel(path)
        reason = file_exception(cfg, r)
        found = find_colours(path.read_bytes().decode("utf-8"))
        allowed = cfg["valueExceptions"].get(r, {})
        for line, kind, value in found:
            if reason or value in allowed:
                allowed_total += 1
                if verbose:
                    print(f"  allowed  {r}:{line}  {value}  ({reason or allowed[value]})")
                continue
            bad += 1
            print(f"  {r}:{line}  {kind}  {value}")
    print(f"Hard-coded colours outside the exceptions: {bad}")
    print(f"Hard-coded colours in listed exceptions: {allowed_total}")
    return 1 if bad else 0


# --- stats -----------------------------------------------------------------

UTILITY_SEL_RE = re.compile(
    r"\.(?:[a-z]+\\:)*(bg|text|border|rounded|shadow|ring|font|px|py|w|h|space|gap)(?:-[\w\\/.-]+)?(?![\w-])"
)
COLOUR_SEL_RE = re.compile(
    r"\.(?:[a-z]+\\:)*(?:bg|text|border|ring)-"
    r"(?!(?:[lrtbxy]|xs|sm|base|lg|\d?xl|micro|tiny|compact)(?![\w-])|[lrtbxy]-\d|\d)[\w-]+"
)


def split_selectors(group: str) -> list[str]:
    """Split a selector list at the commas outside parentheses."""
    out, depth, cur = [], 0, ""
    for ch in group:
        depth += ch == "("
        depth -= ch == ")"
        if ch == "," and depth == 0:
            out.append(cur)
            cur = ""
        else:
            cur += ch
    return out + [cur]


def themes_css_selectors() -> tuple[int, int, list[str]]:
    css = "\n".join(f.read_bytes().decode("utf-8") for f in THEME_FILES)
    text = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    total = colour = 0
    colour_sels = []
    for m in re.finditer(r"([^{}]+)\{", text):
        for sel in split_selectors(m.group(1)):
            sel = " ".join(sel.split())
            if not sel or sel.startswith("@"):
                continue
            if UTILITY_SEL_RE.search(sel):
                total += 1
                if COLOUR_SEL_RE.search(sel):
                    colour += 1
                    colour_sels.append(sel)
    return total, colour, colour_sels


def stats(files: list[Path], cfg: dict) -> None:
    kinds: Counter = Counter()
    in_scope: Counter = Counter()
    per_file: dict[str, Counter] = defaultdict(Counter)
    for path in files:
        r = rel(path)
        for _line, kind, value in find_colours(path.read_bytes().decode("utf-8")):
            kinds[kind] += 1
            per_file[r][kind] += 1
            if not file_exception(cfg, r) and value not in cfg["valueExceptions"].get(r, {}):
                in_scope[kind] += 1
    print("Hard-coded colours in string literals (all files / outside the exceptions):")
    for kind in ("palette", "arbitrary", "hex", "function"):
        print(f"  {kind:10} {kinds[kind]:5} / {in_scope[kind]}")
    print(f"  {'total':10} {sum(kinds.values()):5} / {sum(in_scope.values())}")
    print(f"Files with any: {len(per_file)}")
    for r, c in sorted(per_file.items(), key=lambda kv: -sum(kv[1].values())):
        mark = "  (exception)" if file_exception(cfg, r) else ""
        print(f"  {sum(c.values()):4}  {r}  {dict(c)}{mark}")
    total, colour, sels = themes_css_selectors()
    print(
        f"themes*.css selectors that name a utility class: {total}; of those a colour utility: {colour}"
    )
    for s in sels:
        print(f"  {s}")


# --- theme values and contrast ---------------------------------------------

THEMES = [
    "original", "light", "ios", "paper-grove", "cyberpunk", "obsidian-glass", "solar-flare",
    "lagoon-pop", "candy-dusk", "high-contrast", "monochrome", "windows-95", "darkdutch",
    "mceu-light", "mceu-dark", "crt-green", "crt-amber", "crt-white", "crt-blue",
]  # fmt: skip
VAR_RE = re.compile(r"(--[\w-]+)\s*:\s*([^;]+);")


def _blocks(text: str):
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    for m in re.finditer(r"([^{};]+)\{([^{}]*)\}", text):
        yield m.group(1).strip(), m.group(2)


def _matches(sel: str, theme: str, tone: str) -> bool:
    for s in (x.strip() for x in sel.split(",")):
        if s == ":root":
            return True
        m = re.fullmatch(r":root\[data-theme(\^?)='([\w-]+)'\]", s)
        if m and (theme.startswith(m.group(2)) if m.group(1) else theme == m.group(2)):
            return True
        m = re.fullmatch(r":root\[data-tone='(\w+)'\]", s)
        if m and m.group(1) == tone:
            return True
    return False


def theme_vars(theme: str, tone: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for f in (INDEX_CSS, *THEME_FILES):
        for sel, body in _blocks(f.read_bytes().decode("utf-8")):
            if _matches(sel, theme, tone):
                for k, v in VAR_RE.findall(body):
                    out[k] = " ".join(v.split())
    return out


def hsl_rgb(h: float, s: float, light: float) -> tuple[int, int, int]:
    s, light = s / 100, light / 100
    c = (1 - abs(2 * light - 1)) * s
    x = c * (1 - abs((h / 60) % 2 - 1))
    m = light - c / 2
    r, g, b = [(c, x, 0), (x, c, 0), (0, c, x), (0, x, c), (x, 0, c), (c, 0, x)][int(h // 60) % 6]
    return tuple(round((t + m) * 255) for t in (r, g, b))


def hex_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    if len(h) == 3:
        h = "".join(ch * 2 for ch in h)
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def _lin(c: float) -> float:
    c /= 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _gamma(c: float) -> int:
    c = max(0.0, min(1.0, c))
    return round(255 * (12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055))


def oklab(rgb):
    r, g, b = map(_lin, rgb)
    lm = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    mm = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    sm = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    lm, mm, sm = (v ** (1 / 3) for v in (lm, mm, sm))
    return (
        0.2104542553 * lm + 0.7936177850 * mm - 0.0040720468 * sm,
        1.9779984951 * lm - 2.4285922050 * mm + 0.4505937099 * sm,
        0.0259040371 * lm + 0.7827717662 * mm - 0.8086757660 * sm,
    )


def from_oklab(L, a, b):
    lm = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    sm = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    return (
        _gamma(4.0767416621 * lm - 3.3077115913 * mm + 0.2309699292 * sm),
        _gamma(-1.2684380046 * lm + 2.6097574011 * mm - 0.3413193965 * sm),
        _gamma(-0.0041960863 * lm - 0.7034186147 * mm + 1.7076147010 * sm),
    )


def mix(c1, pct: float, c2):
    a, b = oklab(c1), oklab(c2)
    p = pct / 100
    return from_oklab(*(x * p + y * (1 - p) for x, y in zip(a, b, strict=True)))


def luminance(rgb) -> float:
    r, g, b = map(_lin, rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b) -> float:
    la, lb = luminance(a), luminance(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def resolve(v: dict[str, str], value: str, depth: int = 0):
    """An RGB tuple for a token value, or None when it is not a plain colour."""
    value = value.strip()
    if depth > 8:
        return None
    m = re.fullmatch(r"var\((--[\w-]+)\)", value)
    if m:
        return resolve(v, v.get(m.group(1), ""), depth + 1)
    m = re.fullmatch(r"hsl\(var\((--[\w-]+)\)\)", value)
    if m:
        return resolve(v, v.get(m.group(1), ""), depth + 1)
    m = re.fullmatch(r"([\d.]+)\s+([\d.]+)%\s+([\d.]+)%", value)
    if m:
        return hsl_rgb(*map(float, m.groups()))
    if re.fullmatch(r"#[0-9a-fA-F]{3,6}", value):
        return hex_rgb(value)
    m = re.fullmatch(r"color-mix\(in oklab, (.+?) ([\d.]+)%, (.+)\)", value)
    if m:
        a, b = resolve(v, m.group(1), depth + 1), resolve(v, m.group(3), depth + 1)
        return mix(a, float(m.group(2)), b) if a and b else None
    return None


def tone_of(theme: str) -> str:
    v = theme_vars(theme, "dark")
    card = resolve(v, "var(--card)")
    return "light" if (max(card) + min(card)) / 2 / 255 > 0.5 else "dark"


def hexs(rgb) -> str:
    if rgb is None:
        return "?"
    return "#" + "".join(f"{c:02x}" for c in rgb)


CVD = {
    # Status colours from utils/cvd/palettes.ts, for the -text tokens in colourblind mode.
    "dark": {
        "protan": {"--success": "#56b4e9", "--warning": "#f0e442", "--info": "#7badc6"},
        "tritan": {"--success": "#2fd3a6", "--warning": "#f5a623", "--info": "#7badc6"},
    },
    "light": {
        "protan": {"--success": "#084a85", "--warning": "#6b4800", "--info": "#124468"},
        "tritan": {"--success": "#06554a", "--warning": "#5e4800", "--info": "#124468"},
    },
}


def contrast_table(cfg: dict) -> None:
    text_tokens = ["--success-text", "--warning-text", "--info-text"]
    cats = [f"--cat-{h}" for h in cfg["categoricalHues"]]
    print("Minimum contrast against --card, --popover and --background (Windows 95: card and")
    print("popover only; its --background is the teal desktop). Text needs 4.5, UI parts 3.")
    print(
        "theme           tone   ring  "
        + "  ".join(t[2:].ljust(12) for t in text_tokens)
        + "  cat-* lowest      cat-*-text lowest"
    )
    for theme in THEMES:
        tone = tone_of(theme)
        v = theme_vars(theme, tone)
        surfaces = [resolve(v, "var(--card)"), resolve(v, "var(--popover)")]
        if theme != "windows-95":
            surfaces.append(resolve(v, "var(--background)"))
        cells = []
        for t in text_tokens:
            val = resolve(v, f"var({t})")
            worst = min(contrast(val, s) for s in surfaces)
            # Colourblind mode swaps the status colour the token is made from.
            base = t.replace("-text", "")
            for mode in CVD[tone].values():
                vv = dict(v)
                vv[base] = mode[base]
                c = resolve(vv, f"var({t})")
                worst = min(worst, *(contrast(c, s) for s in surfaces))
            cells.append(f"{hexs(val)} {worst:4.2f}")
        cat_worst = min(
            (min(contrast(resolve(v, f"var({c})"), s) for s in surfaces), c[2:]) for c in cats
        )
        # cat-<hue>-text: the category colour, --cat-text-share of it, mixed
        # with the text colour (the Tailwind colour in @theme).
        share = float(v["--cat-text-share"].rstrip("%"))
        fg = resolve(v, "var(--foreground)")
        text_worst = min(
            (min(contrast(mix(resolve(v, f"var({c})"), share, fg), s) for s in surfaces), c[2:])
            for c in cats
        )
        ring = min(contrast(resolve(v, "var(--ring)"), s) for s in surfaces)
        print(
            f"{theme:15} {tone:5} {ring:5.2f}  "
            + "  ".join(cells)
            + f"  {cat_worst[1]:10} {cat_worst[0]:.2f}"
            + f"  {text_worst[1]:10} {text_worst[0]:.2f}"
        )


def default_differences(files: list[Path], cfg: dict, names: set[str]) -> None:
    """Every mapping used, with the colour before and after on the default theme."""
    dark = theme_vars("original", "dark")
    light = theme_vars("light", "light")
    seen: Counter = Counter()
    for path in files:
        _new, changes = rewrite(path.read_bytes().decode("utf-8"), rel(path), cfg, names)
        seen.update(changes)
    if not seen:
        return
    print("Mappings (default theme 'original' / theme 'light'): before -> after")
    for change, n in sorted(seen.items()):
        m = re.match(r"(\w[\w-]*?)-(" + HUES + r")-(\d+) -> \S+?-([\w-]+)$", change)
        if m:
            old = cfg["palette"].get(m.group(2), {}).get(m.group(3))
            token = m.group(4)
        else:
            m = re.match(r"'(#[0-9a-fA-F]+)' -> '(.+)'", change)
            if not m:
                print(f"  {n:3}x {change}")
                continue
            old, token = m.group(1), m.group(2)
        ref = token if token.startswith(("var(", "hsl(")) else f"var(--{token})"
        new_d, new_l = hexs(resolve(dark, ref)), hexs(resolve(light, ref))
        old = hexs(hex_rgb(old)) if old else "?"
        same = "same" if old == new_d else "DIFFERS"
        print(f"  {n:3}x {change:48} {old} -> {new_d} / {new_l}  {same}")


# --- main ------------------------------------------------------------------


def format_files(paths: list[Path]) -> None:
    npx = shutil.which("npx")
    if not npx or not paths:
        return
    subprocess.run(
        [npx, "prettier", "--write", *[p.relative_to(FRONTEND).as_posix() for p in paths]],
        cwd=FRONTEND,
        check=True,
        stdout=subprocess.DEVNULL,
    )


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--stats", action="store_true")
    ap.add_argument("--contrast", action="store_true")
    ap.add_argument("--verbose", action="store_true", help="--check: also list the allowed ones")
    ap.add_argument("--no-format", action="store_true")
    args = ap.parse_args()
    cfg = load_config()
    files = source_files(cfg)
    names = theme_colour_names()
    if args.check:
        return check(files, cfg, args.verbose)
    if args.stats:
        stats(files, cfg)
        default_differences(files, cfg, names)
        return 0
    if args.contrast:
        contrast_table(cfg)
        return 0
    changed = []
    total: Counter = Counter()
    for path in files:
        raw = path.read_bytes().decode("utf-8")
        new, changes = rewrite(raw, rel(path), cfg, names)
        if new != raw:
            changed.append(path)
            total.update(changes)
            if not args.dry_run:
                path.write_bytes(new.encode("utf-8"))
            print(f"  {rel(path)}: {sum(changes.values())}")
    for change, n in sorted(total.items()):
        print(f"  {n:4}x {change}")
    print(
        f"{'Would change' if args.dry_run else 'Changed'} {len(changed)} files, {sum(total.values())} replacements"
    )
    if changed and not args.dry_run and not args.no_format:
        format_files(changed)
    return 0


if __name__ == "__main__":
    sys.exit(main())
