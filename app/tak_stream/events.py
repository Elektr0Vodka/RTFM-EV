"""Build Cursor-on-Target ``<event>`` XML for the TAK Stream.

One newline-terminated event per map item, in the form ATAK / WinTAK accept on a
plain TCP "network input". Pure functions; ``None`` means "do not send" (no
position, or already stale).
"""

import hashlib
import math
import re
import xml.etree.ElementTree as ET
from datetime import UTC, datetime

from app.atak_payloads import MAX_STALE_AHEAD_S
from app.contact_location import shown_latlon
from app.models import (
    CONTACT_TYPE_REPEATER,
    CONTACT_TYPE_ROOM,
    CONTACT_TYPE_SENSOR,
    Contact,
    TeamBeaconPoint,
    TrackerObject,
    TrackerPosition,
)

NODE_STALE_S = 3600
TRACKER_STALE_S = 900
# CoT "unknown" for height and circular / linear error.
_UNKNOWN = "9999999.0"
# Characters XML 1.0 does not allow; mesh-supplied names can carry them.
_XML_ILLEGAL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")

_NODE_TYPES = {
    CONTACT_TYPE_REPEATER: "a-f-G-I-U-T",  # ground installation, telecom
    CONTACT_TYPE_ROOM: "a-f-G-I-U-T",
    CONTACT_TYPE_SENSOR: "a-f-G-E-S",  # ground equipment, sensor
}
_PERSON_TYPE = "a-f-G-U-C"  # friendly ground unit
_UNKNOWN_TYPE = "a-u-G"  # unknown ground item

# Every uid this stream makes up itself starts with this, and only those do.
_OWN_UID_PREFIX = "RTFM-EV-"
_MAX_UID_LENGTH = 128
# A CoT type as ATAK writes them: "a-f-G-U-C", "b-m-p-s-m", "u-d-f".
_COT_TYPE = re.compile(r"[A-Za-z][A-Za-z0-9_]*(?:-[A-Za-z0-9_]+){0,15}")
_MAX_TYPE_LENGTH = 64


# Times are written within these: 1970 to the last second of 9999 (UTC).
_MAX_EPOCH = 253402300799


def _stamp(epoch: int) -> str:
    epoch = min(max(int(epoch), 0), _MAX_EPOCH)
    return datetime.fromtimestamp(epoch, UTC).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def _finite(value: float | None) -> float:
    return float(value) if value is not None and math.isfinite(value) else 0.0


def _clean(text: str) -> str:
    return _XML_ILLEGAL.sub("", text)


def cot_event_xml(
    uid: str,
    cot_type: str,
    lat: float,
    lon: float,
    callsign: str,
    time_s: int,
    stale_s: int,
    team: str | None = None,
    speed_mps: float | None = None,
    course_deg: float | None = None,
    remarks: str | None = None,
) -> bytes:
    uid, cot_type, callsign = _clean(uid), _clean(cot_type), _clean(callsign)
    team = _clean(team) if team else team
    remarks = _clean(remarks) if remarks else remarks
    event = ET.Element(
        "event",
        {
            "version": "2.0",
            "uid": uid,
            "type": cot_type,
            "how": "m-g",
            "time": _stamp(time_s),
            "start": _stamp(time_s),
            "stale": _stamp(stale_s),
        },
    )
    ET.SubElement(
        event,
        "point",
        {
            "lat": repr(float(lat)),
            "lon": repr(float(lon)),
            "hae": _UNKNOWN,
            "ce": _UNKNOWN,
            "le": _UNKNOWN,
        },
    )
    detail = ET.SubElement(event, "detail")
    ET.SubElement(detail, "contact", {"callsign": callsign})
    if team:
        ET.SubElement(detail, "__group", {"name": team, "role": "Team Member"})
    if speed_mps is not None or course_deg is not None:
        ET.SubElement(
            detail,
            "track",
            {"speed": repr(_finite(speed_mps)), "course": repr(_finite(course_deg))},
        )
    if remarks:
        ET.SubElement(detail, "remarks").text = remarks
    return ET.tostring(event, encoding="utf-8", xml_declaration=False) + b"\n"


def _plain(text: str) -> bool:
    """Not empty, no white space but the plain space, none of it at an end."""
    return bool(text) and text == text.strip() and not any(c.isspace() and c != " " for c in text)


