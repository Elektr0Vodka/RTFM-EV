"""The theme file: reading and checking it.

A shared theme comes from a stranger. Everything is rebuilt from typed values (a
colour is six hex digits, a choice is a name from a list, a number is inside a
range), so a stored theme cannot carry CSS, markup or an address. What is not
known is left out, a key as well as the name of a font or a number outside its
range: a newer app may write more. What is of the wrong kind refuses the whole file.

``frontend/src/lib/themes/parseTheme.ts`` keeps the same rules for files and for
what the server sends; ``tests/fixtures/theme_documents.json`` holds the examples
both must agree on. ``theme_schema.json`` is a copy of the frontend's
``themeSchema.json`` (a test compares them).
"""

import json
import math
import re
import unicodedata
from collections.abc import Callable
from pathlib import Path
from typing import Any

from app.mesh_names import name_key, shown_name

SCHEMA: dict[str, Any] = json.loads(
    Path(__file__).with_name("theme_schema.json").read_text(encoding="utf-8")
)
THEME_BYTES_MAX: int = SCHEMA["limits"]["bytes"]

_TONES = ("light", "dark")
_FONT_ROLES = ("sans", "heading", "mono")
_COLOR_TOKENS = [token for group in SCHEMA["colors"].values() for token in group]
_HEX = re.compile(r"#[0-9a-fA-F]{6}")
# How a name in the format looks; one that is not known is from a newer app.
_NAME = re.compile(r"[a-z0-9-]{1,40}")
_LEFT_OUT = object()
_RESERVED = {name.lower() for name in SCHEMA["reservedNames"]}
# More accents on one letter than any language has: they run over other text.
_ACCENTS_MAX = 3
# The largest whole number that a browser reads as exactly that one.
_WHOLE_MAX = 2**53 - 1


class ThemeError(ValueError):
    """Why a theme is refused; ``path`` is the field, where there is one."""

    def __init__(self, code: str, path: str = "") -> None:
        super().__init__(f"Not a usable theme: {code}" + (f" at {path}" if path else ""))
        self.code = code
        self.path = path


def _is_accent(ch: str) -> bool:
    return unicodedata.category(ch).startswith("M")


def _is_visible(ch: str) -> bool:
    """Something to see: no space, no loose accent.

    Nor a character this Python does not know yet: a browser may know that it is
    an accent.
    """
    return not (ch.isspace() or _is_accent(ch) or unicodedata.category(ch) == "Cn")


def _clean(text: str) -> str:
    """Text of a stranger as a person reads it: nothing hidden, nothing piled up."""
    # A line break or a tab is no character to see, but it keeps words apart.
    text = re.sub(r"[\t-\r\x85]", " ", text)
    # Lone surrogates and private use: nothing says how they look.
    known = "".join(ch for ch in text if unicodedata.category(ch) not in ("Cs", "Co"))
    kept: list[str] = []
    accents = 0
    for ch in shown_name(known):
        accents = accents + 1 if _is_accent(ch) else 0
        if accents <= _ACCENTS_MAX:
            kept.append(ch)
    return "".join(kept)


def _text(limit: int) -> Callable[[Any], str | None]:
    def read(value: Any) -> str | None:
        text = _clean(value) if isinstance(value, str) else None
        return text if text is not None and len(text) <= limit else None

    return read


def _choice(names: list[str]) -> Callable[[Any], Any]:
    def read(value: Any) -> Any:
        if not isinstance(value, str) or not _NAME.fullmatch(value):
            return None
        return value if value in names else _LEFT_OUT

    return read


def _whole(value: Any) -> int | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    if isinstance(value, float) and not value.is_integer():
        return None
    return int(value) if abs(value) <= _WHOLE_MAX else None


def _integer(limits: list[int]) -> Callable[[Any], Any]:
    def read(value: Any) -> Any:
        whole = _whole(value)
        if whole is None or limits[0] <= whole <= limits[1]:
            return whole
        return _LEFT_OUT

    return read


def _color(value: Any) -> str | None:
    return value.lower() if isinstance(value, str) and _HEX.fullmatch(value) else None


def _flag(value: Any) -> bool | None:
    return value if isinstance(value, bool) else None


def _object(value: Any) -> dict[str, Any] | None:
    return value if isinstance(value, dict) else None


def _get(fields: dict[str, Any], path: str, key: str, read: Callable[[Any], Any]) -> Any:
    """The checked value of ``key``, or None when it is not there or left out."""
    if key not in fields:
        return None
    value = read(fields[key])
    if value is None:
        raise ThemeError("bad-value", f"{path}.{key}" if path else key)
    return None if value is _LEFT_OUT else value


def _part(
    fields: dict[str, Any], path: str, key: str, reads: dict[str, Callable[[Any], Any]]
) -> dict[str, Any]:
    """The object at ``key`` with only the known fields that are set."""
    inner = _get(fields, path, key, _object) or {}
    inner_path = f"{path}.{key}" if path else key
    found = {name: _get(inner, inner_path, name, read) for name, read in reads.items()}
    return {name: value for name, value in found.items() if value is not None}


