"""The cockpit file: reading and checking it.

A shared cockpit comes from a stranger. Everything is rebuilt from typed values
(a colour is six hex digits, a choice is a name from a list, a number is a whole
one inside a range, a text is short and reads as what it shows), so a stored
cockpit cannot carry markup, a script or an address, and nothing in it can make
a browser ask another host for anything. A cockpit holds a layout and a look; it
never holds a message, a node name or a position.

What is not known is left out, a key as well as the name of a hull, a warp
style, an instrument or a trinket, and a number outside its range: a newer app
may write more, and the place it had stays as the app starts with it (or
empty). What is of the wrong kind refuses the whole file. The rules are written
out in the schema's ``_comment``.

``frontend/src/cockpit/setup/parseCockpit.ts`` keeps the same rules for files
and for what the server sends; ``tests/fixtures/cockpit_documents.json`` holds
the examples both must agree on. ``cockpit_schema.json`` is a copy of the
frontend's ``cockpitSchema.json`` (a test compares them).
"""

import json
import math
import re
import unicodedata
from pathlib import Path
from typing import Any

from app.mesh_names import shown_name

SCHEMA: dict[str, Any] = json.loads(
    Path(__file__).with_name("cockpit_schema.json").read_text(encoding="utf-8")
)
LIMITS: dict[str, int] = SCHEMA["limits"]
COCKPIT_BYTES_MAX: int = LIMITS["bytes"]

_HEX = re.compile(r"#[0-9a-fA-F]{6}")
# How a name in the format looks; one that is not known is from a newer app.
_ID = re.compile(SCHEMA["id"])
_BREAKS = re.compile(r"[\t\n\v\f\r]")
# More accents on one letter than any language has: they run over other text.
_ACCENTS_MAX = 3
# A whole number a browser can hold as such; a larger one reads as "not a whole number" there.
_WHOLE_MAX = 2**53 - 1


class CockpitError(ValueError):
    """Why a cockpit is refused; ``path`` is the field, where there is one."""

    def __init__(self, code: str, path: str = "") -> None:
        super().__init__(f"Not a usable cockpit: {code}" + (f" at {path}" if path else ""))
        self.code = code
        self.path = path


def _bad(path: str) -> CockpitError:
    return CockpitError("bad-value", path)


def clean_text(text: str) -> str:
    """Text of a stranger as a person reads it: nothing hidden, nothing piled up."""
    # A tab or a line break is a space to whoever typed it; the rest of the
    # control characters go with what cannot be seen.
    spaced = _BREAKS.sub(" ", text)
    # Lone surrogates and private use: nothing says how they look.
    known = "".join(ch for ch in spaced if unicodedata.category(ch) not in ("Cs", "Co"))
    kept: list[str] = []
    accents = 0
    for ch in shown_name(known):
        accents = accents + 1 if unicodedata.category(ch).startswith("M") else 0
        if accents <= _ACCENTS_MAX:
            kept.append(ch)
    return "".join(kept)


def _visible(text: str) -> bool:
    """Something to see: more than spaces and loose accents.

    A character Unicode has not given a category here does not count: a newer
    table (the browser's) may know it as an accent, and both sides must agree.
    """
    return any(
        not ch.isspace() and unicodedata.category(ch)[0] != "M" and unicodedata.category(ch) != "Cn"
        for ch in text
    )


def _text(fields: dict[str, Any], path: str, key: str, limit: int) -> str | None:
    """A short text that shows something, or None when there is none."""
    if key not in fields:
        return None
    value = fields[key]
    if not isinstance(value, str):
        raise _bad(f"{path}{key}")
    text = clean_text(value)
    if len(text) > limit:
        raise _bad(f"{path}{key}")
    return text if _visible(text) else None


