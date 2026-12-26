"""The cockpit file: reading and checking it.

A shared cockpit comes from a stranger. Everything is rebuilt from typed values
(a colour is six hex digits, a choice is a name from a list, a number is inside
a range, a text is short and has no invisible characters), so a stored cockpit
cannot carry markup, a script or an address, and nothing in it can make a
browser ask another host for anything. A cockpit holds a layout and a look; it
never holds a message, a node name or a position.

What is not known is left out: a field of a newer app, and an instrument or a
trinket this version does not have (its place stays empty). What is known but
wrong refuses the whole file.

``frontend/src/cockpit/setup/parseCockpit.ts`` keeps the same rules for files
and for what the server sends; ``tests/fixtures/cockpit_documents.json`` holds
the examples both must agree on. ``cockpit_schema.json`` is a copy of the
frontend's ``cockpitSchema.json`` (a test compares them).
"""

import json
import re
import unicodedata
from pathlib import Path
from typing import Any

SCHEMA: dict[str, Any] = json.loads(
    Path(__file__).with_name("cockpit_schema.json").read_text(encoding="utf-8")
)
LIMITS: dict[str, int] = SCHEMA["limits"]
COCKPIT_BYTES_MAX: int = LIMITS["bytes"]

_HEX = re.compile(r"#[0-9a-fA-F]{6}")
_ID = re.compile(SCHEMA["id"])
# Control, format (text direction, zero width), surrogates, private use, line separators.
_INVISIBLE = {"Cc", "Cf", "Cs", "Co", "Zl", "Zp"}


class CockpitError(ValueError):
    """Why a cockpit is refused; ``path`` is the field, where there is one."""

    def __init__(self, code: str, path: str = "") -> None:
        super().__init__(f"Not a usable cockpit: {code}" + (f" at {path}" if path else ""))
        self.code = code
        self.path = path


def _bad(path: str) -> CockpitError:
    return CockpitError("bad-value", path)


def _clean(text: str) -> str:
    return "".join(ch for ch in text if unicodedata.category(ch) not in _INVISIBLE).strip()


def _text(fields: dict[str, Any], path: str, key: str, limit: int) -> str | None:
    """A short text without invisible characters, or None when it is not there."""
    if key not in fields:
        return None
    value = fields[key]
    if not isinstance(value, str):
        raise _bad(f"{path}{key}")
    text = _clean(value)
    if len(text) > limit:
        raise _bad(f"{path}{key}")
    return text


def _choice(fields: dict[str, Any], path: str, key: str, names: list[str]) -> str | None:
    if key not in fields:
        return None
    value = fields[key]
    if not isinstance(value, str) or value not in names:
        raise _bad(f"{path}{key}")
    return value


def _integer(fields: dict[str, Any], path: str, key: str, limits: list[int]) -> int | None:
    if key not in fields:
        return None
    value = fields[key]
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise _bad(f"{path}{key}")
    whole = value == value and abs(value) < 1e9 and value == int(value)
    if not whole or not limits[0] <= value <= limits[1]:
        raise _bad(f"{path}{key}")
    return int(value)


def _object(fields: dict[str, Any], path: str, key: str) -> dict[str, Any] | None:
    if key not in fields:
        return None
    value = fields[key]
    if not isinstance(value, dict):
        raise _bad(f"{path}{key}")
    return value


def _ids(value: Any, path: str, listed: int) -> list[str]:
    """A list of names as a file may hold them: each one shaped like a name."""
    if not isinstance(value, list) or len(value) > listed:
        raise _bad(path)
    for index, entry in enumerate(value):
        if not isinstance(entry, str) or not _ID.fullmatch(entry):
            raise _bad(f"{path}.{index}")
    return value


def _slot(fields: dict[str, Any], path: str) -> dict[str, Any]:
    if "instruments" not in fields:
        raise _bad(f"{path}instruments")
    listed = _ids(fields["instruments"], f"{path}instruments", LIMITS["listed"])
    # The ones this version has, each once, in the file's order. An unknown one leaves its place empty.
    known: list[str] = []
    for name in listed:
        if name in SCHEMA["instruments"] and name not in known:
            known.append(name)
    slot: dict[str, Any] = {"instruments": known[: LIMITS["perSlot"]]}
    turn = _integer(fields, path, "turnSeconds", SCHEMA["turnSeconds"])
    if turn is not None:
        slot["turnSeconds"] = turn
    text = _text(fields, path, "text", LIMITS["text"])
    if text:
        slot["text"] = text
    return slot


