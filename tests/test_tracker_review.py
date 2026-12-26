"""Trackers: keyed and keyless reports apart, bounded times and numbers, ids."""

import gzip
import json
import time
import xml.etree.ElementTree as ET

import pytest

from app.atak_payloads import decode_cot
from app.models import TrackerObject, TrackerPosition
from app.repository import AppSettingsRepository
from app.routers.trackers import list_trackers
from app.services import trackers
from app.tak_stream.events import object_event, tracker_event
from app.tak_stream.server import TakStreamServer
from tests.test_meshcoreng import mcl1
from tests.test_tracker_ingest import _ctx, _datagram, broadcasts, channel  # noqa: F401

NOW = 1_792_412_100


def _cot(uid="u1", cot_type="a-h-G", stale="2030-01-01T00:00:00Z", speed="1", course="1"):
    xml = (
        f'<event uid="{uid}" type="{cot_type}" stale="{stale}"><point lat="52" lon="5"/>'
        f'<detail><contact callsign="X"/><track speed="{speed}" course="{course}"/></detail></event>'
    )
    return decode_cot(gzip.compress(xml.encode()))


async def _list(**kwargs):
    args = {"since": None, "until": None, "latest_per_identity": True, "source": None}
    return await list_trackers(**{**args, "identity": None, **kwargs})


@pytest.fixture
async def both_kinds(test_db, channel, broadcasts):  # noqa: F811
    """A keyed tracker, then a keyless report under the same node id."""
    now = int(time.time())
    trackers.keyless_limiter.reset()
    ctx = _ctx()
    ctx.received_at = now - 20
    await trackers.handle_tracker_datagram(_datagram(mcl1(b"Real"), data_type=0x0200), ctx)
    await AppSettingsRepository.update(keyless_tracker_reports=True)
    assert await trackers.handle_meshcoreng_location(
        mcl1(b"Other", lat_e6=10_000_000), packet_id=999, path_len=0, received_at=now - 5
    )
    return now


@pytest.mark.asyncio
async def test_keyed_tracker_stays_on_the_stream_next_to_a_keyless_one(both_kinds):
    events = [e for e in await TakStreamServer()._snapshot() if b"RTFM-EV-NG-" in e]

    assert len(events) == 1
    assert ET.fromstring(events[0]).find("detail/contact").get("callsign") == "Real"


@pytest.mark.asyncio
async def test_keyed_and_keyless_are_two_trackers_on_the_map(both_kinds):
    shown = await _list()

    assert sorted((p.display_name, p.channel_key is None) for p in shown.positions) == [
        ("Other", True),
        ("Real", False),
    ]


@pytest.mark.asyncio
async def test_keyless_rows_are_left_out_while_the_switch_is_off(both_kinds):
    await AppSettingsRepository.update(keyless_tracker_reports=False)

    assert [p.display_name for p in (await _list()).positions] == ["Real"]
    assert [p.display_name for p in (await _list(latest_per_identity=False)).positions] == ["Real"]


@pytest.mark.parametrize(
    "stale",
    [
        "9999-12-31T23:59:59-01:00",
        "9999-12-31T23:59:59",
        "0001-01-01T00:00:00+14:00",
        "0001-01-01T00:00:00",
    ],
)
@pytest.mark.asyncio
async def test_a_far_stale_time_does_not_stop_the_snapshot(test_db, channel, broadcasts, stale):  # noqa: F811
    now = int(time.time())
    ctx = _ctx()
    ctx.received_at = now
    await trackers._handle_cot(ctx, "S", _cot(uid="good", stale="2099-01-01T00:00:00Z"))
    event = _cot(uid="far", stale=stale)
    if event is not None:
        await trackers._handle_cot(ctx, "S", event)

    snapshot = await TakStreamServer()._snapshot()

    assert any(b'uid="good"' in e for e in snapshot)


def test_decoded_stale_time_is_bounded():
    event = _cot(stale="9999-12-31T23:59:59-01:00")

    assert event is not None
    assert event.stale_at is None or event.stale_at <= time.time() + 367 * 86400