def _fallback_base(background: str | None, tone: str) -> str:
    """The base for a version whose own is not known here.

    A light or a dark one, by the page colour in the file: colours it does not set
    would be the wrong kind else.
    """
    if background:
        parts = [int(background[at : at + 2], 16) for at in (1, 3, 5)]
        tone = "light" if max(parts) + min(parts) >= 255 else "dark"
    return SCHEMA["fallbackBases"][tone]


def _lowest_version(theme: dict[str, Any]) -> int:
    """The lowest version of the format that has everything in this theme."""
    names = [
        f"{part}.{key}" for part in ("fonts", "shape", "effects") for key in theme.get(part, {})
    ]
    for version in theme["variants"].values():
        names += [f"colors.{token}" for token in version["colors"]]
    return max([1, *(SCHEMA["newIn"].get(name, 1) for name in names)])


def check_theme(value: Any) -> dict[str, Any]:
    """The theme in ``value``, rebuilt from checked values. Raises ``ThemeError``."""
    if not isinstance(value, dict) or value.get("format") != SCHEMA["format"]:
        raise ThemeError("not-a-theme")
    version = _whole(value.get("version"))
    if version is None or version < 1:
        raise ThemeError("bad-value", "version")
    if version > SCHEMA["version"]:
        raise ThemeError("newer-version")

    limits, shape = SCHEMA["limits"], SCHEMA["shape"]
    theme: dict[str, Any] = {"format": SCHEMA["format"], "version": 1}
    name = _get(value, "", "name", _text(limits["name"]))
    if not name or not any(_is_visible(ch) for ch in name):
        raise ThemeError("bad-value", "name")
    theme["name"] = name
    for key in ("author", "description"):
        if text := _get(value, "", key, _text(limits[key])):
            theme[key] = text

    versions = _get(value, "", "variants", _object) or {}
    variants: dict[str, Any] = {}
    for tone in _TONES:
        fields = _get(versions, "variants", tone, _object)
        if fields is None:
            continue
        path = f"variants.{tone}"
        if "base" not in fields:
            raise ThemeError("bad-value", f"{path}.base")
        base = _get(fields, path, "base", _choice(SCHEMA["bases"]))
        colors = _part(fields, path, "colors", dict.fromkeys(_COLOR_TOKENS, _color))
        base = base or _fallback_base(colors.get("background"), tone)
        variants[tone] = {"base": base, "colors": colors}
    if not variants:
        raise ThemeError("no-version", "variants")
    theme["variants"] = variants

    parts: dict[str, dict[str, Callable[[Any], Any]]] = {
        "fonts": dict.fromkeys(_FONT_ROLES, _choice(SCHEMA["fonts"])),
        "shape": {
            "radius": _integer(shape["radius"]),
            "borderWidth": _integer(shape["borderWidth"]),
            "borderStyle": _choice(shape["borderStyle"]),
            "shadow": _choice(shape["shadow"]),
        },
        "effects": dict.fromkeys(SCHEMA["effects"], _flag),
    }
    for key, reads in parts.items():
        if part := _part(value, "", key, reads):
            theme[key] = part
    theme["version"] = _lowest_version(theme)
    return theme


def _nesting(text: str) -> int:
    """How deep the lists and objects of a JSON text go, without reading it as JSON."""
    depth = deepest = 0
    in_text = escaped = False
    for ch in text:
        if in_text:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_text = False
        elif ch == '"':
            in_text = True
        elif ch in "[{":
            depth += 1
            deepest = max(deepest, depth)
        elif ch in "]}":
            depth -= 1
    return deepest


def _no_constant(name: str) -> Any:
    """NaN and Infinity are not JSON; a browser does not read them."""
    raise ValueError(f"{name} is not JSON")


def _digits(text: str) -> int | float:
    """A whole number of any length. Python refuses to read very long ones."""
    return int(text) if len(text) <= 300 else math.inf


def parse_theme(raw: bytes) -> dict[str, Any]:
    """Read the bytes of a theme file. Size and nesting are checked before it is parsed."""
    if len(raw) > THEME_BYTES_MAX:
        raise ThemeError("too-large")
    try:
        text = raw.decode("utf-8")
    except ValueError as exc:
        raise ThemeError("not-json") from exc
    if _nesting(text) > SCHEMA["limits"]["depth"]:
        raise ThemeError("too-deep")
    try:
        value = json.loads(text, parse_constant=_no_constant, parse_int=_digits)
    except (ValueError, RecursionError) as exc:
        raise ThemeError("not-json") from exc
    theme = check_theme(value)
    # Only at the door: a theme that is stored stays when a later version of the
    # app has a built-in theme with its name.
    if name_key(theme["name"]).lower() in _RESERVED:
        raise ThemeError("reserved-name", "name")
    return theme
