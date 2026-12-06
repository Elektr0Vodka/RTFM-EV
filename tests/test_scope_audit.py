"""Tests for plan 37 Scope audit: classification, declared-list storage, hooks, endpoints."""

import json
from dataclasses import dataclass
from unittest.mock import AsyncMock, patch

import aiosqlite
import pytest

from app.migrations._180_create_repeater_declared_regions import migrate
from app.models import CommandRequest, CommandResponse, ContactUpsert, RadioRegionDiscoveryRequest
from app.radio import radio_manager
from app.region_resolver import compute_transport_code
from app.repository import AppSettingsRepository, ContactRepository
from app.repository.declared_regions import (
    DeclaredRegion,
    DeclaredRegions,
    RepeaterDeclaredRegionsRepository,
)
from app.repository.packet_receptions import PacketReceptionRepository
from app.repository.raw_packets import RawPacketRepository
from app.routers import analysis
from app.services.loop_finder import NodeIndex
from app.services.scope_audit import audit_all, audit_repeater, region_key, tally_observed

GROUP_TEXT = 0x05


def _key(prefix: str, fill: str = "00") -> str:
    return prefix + fill * ((64 - len(prefix)) // 2)


def _packet(region: str | None, payload: bytes, hop: str = "ab12") -> bytes:
    """A transport-flood GROUP_TEXT packet with one hop, scoped to ``region``.

    ``region`` None gives transport code 0 (the firmware's wildcard).
    """
    code = compute_transport_code(region, GROUP_TEXT, payload) if region else 0
    hash_size = len(hop) // 2
    path_byte = ((hash_size - 1) << 6) | 1
    return (
        bytes([GROUP_TEXT << 2])
        + int(code or 0).to_bytes(2, "little")
        + (0).to_bytes(2, "little")
        + bytes([path_byte])
        + bytes.fromhex(hop)
        + payload
    )


@dataclass(frozen=True)
class _Copy:
    raw_packet_id: int | None
    payload_hash: bytes
    observed_at: int
    last_hop_hex: str
    data: bytes | None


def _copy(region, n: int, hop: str = "ab12", observed_at: int = 1000) -> _Copy:
    payload = bytes([n]) * 20
    return _Copy(
        raw_packet_id=n,
        payload_hash=bytes([n]) * 32,
        observed_at=observed_at,
        last_hop_hex=hop,
        data=_packet(region, payload, hop),
    )


def _declared(*entries: tuple[str, bool], source: str = "cli") -> DeclaredRegions:
    return DeclaredRegions(
        public_key=_key("ab12"),
        source=source,  # type: ignore[arg-type]
        regions=tuple(
            DeclaredRegion(name=name, depth=0, flood_allowed=allowed, is_home=False)
            for name, allowed in entries
        ),
        truncated=False,
        fetched_at=500,
    )


KNOWN = ["nl", "#nl-gr", "be"]


class TestTally:
    def test_attributes_last_hop_and_resolves_region(self):
        index = NodeIndex([(_key("ab12"), "Mast", None, None)])
        tally = tally_observed(
            [_copy("nl", 1), _copy("nl", 2, observed_at=1500), _copy("nl-gr", 3)],
            index,
            KNOWN,
        )
        relay = tally.relays[_key("ab12")]
        assert relay.copies == 3
        assert relay.unknown_copies == 0
        assert relay.last_seen == 1500
        assert relay.regions["nl"].copies == 2
        # "#nl-gr" in known_regions and the bare name are the same region.
        assert set(relay.regions) == {"nl", "nl-gr"}

    def test_region_outside_known_regions_is_unknown(self):
        index = NodeIndex([(_key("ab12"), "Mast", None, None)])
        tally = tally_observed([_copy("de", 1), _copy("nl", 2)], index, KNOWN)
        relay = tally.relays[_key("ab12")]
        assert relay.copies == 2
        assert relay.unknown_copies == 1

    def test_one_byte_ambiguous_unknown_and_wildcard_hops_are_not_attributed(self):
        index = NodeIndex([(_key("ab12"), "A", None, None), (_key("cd34", "11"), "B", None, None)])
        index_dupe = NodeIndex(
            [
                (_key("ab12"), "A", None, None),
                (_key("ab12", "ff"), "A2", None, None),
            ]
        )
        one_byte = _copy("nl", 1, hop="ab")
        unknown_relay = _copy("nl", 2, hop="9999")
        wildcard = _copy(None, 3)
        missing = _Copy(4, b"\x04" * 32, 1000, "ab12", None)
        tally = tally_observed([one_byte, unknown_relay, wildcard, missing], index, KNOWN)
        assert tally.scanned_copies == 4
        assert tally.unattributed_copies == 2
        assert tally.wildcard_copies == 1
        assert tally.missing_packet_copies == 1
        assert tally.attributed_copies == 0
        assert tally.relays == {}

        ambiguous = tally_observed([_copy("nl", 5)], index_dupe, KNOWN)
        assert ambiguous.ambiguous_copies == 1
        assert ambiguous.relays == {}


class TestAudit:
    def _relay(self, *regions: str):
        index = NodeIndex([(_key("ab12"), "Mast", None, None)])
        copies = [_copy(region, i + 1) for i, region in enumerate(regions)]
        return tally_observed(copies, index, KNOWN).relays.get(_key("ab12"))

    def test_no_declared_list_is_unknown(self):
        audit = audit_repeater(_key("ab12"), None, self._relay("nl"), KNOWN)
        assert audit.status == "unknown"
        assert audit.copies == 1
        assert audit.declared == ()
        assert audit.declared_not_seen == ()
        assert audit.seen_not_declared == ()
        assert [o.name for o in audit.observed] == ["nl"]

    def test_matching_lists_are_ok(self):
        declared = _declared(("*", True), ("nl", True), ("#nl-gr", True))
        audit = audit_repeater(_key("ab12"), declared, self._relay("nl", "nl-gr"), KNOWN)
        assert audit.status == "ok"
        assert audit.unknown_share == 0.0
        assert [d.name for d in audit.declared] == ["*", "nl", "nl-gr"]
        assert all(o.declared for o in audit.observed)

    def test_flags_declared_not_seen_and_seen_not_declared(self):
        declared = _declared(("*", True), ("nl", True), ("be", True), ("nl-gr", False))
        audit = audit_repeater(_key("ab12"), declared, self._relay("nl", "nl-gr", "de"), KNOWN)
        assert audit.status == "mismatch"
        assert audit.declared_not_seen == ("be",)
        assert audit.seen_not_declared == ("nl-gr",)
        blocked = {o.name: o.blocked for o in audit.observed}
        assert blocked == {"nl": False, "nl-gr": True}
        assert audit.unknown_copies == 1
        assert audit.unknown_share == pytest.approx(1 / 3)

    def test_declared_name_outside_known_regions_is_not_checkable(self):
        declared = _declared(("nl", True), ("fr", True))
        audit = audit_repeater(_key("ab12"), declared, self._relay("nl"), KNOWN)
        assert audit.status == "ok"
        assert audit.not_checkable == ("fr",)
        assert audit.declared_not_seen == ()
        assert {d.name: d.known for d in audit.declared} == {"nl": True, "fr": False}

    def test_declared_but_not_heard_is_no_traffic(self):
        audit = audit_repeater(_key("ab12"), _declared(("nl", True)), None, KNOWN)
        assert audit.status == "no_traffic"
        assert audit.copies == 0
        assert audit.unknown_share is None
        assert audit.last_seen is None

    def test_audit_all_lists_declared_and_heard_repeaters(self):
        index = NodeIndex([(_key("ab12"), "A", None, None), (_key("cd34"), "B", None, None)])
        tally = tally_observed([_copy("nl", 1), _copy("nl", 2, hop="cd34")], index, KNOWN)
        declared = [_declared(("be", True))]
        audits = audit_all(declared, tally, KNOWN)
        assert [(a.public_key, a.status) for a in audits] == [
            (_key("ab12"), "mismatch"),
            (_key("cd34"), "unknown"),
        ]

    def test_region_key(self):
        assert region_key("#nl") == "nl"
        assert region_key(" nl ") == "nl"
        assert region_key("NL") == "NL"


class TestMigration180:
    async def test_creates_table_seeds_from_config_history_and_is_idempotent(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await conn.execute(
                "CREATE TABLE device_config_history (id INTEGER PRIMARY KEY AUTOINCREMENT, "
                "public_key TEXT NOT NULL, kind TEXT NOT NULL, timestamp INTEGER NOT NULL, "
                "data TEXT NOT NULL)"
            )
            old = {"regions": [{"name": "old", "depth": 0, "flood_allowed": True}]}
            new = {
                "regions": [
                    {"name": "*", "depth": 0, "flood_allowed": True, "is_home": False},
                    {"name": "nl", "depth": 1, "flood_allowed": False, "is_home": True},
                ],
                "truncated": True,
                "source": "cli",
            }
            rows = [
                ("aa" * 32, "regions", 100, json.dumps(old)),
                ("aa" * 32, "regions", 200, json.dumps(new)),
                ("aa" * 32, "node_info", 300, json.dumps({"x": 1})),
                ("bb" * 32, "regions", 150, json.dumps({"regions": [], "source": "anon"})),
            ]
            await conn.executemany(
                "INSERT INTO device_config_history (public_key, kind, timestamp, data) "
                "VALUES (?, ?, ?, ?)",
                rows,
            )
            await migrate(conn)
            await migrate(conn)
            cursor = await conn.execute("SELECT * FROM repeater_declared_regions")
            stored = await cursor.fetchall()
            assert len(stored) == 1
            row = stored[0]
            assert row["public_key"] == "aa" * 32
            assert row["source"] == "cli"
            assert row["truncated"] == 1
            assert row["fetched_at"] == 200
            assert [r["name"] for r in json.loads(row["regions"])] == ["*", "nl"]
            assert json.loads(row["regions"])[1]["is_home"] is True
        finally:
            await conn.close()

    async def test_without_config_history_table(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await migrate(conn)
            cursor = await conn.execute("SELECT COUNT(*) FROM repeater_declared_regions")
            assert (await cursor.fetchone())[0] == 0
        finally:
            await conn.close()


async def _repeater(prefix: str = "ab12", name: str = "Mast") -> str:
    key = _key(prefix)
    await ContactRepository.upsert(ContactUpsert(public_key=key, name=name, type=2))
    return key


class TestStorage:
    @pytest.mark.asyncio
    async def test_upsert_replaces_previous_answer(self, test_db):
        key = await _repeater()
        first = [DeclaredRegion("nl", 0, True, False)]
        second = [DeclaredRegion("*", 0, True, False), DeclaredRegion("be", 1, False, True)]
        assert await RepeaterDeclaredRegionsRepository.upsert(key, "anon", first, False, 100)
        assert await RepeaterDeclaredRegionsRepository.upsert(key.upper(), "cli", second, True, 200)
        stored = await RepeaterDeclaredRegionsRepository.get(key)
        assert stored is not None
        assert stored.source == "cli"
        assert stored.truncated is True
        assert stored.fetched_at == 200
        assert stored.regions == tuple(second)
        assert len(await RepeaterDeclaredRegionsRepository.get_all()) == 1

    @pytest.mark.asyncio
    async def test_empty_answer_is_ignored(self, test_db):
        key = await _repeater()
        assert not await RepeaterDeclaredRegionsRepository.upsert(key, "cli", [], False, 100)
        assert await RepeaterDeclaredRegionsRepository.get(key) is None

    @pytest.mark.asyncio
    async def test_deleting_the_contact_removes_the_list(self, test_db):
        key = await _repeater()
        await RepeaterDeclaredRegionsRepository.upsert(
            key, "cli", [DeclaredRegion("nl", 0, True, False)], False, 100
        )
        await ContactRepository.delete(key)
        assert await RepeaterDeclaredRegionsRepository.get(key) is None


class TestStorageHooks:
    """Answers the user asked for are stored; the hooks send nothing themselves."""

    @pytest.mark.asyncio
    async def test_regions_pane_stores_cli_dump(self, test_db):
        from app.routers.repeaters import repeater_regions

        key = await _repeater()
        with (
            patch("app.routers.repeaters.radio_manager.require_connected"),
            patch(
                "app.routers.repeaters._batch_cli_fetch",
                new_callable=AsyncMock,
                return_value={"regions": "* F\n nl^ F\n be\n"},
            ),
        ):
            await repeater_regions(key)
        stored = await RepeaterDeclaredRegionsRepository.get(key)
        assert stored is not None
        assert stored.source == "cli"
        assert [(r.name, r.flood_allowed, r.is_home) for r in stored.regions] == [
            ("*", True, False),
            ("nl", True, True),
            ("be", False, False),
        ]

    @pytest.mark.asyncio
    async def test_cli_region_command_stores_dump(self, test_db):
        from app.routers.repeaters import send_repeater_command

        key = await _repeater()
        reply = CommandResponse(command="region", response="* F\n nl F\n")
        with (
            patch("app.routers.repeaters.radio_manager.require_connected"),
            patch(
                "app.routers.repeaters.send_contact_cli_command",
                new_callable=AsyncMock,
                return_value=reply,
            ),
        ):
            assert await send_repeater_command(key, CommandRequest(command=" region ")) is reply
        stored = await RepeaterDeclaredRegionsRepository.get(key)
        assert stored is not None
        assert [r.name for r in stored.regions] == ["*", "nl"]

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        ("command", "response"),
        [
            ("ver", "* F\n nl F\n"),
            ("region", "Error: no response"),
            ("region get nl", "nl F\n"),
        ],
    )
    async def test_other_cli_replies_are_not_stored(self, test_db, command, response):
        from app.routers.repeaters import send_repeater_command

        key = await _repeater()
        with (
            patch("app.routers.repeaters.radio_manager.require_connected"),
            patch(
                "app.routers.repeaters.send_contact_cli_command",
                new_callable=AsyncMock,
                return_value=CommandResponse(command=command, response=response),
            ),
        ):
            await send_repeater_command(key, CommandRequest(command=command))
        assert await RepeaterDeclaredRegionsRepository.get(key) is None

    @pytest.mark.asyncio
    async def test_region_discovery_stores_anon_answers(self, test_db):
        from app.routers.radio import discover_regions

        key_a = await _repeater("ab12", "Alpha")
        key_b = await _repeater("cd34", "Bravo")
        answers = {key_a: ["*", "nl"], key_b: None}

        async def _anon(_mc, contact):
            return answers[contact.public_key]

        mc = AsyncMock()
        with (
            patch("app.routers.radio.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
            patch("app.routers.radio.request_anon_region_names", side_effect=_anon),
        ):
            await discover_regions(RadioRegionDiscoveryRequest(public_keys=[key_a, key_b]))
        stored = await RepeaterDeclaredRegionsRepository.get(key_a)
        assert stored is not None
        assert stored.source == "anon"
        assert [(r.name, r.flood_allowed) for r in stored.regions] == [("*", True), ("nl", True)]
        assert await RepeaterDeclaredRegionsRepository.get(key_b) is None


@pytest.fixture(autouse=True)
def _fresh_scope_cache():
    analysis._clear_scope_cache()
    yield
    analysis._clear_scope_cache()


async def _store_copy(region: str | None, n: int, hop: str, observed_at: int) -> None:
    payload = bytes([n]) * 20
    data = _packet(region, payload, hop)
    raw_id, _new = await RawPacketRepository.create(data, timestamp=observed_at)
    await PacketReceptionRepository.insert(
        raw_packet_id=raw_id,
        payload_hash=bytes([n]) * 32,
        observed_at=observed_at,
        snr=None,
        rssi=None,
        payload_type="GROUP_TEXT",
        route_type="TransportFlood",
        hop_count=1,
        hash_size=len(hop) // 2,
        last_hop_hex=hop,
        path_hex=hop,
    )


class TestEndpoints:
    @pytest.mark.asyncio
    async def test_scope_audit_window(self, test_db, client):
        await AppSettingsRepository.update(known_regions=["nl", "be"])
        key_a = await _repeater("ab12", "Alpha")
        key_b = await _repeater("cd34", "Bravo")
        await RepeaterDeclaredRegionsRepository.upsert(
            key_a,
            "cli",
            [DeclaredRegion("*", 0, True, False), DeclaredRegion("be", 1, True, False)],
            False,
            900,
        )
        await _store_copy("nl", 1, "ab12", 1000)
        await _store_copy("de", 2, "ab12", 1001)
        await _store_copy("nl", 3, "cd34", 1002)
        await _store_copy("nl", 4, "ab", 1003)  # 1-byte hop: not attributed

        resp = await client.get("/api/analysis/scope-audit?start_ts=900&end_ts=2000")
        assert resp.status_code == 200
        data = resp.json()
        assert data["min_hash"] == 2
        assert data["known_regions"] == 2
        assert data["declared_repeaters"] == 1
        assert data["totals"]["scanned_copies"] == 3
        assert data["totals"]["attributed_copies"] == 3
        first, second = data["repeaters"]
        assert first["public_key"] == key_a
        assert first["name"] == "Alpha"
        assert first["status"] == "mismatch"
        assert first["source"] == "cli"
        assert first["fetched_at"] == 900
        assert first["declared_not_seen"] == ["be"]
        assert first["seen_not_declared"] == ["nl"]
        assert first["unknown_copies"] == 1
        assert first["unknown_share"] == 0.5
        assert second["public_key"] == key_b
        assert second["status"] == "unknown"
        assert second["declared"] == []
        assert second["observed"][0]["name"] == "nl"

    @pytest.mark.asyncio
    async def test_node_endpoint_without_declared_list_is_unknown(self, test_db, client):
        key = await _repeater()
        resp = await client.get(f"/api/analysis/scope-audit/node/{key}?start_ts=900&end_ts=2000")
        assert resp.status_code == 200
        audit = resp.json()["audit"]
        assert audit["status"] == "unknown"
        assert audit["name"] == "Mast"
        assert audit["source"] is None
        assert audit["copies"] == 0

    @pytest.mark.asyncio
    async def test_rejects_bad_input(self, test_db, client):
        resp = await client.get("/api/analysis/scope-audit?start_ts=10&end_ts=5")
        assert resp.status_code == 400
        resp = await client.get("/api/analysis/scope-audit/node/xyz")
        assert resp.status_code == 400
