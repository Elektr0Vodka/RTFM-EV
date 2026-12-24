"""New nodes per day: bucketing of contacts.first_seen in the caller's time zone."""

from datetime import datetime
from zoneinfo import ZoneInfo

from app.models import Contact
from app.repository import ContactRepository
from app.services import new_nodes

AMS = "Europe/Amsterdam"


def _ts(year, month, day, hour=0, minute=0, tz=AMS) -> int:
    return int(datetime(year, month, day, hour, minute, tzinfo=ZoneInfo(tz)).timestamp())


async def _add(prefix: str, first_seen: int, *, name: str | None = None, node_type: int = 1):
    await ContactRepository.upsert(
        Contact(
            public_key=prefix.ljust(64, "0"),
            name=name or prefix,
            type=node_type,
            first_seen=first_seen,
        )
    )


class TestBuckets:
    async def test_days_are_local_and_empty_days_are_kept(self, test_db):
        now = _ts(2026, 3, 30, 12)
        # One either side of local midnight.
        await _add("aa", _ts(2026, 3, 27, 23, 30))
        await _add("bb", _ts(2026, 3, 28, 0, 0))

        res = await new_nodes.get_new_nodes("7d", AMS, now=now)

        assert res.bucket == "day"
        assert [b.start for b in res.buckets] == [_ts(2026, 3, d) for d in range(24, 31)]
        assert [b.count for b in res.buckets] == [0, 0, 0, 1, 1, 0, 0]
        assert res.total == 2

    async def test_day_edges_follow_dst(self, test_db):
        # The clocks go forward on 29 March 2026: that day is 23 hours long.
        res = await new_nodes.get_new_nodes("7d", AMS, now=_ts(2026, 3, 30, 12))
        dst_day = next(b for b in res.buckets if b.start == _ts(2026, 3, 29))
        assert dst_day.end - dst_day.start == 23 * 3600

    async def test_time_zone_changes_the_day(self, test_db):
        await _add("aa", _ts(2026, 3, 28, 0, 30))
        now = _ts(2026, 3, 29, 12)

        res = await new_nodes.get_new_nodes("7d", "UTC", now=now)

        assert res.timezone == "UTC"
        counted = [b.start for b in res.buckets if b.count]
        assert counted == [_ts(2026, 3, 27, tz="UTC")]

    async def test_unknown_time_zone_falls_back_to_utc(self, test_db):
        for bad in ("Nowhere/City", "../etc/passwd", ""):
            res = await new_nodes.get_new_nodes("30d", bad, now=_ts(2026, 3, 30))
            assert res.timezone == "UTC"
            assert len(res.buckets) == 30

    async def test_24h_is_hourly(self, test_db):
        now = _ts(2026, 6, 10, 14, 20)
        await _add("aa", _ts(2026, 6, 10, 14, 5))
        await _add("bb", _ts(2026, 6, 9, 15, 0))
        await _add("cc", _ts(2026, 6, 9, 14, 59))  # before the first hour shown

        res = await new_nodes.get_new_nodes("24h", AMS, now=now)

        assert res.bucket == "hour"
        assert len(res.buckets) == 24
        assert res.buckets[0].start == _ts(2026, 6, 9, 15)
        assert res.buckets[0].count == 1
        assert res.buckets[-1].count == 1
        assert res.total == 2

    async def test_all_switches_to_weeks_and_months(self, test_db):
        now = _ts(2026, 6, 10, 12)
        await _add("aa", _ts(2026, 6, 1, 9))
        res = await new_nodes.get_new_nodes("all", AMS, now=now)
        assert (res.bucket, len(res.buckets)) == ("day", 10)

        await _add("bb", _ts(2026, 1, 1, 9))  # a Thursday
        res = await new_nodes.get_new_nodes("all", AMS, now=now)
        assert res.bucket == "week"
        assert res.buckets[0].start == _ts(2025, 12, 29)  # the Monday
        assert res.total == 2

        await _add("cc", _ts(2023, 5, 15, 9))
        res = await new_nodes.get_new_nodes("all", AMS, now=now)
        assert res.bucket == "month"
        assert res.buckets[0].start == _ts(2023, 5, 1)
        assert res.buckets[-1].start == _ts(2026, 6, 1)
        assert res.total == 3

    async def test_all_with_no_contacts(self, test_db):
        res = await new_nodes.get_new_nodes("all", AMS, now=_ts(2026, 6, 10))
        assert res.total == 0
        assert res.buckets == []
        assert res.peak is None

    async def test_peak_names_and_type_filter(self, test_db):
        now = _ts(2026, 6, 10, 12)
        for i in range(7):
            await _add(f"a{i}", _ts(2026, 6, 8, 1, i), name=f"Rep {i}", node_type=2)
        await _add("bb", _ts(2026, 6, 9, 9), name="Client")

        res = await new_nodes.get_new_nodes("7d", AMS, now=now)
        assert res.peak is not None
        assert (res.peak.start, res.peak.count) == (_ts(2026, 6, 8), 7)
        assert res.peak.names == [f"Rep {i}" for i in range(5)]

        res = await new_nodes.get_new_nodes("7d", AMS, node_type=1, now=now)
        assert res.total == 1
        assert res.peak is not None
        assert res.peak.names == ["Client"]

    async def test_prefix_only_contacts_are_not_counted(self, test_db):
        now = _ts(2026, 6, 10, 12)
        await ContactRepository.upsert(
            Contact(public_key="abcdef123456", first_seen=_ts(2026, 6, 9))
        )
        res = await new_nodes.get_new_nodes("7d", AMS, now=now)
        assert res.total == 0


class TestEndpoints:
    async def test_counts_and_day_list(self, test_db, client):
        first = _ts(2026, 6, 9, 9)
        await _add("aa", first, name="Alpha", node_type=2)

        res = await client.get("/api/statistics/new-nodes", params={"window": "all", "tz": AMS})
        assert res.status_code == 200
        assert res.json()["total"] == 1

        start = _ts(2026, 6, 9)
        res = await client.get(
            "/api/statistics/new-nodes/list", params={"start": start, "end": start + 86400}
        )
        assert res.json() == [
            {"public_key": "aa".ljust(64, "0"), "name": "Alpha", "type": 2, "first_seen": first}
        ]

        res = await client.get(
            "/api/statistics/new-nodes/list",
            params={"start": start, "end": start + 86400, "type": 1},
        )
        assert res.json() == []

    async def test_bad_window_is_rejected(self, test_db, client):
        res = await client.get("/api/statistics/new-nodes", params={"window": "1y"})
        assert res.status_code == 422