def _choice(fields: dict[str, Any], path: str, key: str, names: list[str]) -> str | None:
    """A name of the list; None when it is not there, or is a name this version does not have."""
    if key not in fields:
        return None
    value = fields[key]
    if not isinstance(value, str) or not _ID.fullmatch(value):
        raise _bad(f"{path}{key}")
    return value if value in names else None


def _whole(value: Any) -> int | None:
    """``value`` as a whole number, or None when it is not one."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    if isinstance(value, float) and not (math.isfinite(value) and value.is_integer()):
        return None
    return int(value) if abs(value) <= _WHOLE_MAX else None


def _integer(fields: dict[str, Any], path: str, key: str, limits: list[int]) -> int | None:
    """A whole number in its range; None when it is not there, or is outside the range."""
    if key not in fields:
        return None
    whole = _whole(fields[key])
    if whole is None:
        raise _bad(f"{path}{key}")
    return whole if limits[0] <= whole <= limits[1] else None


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
    # A kind of a newer app may come with fields this version cannot judge: nothing of it is read.
    if fields["kind"] not in SCHEMA["trinkets"] or fields["zone"] not in SCHEMA["zones"]:
        return None
    trinket: dict[str, Any] = {"kind": fields["kind"], "zone": fields["zone"]}
    place = _integer(fields, path, "x", SCHEMA["place"])
    if place is not None:
        trinket["x"] = place
    text = _text(fields, path, "text", LIMITS["note"])
    if text:
        trinket["text"] = text
    return trinket


def lowest_version(cockpit: dict[str, Any]) -> int:
    """The lowest version of the format that has everything in this cockpit."""
    names: list[str] = []
    if "hull" in cockpit:
        names.append(f"hull.{cockpit['hull']}")
    for slot in cockpit.get("slots", {}).values():
        names += [f"instruments.{name}" for name in slot["instruments"]]
    names += [f"colors.{token}" for token in cockpit.get("colors", {})]
    if "style" in cockpit.get("warp", {}):
        names.append(f"warp.{cockpit['warp']['style']}")
    for trinket in cockpit.get("trinkets", []):
        names += [f"trinkets.{trinket['kind']}", f"zones.{trinket['zone']}"]
    return max([1, *(SCHEMA["newIn"].get(name, 1) for name in names)])


def check_cockpit(value: Any) -> dict[str, Any]:
    """The cockpit in ``value``, rebuilt from checked values. Raises ``CockpitError``."""
    if not isinstance(value, dict) or value.get("format") != SCHEMA["format"]:
        raise CockpitError("not-a-cockpit")
    version = _whole(value.get("version"))
    if version is None or version < 1:
        raise _bad("version")
    if version > SCHEMA["version"]:
        raise CockpitError("newer-version")

    name = _text(value, "", "name", LIMITS["name"])
    if not name:
        raise _bad("name")
    cockpit: dict[str, Any] = {"format": SCHEMA["format"], "version": 1, "name": name}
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
    cockpit["version"] = lowest_version(cockpit)
    return cockpit


def nesting(text: str) -> int:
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
    raise ValueError(f"{name} is not a number of a cockpit file")


def _number(digits: str) -> int | float:
    # A number too long to be a whole one anywhere: it reads as "not a whole number".
    return int(digits) if len(digits) <= 400 else math.inf


def parse_cockpit(raw: bytes) -> dict[str, Any]:
    """Read the bytes of a cockpit file. Size and nesting are checked before anything is parsed."""
    if len(raw) > COCKPIT_BYTES_MAX:
        raise CockpitError("too-large")
    try:
        text = raw.decode("utf-8")
    except ValueError as exc:
        raise CockpitError("not-json") from exc
    if nesting(text) > LIMITS["depth"]:
        raise CockpitError("too-deep")
    try:
        # NaN and Infinity are not JSON, and a browser does not read them.
        value = json.loads(text, parse_constant=_no_constant, parse_int=_number)
    except (ValueError, RecursionError) as exc:
        raise CockpitError("not-json") from exc
    return check_cockpit(value)