def _sender_uid(uid: str | None) -> str | None:
    """A uid that came over the mesh when it can go out as it is, else None.

    A plain space is kept: the ATAK plugin names a peer ``ANDROID-<CALLSIGN>``
    and a callsign may hold one.
    """
    cleaned = _clean(uid or "")
    if len(cleaned) > _MAX_UID_LENGTH or not _plain(cleaned):
        return None
    if cleaned.upper().startswith(_OWN_UID_PREFIX):
        return None
    return cleaned


def _own_uid(kind: str, identity: str) -> str:
    """A uid of our own for ``identity``; a steady digest when it cannot be used as it is."""
    uid = f"{_OWN_UID_PREFIX}{kind}-{_clean(identity)}"
    if len(uid) <= _MAX_UID_LENGTH and _plain(_clean(identity)):
        return uid
    return f"{_OWN_UID_PREFIX}{kind}-{hashlib.sha256(identity.encode()).hexdigest()[:12]}"


def is_keyless(p: TrackerPosition) -> bool:
    """A report that came without a channel key: nothing says who sent it."""
    return p.source == "meshcoreng" and p.channel_key is None


def _valid(lat: float | None, lon: float | None) -> bool:
    if lat is None or lon is None:
        return False
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return False
    return not (lat == 0 and lon == 0)


def contact_event(c: Contact, now: int, manual_first: bool = False) -> bytes | None:
    """A positioned node; the same location as on the map."""
    lat, lon = shown_latlon(c.lat, c.lon, c.manual_lat, c.manual_lon, manual_first)
    if _valid(lat, lon):
        pass
    elif _valid(c.manual_lat, c.manual_lon):
        lat, lon = c.manual_lat, c.manual_lon
    else:
        return None
    if c.last_seen is None or c.last_seen + NODE_STALE_S < now:
        return None
    assert lat is not None and lon is not None
    return cot_event_xml(
        uid=f"RTFM-EV-{c.public_key[:12].lower()}",
        cot_type=_NODE_TYPES.get(c.type, _PERSON_TYPE),
        lat=lat,
        lon=lon,
        callsign=c.name or c.public_key[:12],
        time_s=now,
        stale_s=c.last_seen + NODE_STALE_S,
    )


def tracker_event(p: TrackerPosition, now: int) -> bytes | None:
    stale = p.received_at + TRACKER_STALE_S
    if stale < now or is_keyless(p):
        return None
    if sender_uid := _sender_uid(p.cot_uid):
        uid = sender_uid
    else:
        kind = {"atak": "ATAK", "meshcoreng": "NG"}.get(p.source, "SAR")
        uid = _own_uid(kind, p.identity)
    return cot_event_xml(
        uid=uid,
        cot_type=_PERSON_TYPE,
        lat=p.lat,
        lon=p.lon,
        callsign=p.display_name or p.identity,
        time_s=now,
        stale_s=stale,
        team=p.team,
        speed_mps=p.speed_mps,
        course_deg=p.course_deg,
    )


def object_event(o: TrackerObject, now: int) -> bytes | None:
    stale = o.stale_at if o.stale_at is not None else o.received_at + TRACKER_STALE_S
    if stale < now:
        return None
    # Tasking types ("t-...") are messages to a client, not items on a map.
    if o.cot_type.lower().startswith("t-"):
        return None
    # Also for rows stored before the decoder bounded it.
    stale = min(stale, o.received_at + MAX_STALE_AHEAD_S)
    # An object keeps the uid it was shared with, so ATAK updates it in place.
    # One that cannot go out as it is gets a steady uid of our own instead.
    uid = _sender_uid(o.uid) or (
        f"{_OWN_UID_PREFIX}OBJ-{hashlib.sha256(o.uid.encode()).hexdigest()[:12]}"
    )
    cot_type = o.cot_type
    if len(cot_type) > _MAX_TYPE_LENGTH or not _COT_TYPE.fullmatch(cot_type):
        cot_type = _UNKNOWN_TYPE
    return cot_event_xml(
        uid=uid,
        cot_type=cot_type,
        lat=o.lat,
        lon=o.lon,
        callsign=o.callsign or o.uid,
        time_s=now,
        stale_s=stale,
        remarks=o.remarks,
    )


def team_beacon_event(b: TeamBeaconPoint, now: int) -> bytes | None:
    stale = b.received_at + TRACKER_STALE_S
    if stale < now:
        return None
    identity = (b.sender_key or "")[:12] or (b.sender_name or str(b.message_id))
    return cot_event_xml(
        uid=f"RTFM-EV-TEAM-{identity}",
        cot_type=_PERSON_TYPE,
        lat=b.lat,
        lon=b.lon,
        callsign=b.sender_name or identity,
        time_s=now,
        stale_s=stale,
    )