def test_a_stored_object_with_a_far_stale_time_still_goes_out():
    obj = TrackerObject(
        uid="old", cot_type="a-h-G", lat=1, lon=1, received_at=NOW, stale_at=253402304399
    )

    assert ET.fromstring(object_event(obj, NOW)).get("uid") == "old"


@pytest.mark.asyncio
async def test_one_bad_item_does_not_lose_the_snapshot(test_db, channel, broadcasts, monkeypatch):  # noqa: F811
    now = int(time.time())
    ctx = _ctx()
    ctx.received_at = now
    for uid in ("first", "bad", "last"):
        await trackers._handle_cot(ctx, "S", _cot(uid=uid, stale="2099-01-01T00:00:00Z"))
    from app.tak_stream import server

    real = server.object_event

    def flaky(obj, at):
        if obj.uid == "bad":
            raise ValueError("cannot be written")
        return real(obj, at)

    monkeypatch.setattr(server, "object_event", flaky)

    snapshot = b"".join(await TakStreamServer()._snapshot())

    assert b'uid="first"' in snapshot and b'uid="last"' in snapshot


@pytest.mark.parametrize("value", ["inf", "-inf", "nan", "1e400"])
def test_speed_and_course_must_be_finite(value):
    event = _cot(speed=value, course=value)

    assert event is not None
    assert event.speed_mps is None and event.course_deg is None


def test_a_stored_endless_speed_is_not_sent_on():
    p = TrackerPosition(
        source="atak",
        identity="A",
        lat=1,
        lon=1,
        received_at=NOW,
        channel_key="AA",
        speed_mps=float("inf"),
        course_deg=float("nan"),
    )

    track = ET.fromstring(tracker_event(p, NOW)).find("detail/track")
    assert track is None or (track.get("speed") == "0.0" and track.get("course") == "0.0")
    json.loads(json.dumps({"s": track.get("speed") if track is not None else None}))


def _uid(**fields) -> str:
    p = TrackerPosition(
        **{
            "source": "atak",
            "identity": "ALPHA 1",
            "display_name": "ALPHA 1",
            "lat": 1,
            "lon": 1,
            "received_at": NOW,
            "channel_key": "AA",
            **fields,
        }
    )
    return ET.fromstring(tracker_event(p, NOW)).get("uid")


def test_a_callsign_with_a_space_keeps_the_id_the_plugin_uses():
    assert _uid(cot_uid="ANDROID-ALPHA 1") == "ANDROID-ALPHA 1"


def test_other_white_space_in_an_id_is_not_passed_on():
    assert _uid(cot_uid="ANDROID-ALPHA\t1").startswith("RTFM-EV-ATAK-")
    assert _uid(cot_uid="ANDROID-ALPHA\u00a01").startswith("RTFM-EV-ATAK-")


def test_an_id_of_our_own_for_a_long_callsign_is_short():
    long_name = "X" * 200
    uid = _uid(cot_uid="ANDROID-" + long_name, identity=long_name)

    assert uid.startswith("RTFM-EV-ATAK-") and len(uid) <= 128
    assert uid == _uid(cot_uid=None, identity=long_name)  # steady
    assert uid != _uid(cot_uid=None, identity="Y" * 200)


def test_an_id_of_our_own_has_no_odd_white_space():
    uid = _uid(cot_uid=None, identity="ALPHA\t1")

    assert "\t" not in uid and uid.startswith("RTFM-EV-ATAK-")
    assert _uid(cot_uid=None, identity="ALPHA 1") == "RTFM-EV-ATAK-ALPHA 1"


@pytest.mark.parametrize("cot_type", ["t-x-d-d", "t-x-c-t", "T-x-d-d", "t-"])
def test_a_tasking_type_is_not_sent_on(cot_type):
    obj = TrackerObject(uid="o1", cot_type=cot_type, lat=1, lon=1, received_at=NOW)

    assert object_event(obj, NOW) is None


@pytest.mark.parametrize("cot_type", ["b-a-o-tbl", "b-r-f-h-c", "b-m-p-s-m", "u-d-f", "a-h-G"])
def test_map_and_alert_types_still_go_out(cot_type):
    obj = TrackerObject(uid="o1", cot_type=cot_type, lat=1, lon=1, received_at=NOW)

    assert ET.fromstring(object_event(obj, NOW)).get("type") == cot_type
