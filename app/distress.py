"""Distress alerts: recognise emergency messages in received text.

Pure module, no I/O. Three formats, written from their specs (not ported):

- MECP 1.4.1 (mesh-client, meshcore-companion, mecp.radio):
  ``MECP/<severity>/<codes> [freetext]``. Severity 0 MAYDAY, 1 URGENT,
  2 SAFETY, 3 ROUTINE. Codes are ``[A-Z][0-9]{2}`` separated by single spaces.
  At most 200 UTF-8 bytes. One trailing CR/LF is allowed, any other line
  break rejects the message. ``D01`` / ``D02`` mark a drill. Only MAYDAY and
  URGENT that are not drills raise an alarm.
- FieldMesh: ``!SOS <lat>,<lon> bat<n>%`` or ``!SOS no GPS bat<n>%``. It is an
  alarm only in a channel whose name contains "sos" (case-insensitive); in any
  other conversation it is a normal message.
- Keyword (MCLite style): the text starts with the keyword (case-insensitive),
  optionally followed by `` @ <lat>,<lon>``. Off unless the user turns it on.

``classify`` returns None when the text is none of these (or the matching
detector is switched off).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

DistressKind = Literal["mecp", "fieldmesh", "keyword"]

MECP_MAX_BYTES = 200
MECP_DRILL_CODES = frozenset({"D01", "D02"})
MECP_SEVERITY_NAMES = {0: "MAYDAY", 1: "URGENT", 2: "SAFETY", 3: "ROUTINE"}
MECP_ALARM_MAX_SEVERITY = 1

DEFAULT_KEYWORD = "SOS"

_MECP_RE = re.compile(r"MECP/([0-3])/([A-Z][0-9]{2}(?: [A-Z][0-9]{2})*)(?: (.+))?")
_FIELDMESH_RE = re.compile(
    r"!SOS (?:(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)|no GPS) bat(\d{1,3})%", re.IGNORECASE
)
_FIELDMESH_LEAD = re.compile(r"!SOS(?:\s|$)", re.IGNORECASE)
_COORD_RE = re.compile(r"(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)")
_KEYWORD_POSITION_RE = re.compile(r"@\s*(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)")


@dataclass(frozen=True)
class DistressSettings:
    """Which detectors run. Mirrors the stored ``distress_alerts`` JSON."""

    mecp: bool = True
    fieldmesh: bool = True
    keyword: bool = False
    keyword_text: str = DEFAULT_KEYWORD


@dataclass(frozen=True)
class DistressInfo:
    kind: DistressKind
    alarm: bool
    severity: int | None = None
    codes: tuple[str, ...] = ()
    drill: bool = False
    lat: float | None = None
    lon: float | None = None
    battery: int | None = None


def _position(lat_s: str | None, lon_s: str | None) -> tuple[float | None, float | None]:
    """A plausible position, or (None, None). 0,0 is a missing fix, not a place."""
    if lat_s is None or lon_s is None:
        return None, None
    try:
        lat, lon = float(lat_s), float(lon_s)
    except ValueError:
        return None, None
    if not (-90 <= lat <= 90 and -180 <= lon <= 180) or (lat == 0 and lon == 0):
        return None, None
    return lat, lon


def _strip_one_line_end(text: str) -> str:
    if text.endswith("\r\n"):
        return text[:-2]
    if text.endswith(("\n", "\r")):
        return text[:-1]
    return text


def parse_mecp(text: str) -> DistressInfo | None:
    """Strict MECP parse; None when the text is not a valid MECP message."""
    if len(text.encode("utf-8")) > MECP_MAX_BYTES:
        return None
    body = _strip_one_line_end(text)
    if "\n" in body or "\r" in body:
        return None
    match = _MECP_RE.fullmatch(body)
    if not match:
        return None
    severity = int(match.group(1))
    codes = tuple(match.group(2).split(" "))
    drill = any(code in MECP_DRILL_CODES for code in codes)
    lat = lon = None
    freetext = match.group(3)
    if freetext:
        coord = _COORD_RE.search(freetext)
        if coord:
            lat, lon = _position(coord.group(1), coord.group(2))
    return DistressInfo(
        kind="mecp",
        alarm=severity <= MECP_ALARM_MAX_SEVERITY and not drill,
        severity=severity,
        codes=codes,
        drill=drill,
        lat=lat,
        lon=lon,
    )


def is_sos_channel(channel_name: str | None) -> bool:
    """FieldMesh rule: the channel name contains "sos", any case."""
    return bool(channel_name) and "sos" in (channel_name or "").lower()


def parse_fieldmesh(text: str) -> DistressInfo | None:
    """A text that starts with ``!SOS``; position and battery when the form matches.

    The FieldMesh format is known from its README only, so a ``!SOS`` whose
    tail differs still counts (missing an SOS is worse than a bare alert).
    """
    body = _strip_one_line_end(text)
    if not _FIELDMESH_LEAD.match(body):
        return None
    lat = lon = None
    battery = None
    match = _FIELDMESH_RE.fullmatch(body)
    if match:
        lat, lon = _position(match.group(1), match.group(2))
        pct = int(match.group(3))
        battery = pct if 0 <= pct <= 100 else None
    return DistressInfo(kind="fieldmesh", alarm=True, lat=lat, lon=lon, battery=battery)


def parse_keyword(text: str, keyword: str) -> DistressInfo | None:
    """MCLite rule: the text starts with the keyword, ignoring case."""
    keyword = keyword.strip()
    if not keyword or not text.lower().startswith(keyword.lower()):
        return None
    lat = lon = None
    position = _KEYWORD_POSITION_RE.search(text[len(keyword) :])
    if position:
        lat, lon = _position(position.group(1), position.group(2))
    return DistressInfo(kind="keyword", alarm=True, lat=lat, lon=lon)


def classify(
    text: str,
    *,
    msg_type: str,
    channel_name: str | None,
    settings: DistressSettings,
) -> DistressInfo | None:
    """Classify a received message body (channel rows without their ``Sender: `` prefix).

    MECP first (its form is the strictest), then FieldMesh (channels with
    "sos" in the name only), then the keyword.
    """
    if not text:
        return None
    if settings.mecp:
        info = parse_mecp(text)
        if info:
            return info
    if settings.fieldmesh and msg_type == "CHAN" and is_sos_channel(channel_name):
        info = parse_fieldmesh(text)
        if info:
            return info
    if settings.keyword:
        return parse_keyword(text, settings.keyword_text)
    return None


def headline(info: DistressInfo) -> str:
    """Short English title for push notifications: "MAYDAY: M01 P02", "SOS"."""
    if info.kind == "mecp" and info.severity is not None:
        name = MECP_SEVERITY_NAMES.get(info.severity, "MECP")
        if info.drill:
            name = f"{name} (drill)"
        return f"{name}: {' '.join(info.codes)}" if info.codes else name
    return "SOS"