def _trinket(fields: Any, path: str) -> dict[str, Any] | None:
    """One trinket, or None for a kind or a zone this version does not have."""
    if not isinstance(fields, dict):
        raise _bad(path.rstrip("."))
    for key in ("kind", "zone"):
        value = fields.get(key)
        if not isinstance(value, str) or not _ID.fullmatch(value):
            raise _bad(f"{path}{key}")
    place = _integer(fields, path, "x", SCHEMA["place"])
    text = _text(fields, path, "text", LIMITS["note"])
    if fields["kind"] not in SCHEMA["trinkets"] or fields["zone"] not in SCHEMA["zones"]:
        return None
    trinket: dict[str, Any] = {"kind": fields["kind"], "zone": fields["zone"]}
    if place is not None:
        trinket["x"] = place
    if text:
        trinket["text"] = text
    return trinket


def check_cockpit(value: Any) -> dict[str, Any]:
    """The cockpit in ``value``, rebuilt from checked values. Raises ``CockpitError``."""
    if not isinstance(value, dict) or value.get("format") != SCHEMA["format"]:
        raise CockpitError("not-a-cockpit")
    version = value.get("version")
    if (
        isinstance(version, bool)
        or not isinstance(version, int | float)
        or version != version
        or version != int(version)
        or not 1 <= version < 10**9
    ):
        raise _bad("version")
    if version > SCHEMA["version"]:
        raise CockpitError("newer-version")

    cockpit: dict[str, Any] = {"format": SCHEMA["format"], "version": SCHEMA["version"]}
    name = _text(value, "", "name", LIMITS["name"])
    if not name:
        raise _bad("name")
    cockpit["name"] = name
    for key in ("author", "description"):
        if text := _text(value, "", key, LIMITS[key]):
            cockpit[key] = text

    if hull := _choice(value, "", "hull", SCHEMA["hulls"]):
        cockpit["hull"] = hull

    slots = _object(value, "", "slots")
    if slots is not None:
        cockpit["slots"] = {
            name: _slot(fields, f"slots.{name}.")
            for name in SCHEMA["slots"]
            if (fields := _object(slots, "slots.", name)) is not None
        }

    colors = _object(value, "", "colors")
    if colors is not None:
        found: dict[str, str] = {}
        for token in SCHEMA["colors"]:
            if token not in colors:
                continue
            color = colors[token]
            if not isinstance(color, str) or not _HEX.fullmatch(color):
                raise _bad(f"colors.{token}")
            found[token] = color.lower()
        cockpit["colors"] = found

    warp = _object(value, "", "warp")
    if warp is not None:
        part: dict[str, Any] = {}
        if style := _choice(warp, "warp.", "style", SCHEMA["warp"]["styles"]):
            part["style"] = style
        intensity = _integer(warp, "warp.", "intensity", SCHEMA["warp"]["intensity"])
        if intensity is not None:
            part["intensity"] = intensity
        if part:
            cockpit["warp"] = part

    if "trinkets" in value:
        listed = value["trinkets"]
        if not isinstance(listed, list) or len(listed) > LIMITS["trinketsListed"]:
            raise _bad("trinkets")
        kept = [
            trinket
            for index, entry in enumerate(listed)
            if (trinket := _trinket(entry, f"trinkets.{index}.")) is not None
        ]
        cockpit["trinkets"] = kept[: LIMITS["trinkets"]]
    return cockpit


def parse_cockpit(raw: bytes) -> dict[str, Any]:
    """Read the bytes of a cockpit file. The size is checked before anything is parsed."""
    if len(raw) > COCKPIT_BYTES_MAX:
        raise CockpitError("too-large")
    try:
        value = json.loads(raw.decode("utf-8"))
    except (ValueError, RecursionError) as exc:
        raise CockpitError("not-json") from exc
    return check_cockpit(value)
