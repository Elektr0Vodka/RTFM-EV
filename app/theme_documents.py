"""The theme file: reading and checking it.

A shared theme comes from a stranger. Everything is rebuilt from typed values (a
colour is six hex digits, a choice is a name from a list, a number is inside a
range), so a stored theme cannot carry CSS, markup or an address. What is not
known is left out; what is known but wrong refuses the whole file.

``frontend/src/lib/themes/parseTheme.ts`` keeps the same rules for files and for
what the server sends; ``tests/fixtures/theme_documents.json`` holds the examples
both must agree on. ``theme_schema.json`` is a copy of the frontend's
``themeSchema.json`` (a test compares them).
"""

import json
import re
import unicodedata
from collections.abc import Callable
from pathlib import Path
from typing import Any

SCHEMA: dict[str, Any] = json.loads(
    Path(__file__).with_name("theme_schema.json").read_text(encoding="utf-8")
)
THEME_BYTES_MAX: int = SCHEMA["limits"]["bytes"]

_TONES = ("light", "dark")
_FONT_ROLES = ("sans", "heading", "mono")
_COLOR_TOKENS = [token for group in SCHEMA["colors"].values() for token in group]
_HEX = re.compile(r"#[0-9a-fA-F]{6}")
# Control, format (text direction, zero width), surrogates, private use, line separators.
_INVISIBLE = {"Cc", "Cf", "Cs", "Co", "Zl", "Zp"}


class ThemeError(ValueError):
    """Why a theme is refused; ``path`` is the field, where there is one."""

    def __init__(self, code: str, path: str = "") -> None:
        super().__init__(f"Not a usable theme: {code}" + (f" at {path}" if path else ""))
        self.code = code
        self.path = path


def _clean(text: str) -> str:
    return "".join(ch for ch in text if unicodedata.category(ch) not in _INVISIBLE).strip()


def _text(limit: int) -> Callable[[Any], str | None]:
    def read(value: Any) -> str | None:
        text = _clean(value) if isinstance(value, str) else None
        return text if text is not None and len(text) <= limit else None

    return read


def _choice(names: list[str]) -> Callable[[Any], str | None]:
    return lambda value: value if isinstance(value, str) and value in names else None


def _integer(limits: list[int]) -> Callable[[Any], int | None]:
    def read(value: Any) -> int | None:
        if isinstance(value, bool) or not isinstance(value, int | float):
            return None
        whole = value == value and abs(value) < 1e9 and value == int(value)
        return int(value) if whole and limits[0] <= value <= limits[1] else None

    return read


def _color(value: Any) -> str | None:
    return value.lower() if isinstance(value, str) and _HEX.fullmatch(value) else None


def _flag(value: Any) -> bool | None:
    return value if isinstance(value, bool) else None


def _object(value: Any) -> dict[str, Any] | None:
    return value if isinstance(value, dict) else None


def _get(fields: dict[str, Any], path: str, key: str, read: Callable[[Any], Any]) -> Any:
    """The checked value of ``key``, or None when it is not there."""
    if key not in fields:
        return None
    value = read(fields[key])
    if value is None:
        raise ThemeError("bad-value", f"{path}.{key}" if path else key)
    return value


def _part(
    fields: dict[str, Any], path: str, key: str, reads: dict[str, Callable[[Any], Any]]
) -> dict[str, Any]:
    """The object at ``key`` with only the known fields that are set."""
    inner = _get(fields, path, key, _object) or {}
    inner_path = f"{path}.{key}" if path else key
    found = {name: _get(inner, inner_path, name, read) for name, read in reads.items()}
    return {name: value for name, value in found.items() if value is not None}


def check_theme(value: Any) -> dict[str, Any]:
    """The theme in ``value``, rebuilt from checked values. Raises ``ThemeError``."""
    if not isinstance(value, dict) or value.get("format") != SCHEMA["format"]:
        raise ThemeError("not-a-theme")
    version = _integer([1, 10**9 - 1])(value.get("version"))
    if version is None:
        raise ThemeError("bad-value", "version")
    if version > SCHEMA["version"]:
        raise ThemeError("newer-version")

    limits, shape = SCHEMA["limits"], SCHEMA["shape"]
    theme: dict[str, Any] = {"format": SCHEMA["format"], "version": SCHEMA["version"]}
    name = _get(value, "", "name", _text(limits["name"]))
    if not name:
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
        base = _get(fields, path, "base", _choice(SCHEMA["bases"]))
        if base is None:
            raise ThemeError("bad-value", f"{path}.base")
        colors = _part(fields, path, "colors", dict.fromkeys(_COLOR_TOKENS, _color))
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
    return theme


def parse_theme(raw: bytes) -> dict[str, Any]:
    """Read the bytes of a theme file. The size is checked before anything is parsed."""
    if len(raw) > THEME_BYTES_MAX:
        raise ThemeError("too-large")
    try:
        value = json.loads(raw.decode("utf-8"))
    except (ValueError, RecursionError) as exc:
        raise ThemeError("not-json") from exc
    return check_theme(value)
