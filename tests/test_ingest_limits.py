"""Limits on what received packets cost and change.

Adverts are only taken when they are newer than the last one from their node
and only their signed part is read; reading a direct message or a PATH packet
costs a fixed amount however many contacts are stored; new contacts from
adverts have an hourly limit; the search for old direct messages of new
contacts runs in batches; a PATH packet received before changes nothing.

All keys and names here are made up for the test.
"""

import hashlib
import hmac
import logging
import time
from hashlib import sha256
from unittest.mock import patch

import pytest
from Crypto.Cipher import AES
from nacl.signing import SigningKey

import app.packet_processor as pp
from app import decoder
from app.decoder import (
    PayloadType,
    RouteType,
    derive_public_key,
    derive_shared_secret,
    key_agreement_count,
    parse_advertisement,
    verify_advert_signature,
)
from app.log_throttle import ThrottledLog
from app.packet_processor import process_raw_packet
from app.repository import (
    AdvertEventRepository,
    AppSettingsRepository,
    ChannelRepository,
    ContactAdvertPathRepository,
    ContactRepository,
    MessageRepository,
    RawPacketRepository,
)
from app.repository.contacts import (
    DM_CANDIDATE_LIMIT,
    NAME_LOOKUP_LIMIT,
    SIGNATURE_CANDIDATE_LIMIT,
    ContactPathOutcomeRepository,
)
from app.services import dm_ack_tracker
from app.services.contact_cleanup import cleanup_unused_contacts
from app.services.ingest_guard import AUTO_SCAN_MAX_NEW_CONTACTS, ingest_guard

DAY = 86400
T0 = 1_750_000_000


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------


def _identity(seed: int) -> tuple[bytes, bytes]:
    """A MeshCore style key pair ``(private 64 bytes, public 32 bytes)`` from a seed number."""
    digest = hashlib.sha512(seed.to_bytes(32, "big")).digest()
    scalar = bytearray(digest[:32])
    scalar[0] &= 248
    scalar[31] &= 63
    scalar[31] |= 64
    private = bytes(scalar) + digest[32:]
    return private, derive_public_key(private)


OUR_PRIV, OUR_PUB = _identity(1)


def _signer(seed: int) -> SigningKey:
    return SigningKey(seed.to_bytes(32, "big"))


def _advert_payload(
    signer: SigningKey,
    *,
    timestamp: int,
    name: str,
    role: int = 1,
    location: tuple[float, float] | None = None,
    trailing: bytes = b"",
) -> bytes:
    """A signed advert payload. ``trailing`` is added after the signed part."""
    flags = role | 0x80 | (0x10 if location else 0)
    app_data = bytes([flags])
    if location:
        app_data += int(location[0] * 1e6).to_bytes(4, "little", signed=True)
        app_data += int(location[1] * 1e6).to_bytes(4, "little", signed=True)
    app_data += name.encode()
    assert len(app_data) <= 32
    public_key = bytes(signer.verify_key)
    ts = timestamp.to_bytes(4, "little")
    signature = signer.sign(public_key + ts + app_data).signature
    return public_key + ts + signature + app_data + trailing


def _advert_packet(payload: bytes, path: bytes = b"") -> bytes:
    header = (PayloadType.ADVERT << 2) | RouteType.FLOOD
    return bytes([header, len(path)]) + path + payload


def _encrypted_payload(shared_secret: bytes, plaintext: bytes, *, dest: int, src: int) -> bytes:
    plaintext += bytes((16 - len(plaintext) % 16) % 16)
    ciphertext = AES.new(shared_secret[:16], AES.MODE_ECB).encrypt(plaintext)
    mac = hmac.new(shared_secret, ciphertext, sha256).digest()[:2]
    return bytes([dest, src]) + mac + ciphertext


def _dm_packet(their_pub: bytes, text: str, *, timestamp: int, path: bytes = b"") -> bytes:
    """A direct message from ``their_pub`` to us, encrypted as the firmware does."""
    secret = derive_shared_secret(OUR_PRIV, their_pub)
    plaintext = timestamp.to_bytes(4, "little") + b"\x00" + text.encode()
    payload = _encrypted_payload(secret, plaintext, dest=OUR_PUB[0], src=their_pub[0])
    header = (PayloadType.TEXT_MESSAGE << 2) | RouteType.FLOOD
    return bytes([header, len(path)]) + path + payload


def _unreadable_dm_packet(src: int, filler: int = 0xAB) -> bytes:
    """A packet shaped like a direct message to us that no contact's key fits."""
    payload = bytes([OUR_PUB[0], src, 0x12, 0x34]) + bytes([filler]) * 16
    return bytes([(PayloadType.TEXT_MESSAGE << 2) | RouteType.FLOOD, 0]) + payload


def _path_packet(
    their_pub: bytes, *, path_bytes: bytes, extra_type: int = 0x0F, extra: bytes = b"\x00"
) -> bytes:
    """A PATH packet from ``their_pub`` to us that returns ``path_bytes`` (1 byte per hop)."""
    secret = derive_shared_secret(OUR_PRIV, their_pub)
    plaintext = bytes([len(path_bytes)]) + path_bytes + bytes([extra_type]) + extra
    payload = _encrypted_payload(secret, plaintext, dest=OUR_PUB[0], src=their_pub[0])
    return bytes([(PayloadType.PATH << 2) | RouteType.DIRECT, 0]) + payload


def _our_keys():
    """Patch the key store so packets addressed to ``OUR_PUB`` can be read."""
    return (
        patch("app.packet_processor.has_private_key", return_value=True),
        patch("app.packet_processor.get_private_key", return_value=OUR_PRIV),
        patch("app.packet_processor.get_public_key", return_value=OUR_PUB),
    )


async def _add_contacts(db, first_byte: str, count: int, *, last_seen: int = T0) -> None:
    """Insert ``count`` contacts whose key starts with ``first_byte`` (made-up keys)."""
    rows = [
        (f"{first_byte}{index:062x}", f"Node {index}", 1, last_seen - index, last_seen - index)
        for index in range(count)
    ]
    async with db.tx() as conn:
        await conn.executemany(
            "INSERT INTO contacts (public_key, name, type, last_seen, first_seen) "
            "VALUES (?, ?, ?, ?, ?)",
            rows,
        )


async def _set_settings(**fields) -> None:
    await AppSettingsRepository.get()
    await AppSettingsRepository.update(**fields)


# --------------------------------------------------------------------------
# Advert parsing reads the signed part only
# --------------------------------------------------------------------------


class TestAdvertSignedPart:
    def test_bytes_after_the_signed_part_are_not_read(self):
        signer = _signer(11)
        name = "LongNodeName-Repeater-ABCDEFGH1"
        assert len(name) == 31
        signed = _advert_payload(signer, timestamp=T0, name=name, role=2)
        extended = signed + b" <-- more text"

        assert verify_advert_signature(extended)
        advert = parse_advertisement(extended)
        assert advert is not None
        assert advert.name == name
        assert parse_advertisement(signed) == advert

    def test_position_and_name_inside_the_signed_part_are_kept(self):
        signer = _signer(12)
        payload = _advert_payload(
            signer, timestamp=T0, name="Hilltop-North", role=2, location=(52.1, 5.2)
        )
        advert = parse_advertisement(payload + b"\xff" * 40)
        assert advert is not None
        assert advert.name == "Hilltop-North"
        assert advert.lat == pytest.approx(52.1)
        assert advert.lon == pytest.approx(5.2)
        assert advert.device_role == 2


# --------------------------------------------------------------------------
# An advert that is not newer changes nothing
# --------------------------------------------------------------------------


class TestAdvertFreshness:
    @pytest.mark.asyncio
    async def test_an_older_advert_changes_nothing(self, test_db, captured_broadcasts):
        signer = _signer(21)
        key = bytes(signer.verify_key).hex()
        advert_a = _advert_packet(
            _advert_payload(signer, timestamp=100, name="Alpha", location=(52.0, 5.0)),
            path=b"\x11\x22",
        )
        advert_b = _advert_packet(
            _advert_payload(signer, timestamp=200, name="Bravo", location=(53.0, 6.0)),
            path=b"\x33",
        )
        _, mock_broadcast = captured_broadcasts

        with patch("app.packet_processor.broadcast_event", mock_broadcast):
            await process_raw_packet(advert_a, timestamp=T0)
            await process_raw_packet(advert_b, timestamp=T0 + 600)

            before = await ContactRepository.get_by_key(key)
            assert before is not None
            assert before.name == "Bravo"
            assert before.advert_timestamp == 200
            paths_before = await ContactAdvertPathRepository.get_recent_for_contact(key)
            events_before = await AdvertEventRepository.latest_clock_reading(key)

            # The first advert again, later, this time without a path.
            again = _advert_packet(
                _advert_payload(signer, timestamp=100, name="Alpha", location=(52.0, 5.0))
            )
            result = await process_raw_packet(again, timestamp=T0 + 7200)

        after = await ContactRepository.get_by_key(key)
        assert after is not None
        assert after.name == "Bravo"
        assert after.lat == pytest.approx(53.0)
        assert after.last_seen == before.last_seen == T0 + 600
        assert after.last_advert == before.last_advert
        assert after.advert_timestamp == 200
        # Left out and noted, with the time it carried.
        assert after.advert_stale_count == 1
        assert after.advert_stale_at == T0 + 7200
        assert after.advert_stale_timestamp == 100
        assert ingest_guard.older_adverts_ignored == 1
        # No new path, no new advert event; the packet itself is stored.
        assert await ContactAdvertPathRepository.get_recent_for_contact(key) == paths_before
        assert await AdvertEventRepository.latest_clock_reading(key) == events_before
        assert await RawPacketRepository.get_by_id(result["packet_id"]) is not None

    @pytest.mark.asyncio
    async def test_a_copy_shortly_after_still_adds_its_path(self, test_db):
        signer = _signer(22)
        key = bytes(signer.verify_key).hex()
        payload = _advert_payload(signer, timestamp=500, name="Charlie")

        await process_raw_packet(_advert_packet(payload, path=b"\x11"), timestamp=T0)
        await process_raw_packet(_advert_packet(payload, path=b"\x22\x33"), timestamp=T0 + 20)

        paths = await ContactAdvertPathRepository.get_recent_for_contact(key)
        assert {p.path for p in paths} == {"11", "2233"}
        contact = await ContactRepository.get_by_key(key)
        assert contact is not None
        assert contact.last_seen == T0 + 20
        assert contact.advert_stale_count == 0

    @pytest.mark.asyncio
    async def test_the_same_advert_much_later_is_left_out(self, test_db):
        signer = _signer(23)
        key = bytes(signer.verify_key).hex()
        payload = _advert_payload(signer, timestamp=500, name="Delta")

        await process_raw_packet(_advert_packet(payload, path=b"\x11"), timestamp=T0)
        await process_raw_packet(_advert_packet(payload), timestamp=T0 + 3 * DAY)

        contact = await ContactRepository.get_by_key(key)
        assert contact is not None
        assert contact.last_seen == T0
        paths = await ContactAdvertPathRepository.get_recent_for_contact(key)
        assert [p.path for p in paths] == ["11"]
        assert ingest_guard.repeated_adverts_ignored == 1
        # The same advert again is not a clock that went back.
        assert contact.advert_stale_count == 0

    @pytest.mark.asyncio
    async def test_a_left_out_advert_proves_no_link(self, test_db):
        signer = _signer(24)
        payload_new = _advert_payload(signer, timestamp=900, name="Echo")
        payload_old = _advert_payload(signer, timestamp=800, name="Echo")
        seen: list[object] = []

        async def record(packet_id, ts, packet_info, snr, rssi, **_kwargs):
            seen.append(packet_info)

        with patch("app.packet_processor.record_packet_edges", side_effect=record):
            await process_raw_packet(_advert_packet(payload_new), timestamp=T0)
            await process_raw_packet(_advert_packet(payload_old), timestamp=T0 + 60)

        assert seen[0] is not None
        assert seen[1] is None

    @pytest.mark.asyncio
    async def test_reset_lets_the_next_advert_in(self, test_db, client):
        signer = _signer(25)
        key = bytes(signer.verify_key).hex()
        newer = _advert_packet(_advert_payload(signer, timestamp=5000, name="Foxtrot"))
        older = _advert_packet(_advert_payload(signer, timestamp=4000, name="Foxtrot-2"))

        await process_raw_packet(newer, timestamp=T0)
        await process_raw_packet(older, timestamp=T0 + 3600)
        contact = await ContactRepository.get_by_key(key)
        assert contact is not None and contact.name == "Foxtrot"
        assert contact.advert_stale_count == 1

        async with client as http:
            response = await http.post(f"/api/contacts/{key}/advert-clock/reset")
        assert response.status_code == 200
        body = response.json()
        assert body["advert_timestamp"] is None
        assert body["advert_stale_count"] == 0

        older_again = _advert_packet(
            _advert_payload(signer, timestamp=4001, name="Foxtrot-2"), path=b"\x44"
        )
        await process_raw_packet(older_again, timestamp=T0 + 7200)
        contact = await ContactRepository.get_by_key(key)
        assert contact is not None
        assert contact.name == "Foxtrot-2"
        assert contact.advert_timestamp == 4001
        assert contact.last_seen == T0 + 7200

    async def _mesh_with_clock(self, now: int, *, offset: int = 0, nodes: int = 6) -> None:
        """Adverts of a few other nodes whose time is ``offset`` from this server's.

        Each was first heard two days ago: only nodes known for more than a
        day have a say about this server's clock.
        """
        for index in range(nodes):
            for at in (now - 2 * 86400, now):
                packet = _advert_packet(
                    _advert_payload(
                        _signer(700 + index), timestamp=at + offset, name=f"Peer{index}"
                    )
                )
                await process_raw_packet(packet, timestamp=at)

    async def _contact_with_stored_time(self, seed: int, stored: int, now: int) -> tuple:
        signer = _signer(seed)
        key = bytes(signer.verify_key).hex()
        packet = _advert_packet(_advert_payload(signer, timestamp=stored, name="Ahead"))
        await process_raw_packet(packet, timestamp=now - 3600)
        contact = await ContactRepository.get_by_key(key)
        assert contact is not None and contact.advert_timestamp == stored
        return signer, key

    @pytest.mark.asyncio
    async def test_a_stored_time_far_ahead_is_put_right_by_a_fresh_advert(self, test_db):
        now = T0
        signer, key = await self._contact_with_stored_time(31, now + 40 * DAY, now)
        await self._mesh_with_clock(now)

        fresh = _advert_packet(_advert_payload(signer, timestamp=now - 30, name="Ahead-fixed"))
        await process_raw_packet(fresh, timestamp=now)

        contact = await ContactRepository.get_by_key(key)
        assert contact is not None
        assert contact.name == "Ahead-fixed"
        assert contact.advert_timestamp == now - 30
        assert contact.last_seen == now
        assert contact.advert_stale_count == 0
        assert ingest_guard.advert_clocks_corrected == 1
        # From here on the plain rule holds again for this node.
        older = _advert_packet(_advert_payload(signer, timestamp=now - 600, name="Ahead-old"))
        await process_raw_packet(older, timestamp=now + 60)
        contact = await ContactRepository.get_by_key(key)
        assert contact is not None and contact.name == "Ahead-fixed"
        assert contact.advert_stale_count == 1

    @pytest.mark.asyncio
    async def test_a_stored_time_far_ahead_does_not_let_an_old_advert_in(self, test_db):
        now = T0
        signer, key = await self._contact_with_stored_time(32, now + 40 * DAY, now)
        await self._mesh_with_clock(now)

        # Its time is more than the margin away from this server's clock.
        old = _advert_packet(
            _advert_payload(signer, timestamp=now - pp.ADVERT_CLOCK_MARGIN_SECONDS - 60, name="Old")
        )
        await process_raw_packet(old, timestamp=now)

        contact = await ContactRepository.get_by_key(key)
        assert contact is not None
        assert contact.name == "Ahead"
        assert contact.advert_timestamp == now + 40 * DAY
        assert contact.last_seen == now - 3600
        assert contact.advert_stale_count == 1
        assert ingest_guard.advert_clocks_corrected == 0

    @pytest.mark.asyncio
    async def test_a_stored_time_near_this_clock_still_leaves_older_adverts_out(self, test_db):
        now = T0
        # Ahead of this server's clock, but by less than the margin: nothing to put right.
        signer, key = await self._contact_with_stored_time(33, now + 3600, now)
        await self._mesh_with_clock(now)

        older = _advert_packet(_advert_payload(signer, timestamp=now - 30, name="Older"))
        await process_raw_packet(older, timestamp=now)

        contact = await ContactRepository.get_by_key(key)
        assert contact is not None
        assert contact.name == "Ahead"
        assert contact.advert_timestamp == now + 3600
        assert contact.advert_stale_count == 1
        assert ingest_guard.advert_clocks_corrected == 0

    @pytest.mark.asyncio
    async def test_nothing_is_put_right_while_this_clock_disagrees_with_the_mesh(self, test_db):
        now = T0
        signer, key = await self._contact_with_stored_time(34, now + 40 * DAY, now)
        # Every other node carries a time ten days later than this server's clock:
        # it is this server that is off, so the plain rule stays.
        await self._mesh_with_clock(now, offset=10 * DAY)

        near_our_clock = _advert_packet(_advert_payload(signer, timestamp=now - 30, name="Near"))
        await process_raw_packet(near_our_clock, timestamp=now)

        contact = await ContactRepository.get_by_key(key)
        assert contact is not None
        assert contact.name == "Ahead"
        assert contact.advert_timestamp == now + 40 * DAY
        assert contact.advert_stale_count == 1
        assert ingest_guard.advert_clocks_corrected == 0

    @pytest.mark.asyncio
    async def test_nothing_is_put_right_before_enough_nodes_were_heard(self, test_db):
        now = T0
        signer, key = await self._contact_with_stored_time(35, now + 40 * DAY, now)
        await self._mesh_with_clock(now, nodes=2)

        fresh = _advert_packet(_advert_payload(signer, timestamp=now - 30, name="Fresh"))
        await process_raw_packet(fresh, timestamp=now)

        contact = await ContactRepository.get_by_key(key)
        assert contact is not None
        assert contact.name == "Ahead"
        assert contact.advert_stale_count == 1

    def test_clock_agreement_uses_the_middle_of_the_last_nodes(self):
        margin = pp.ADVERT_CLOCK_MARGIN_SECONDS
        assert not ingest_guard.clock_agrees_with_mesh(margin)
        for index in range(5):
            ingest_guard.note_advert_clock(f"{index:064x}", T0 + 20, T0)
        assert ingest_guard.clock_agrees_with_mesh(margin)
        # Two nodes with a clock far off do not change the answer, and a second
        # advert of one node replaces its value instead of adding one.
        ingest_guard.note_advert_clock("aa" * 32, T0 + 400 * DAY, T0)
        ingest_guard.note_advert_clock("bb" * 32, T0 - 400 * DAY, T0)
        ingest_guard.note_advert_clock("aa" * 32, T0 + 401 * DAY, T0)
        assert len(ingest_guard._clock_offsets) == 7
        assert ingest_guard.clock_agrees_with_mesh(margin)
        for index in range(10, 20):
            ingest_guard.note_advert_clock(f"{index:064x}", T0 + 9 * DAY, T0)
        assert not ingest_guard.clock_agrees_with_mesh(margin)

    @pytest.mark.asyncio
    async def test_waiting_outbox_message_is_not_released_by_an_old_advert(
        self, test_db, monkeypatch
    ):
        from app.repository import dm_outbox as dm_outbox_repo
        from app.repository.dm_outbox import DmOutboxRepository
        from app.services.dm_outbox import is_due

        # The shared fixture does not cover this repository module.
        monkeypatch.setattr(dm_outbox_repo, "db", test_db)

        signer = _signer(26)
        key = bytes(signer.verify_key).hex()
        now = int(time.time())
        first = _advert_packet(_advert_payload(signer, timestamp=now - 5000, name="Golf"))
        await process_raw_packet(first, timestamp=now - 5000)
        second = _advert_packet(_advert_payload(signer, timestamp=now - 4000, name="Golf"))
        await process_raw_packet(second, timestamp=now - 4000)

        item = await DmOutboxRepository.create(
            contact_key=key,
            text="later",
            smaz=False,
            mode="when_heard",
            send_at=None,
            now=now - 100,
        )
        # The first advert again, after the message was queued.
        await process_raw_packet(
            _advert_packet(_advert_payload(signer, timestamp=now - 5000, name="Golf"), b"\x01"),
            timestamp=now - 50,
        )
        waiting = [i for i in await DmOutboxRepository.list_all() if i.id == item.id][0]
        assert waiting.heard_at is None
        assert not is_due(waiting, now)

        # A newer advert is a fresh sighting.
        fresh = _advert_packet(_advert_payload(signer, timestamp=now - 10, name="Golf"))
        await process_raw_packet(fresh, timestamp=now - 10)
        waiting = [i for i in await DmOutboxRepository.list_all() if i.id == item.id][0]
        assert waiting.heard_at == now - 10
        assert is_due(waiting, now)


# --------------------------------------------------------------------------
# Reading a direct message or PATH packet costs a fixed amount
# --------------------------------------------------------------------------


class TestBoundedDecrypt:
    @pytest.mark.asyncio
    async def test_candidates_are_capped_and_ranked(self, test_db):
        await _add_contacts(test_db, "ab", 200)
        favourite = "ab" + "f0" * 31
        partner = "ab" + "d0" * 31
        await ContactRepository.upsert(
            {"public_key": favourite, "name": "Fav", "type": 1, "last_seen": 10}
        )
        await ContactRepository.set_favorite(favourite, True)
        await ContactRepository.upsert(
            {"public_key": partner, "name": "Partner", "type": 1, "last_seen": 20}
        )
        await ContactRepository.update_last_contacted(partner, 30)
        # A short placeholder key is never a candidate.
        await ContactRepository.upsert({"public_key": "ab12cd34ef56", "name": "Prefix"})

        candidates = await ContactRepository.get_by_pubkey_first_byte("ab")
        assert len(candidates) == DM_CANDIDATE_LIMIT
        assert candidates[0].public_key == favourite
        assert candidates[1].public_key == partner
        # The rest: most recently heard first.
        rest = [c.last_seen for c in candidates[2:]]
        assert rest == sorted(rest, reverse=True)
        assert rest[0] == T0
        assert all(len(c.public_key) == 64 for c in candidates)

    @pytest.mark.asyncio
    async def test_unreadable_dm_costs_at_most_the_cap(self, test_db):
        await _add_contacts(test_db, "ab", 5000)
        priv, pub, getpub = _our_keys()
        with priv, pub, getpub:
            started = time.perf_counter()
            result = await process_raw_packet(_unreadable_dm_packet(0xAB), timestamp=T0)
            elapsed = time.perf_counter() - started

            assert result["decrypted"] is False
            first = key_agreement_count()
            assert 0 < first <= DM_CANDIDATE_LIMIT
            assert elapsed < 2.0

            # The same packet again, and another one from the same sender byte:
            # no key agreement is repeated.
            await process_raw_packet(_unreadable_dm_packet(0xAB), timestamp=T0 + 1)
            await process_raw_packet(_unreadable_dm_packet(0xAB, filler=0xCD), timestamp=T0 + 2)
            assert key_agreement_count() == first

    @pytest.mark.asyncio
    async def test_unreadable_path_packet_costs_at_most_the_cap(self, test_db):
        await _add_contacts(test_db, "cd", 5000)
        payload = bytes([OUR_PUB[0], 0xCD, 0x12, 0x34]) + b"\xab" * 16
        packet = bytes([(PayloadType.PATH << 2) | RouteType.DIRECT, 0]) + payload
        priv, pub, getpub = _our_keys()
        with priv, pub, getpub:
            started = time.perf_counter()
            await process_raw_packet(packet, timestamp=T0)
            assert time.perf_counter() - started < 2.0
            first = key_agreement_count()
            assert 0 < first <= DM_CANDIDATE_LIMIT

            other = bytes([(PayloadType.PATH << 2) | RouteType.DIRECT, 0]) + (
                bytes([OUR_PUB[0], 0xCD, 0x56, 0x78]) + b"\xcd" * 16
            )
            await process_raw_packet(other, timestamp=T0 + 1)
            assert key_agreement_count() == first

    @pytest.mark.asyncio
    async def test_a_favourite_is_still_read_among_thousands(self, test_db):
        _their_priv, their_pub = _identity(31)
        first_byte = f"{their_pub[0]:02x}"
        await _add_contacts(test_db, first_byte, 3000)
        await ContactRepository.upsert(
            {"public_key": their_pub.hex(), "name": "Hotel", "type": 1, "last_seen": 5}
        )
        await ContactRepository.set_favorite(their_pub.hex(), True)

        priv, pub, getpub = _our_keys()
        with priv, pub, getpub:
            result = await process_raw_packet(
                _dm_packet(their_pub, "hello there", timestamp=T0), timestamp=T0
            )
        assert result["decrypted"] is True
        assert result["message"] == "hello there"
        assert key_agreement_count() <= DM_CANDIDATE_LIMIT

    @pytest.mark.asyncio
    async def test_shared_secret_is_derived_once_per_contact(self, test_db):
        _their_priv, their_pub = _identity(32)
        await ContactRepository.upsert({"public_key": their_pub.hex(), "name": "India", "type": 1})
        priv, pub, getpub = _our_keys()
        with priv, pub, getpub:
            for index in range(5):
                result = await process_raw_packet(
                    _dm_packet(their_pub, f"message {index}", timestamp=T0 + index),
                    timestamp=T0 + index,
                )
                assert result["decrypted"] is True
        assert key_agreement_count() == 1

    def test_shared_secret_cache_is_bounded(self):
        with patch.object(decoder, "SHARED_SECRET_CACHE_SIZE", 4):
            for seed in range(40, 50):
                decoder.cached_shared_secret(OUR_PRIV, _identity(seed)[1])
            assert len(decoder._shared_secret_cache) == 4

    @pytest.mark.asyncio
    async def test_name_lookups_are_capped(self, test_db):
        rows = [(f"{index:064x}", "Juliet", 1, index) for index in range(1, 101)]
        async with test_db.tx() as conn:
            await conn.executemany(
                "INSERT INTO contacts (public_key, name, type, last_seen) VALUES (?, ?, ?, ?)",
                rows,
            )
        favourite = f"{7:064x}"
        await ContactRepository.set_favorite(favourite, True)

        assert len(await ContactRepository.get_by_name("Juliet")) == NAME_LOOKUP_LIMIT
        trimmed = await ContactRepository.get_by_trimmed_name(" Juliet ")
        assert len(trimmed) == SIGNATURE_CANDIDATE_LIMIT
        assert trimmed[0].public_key == favourite
        # After the favourite: most recently heard first.
        assert [c.last_seen for c in trimmed[1:4]] == [100, 99, 98]
        # A unique name is still found as unique.
        await ContactRepository.upsert({"public_key": "aa" * 32, "name": "Kilo"})
        assert [c.public_key for c in await ContactRepository.get_by_name("Kilo")] == ["aa" * 32]


# --------------------------------------------------------------------------
# New contacts from adverts: hourly limit
# --------------------------------------------------------------------------


class TestNewContactLimit:
    @pytest.mark.asyncio
    async def test_limit_holds_and_known_contacts_are_still_updated(self, test_db):
        await _set_settings(advert_new_contacts_per_hour=5, auto_decrypt_dm_on_advert=False)
        signers = [_signer(100 + index) for index in range(8)]
        for index, signer in enumerate(signers):
            packet = _advert_packet(_advert_payload(signer, timestamp=1000, name=f"Lima{index}"))
            await process_raw_packet(packet, timestamp=T0 + index)

        stored = [await ContactRepository.get_by_key(bytes(s.verify_key).hex()) for s in signers]
        assert [c is not None for c in stored] == [True] * 5 + [False] * 3
        assert ingest_guard.new_contacts_skipped == 3

        snapshot = await ingest_guard.snapshot(5, 0)
        assert snapshot.new_contacts_last_hour == 5
        assert snapshot.new_contacts_skipped_last_hour == 3

        # A contact that exists is updated as before.
        update = _advert_packet(_advert_payload(signers[0], timestamp=2000, name="Lima0-new"))
        await process_raw_packet(update, timestamp=T0 + 100)
        contact = await ContactRepository.get_by_key(bytes(signers[0].verify_key).hex())
        assert contact is not None and contact.name == "Lima0-new"

    @pytest.mark.asyncio
    async def test_limit_also_holds_for_adverts_without_a_node_type(self, test_db):
        await _set_settings(advert_new_contacts_per_hour=2, auto_decrypt_dm_on_advert=False)
        for index in range(4):
            packet = _advert_packet(
                _advert_payload(
                    _signer(150 + index), timestamp=1000, name=f"Typeless{index}", role=0
                )
            )
            await process_raw_packet(packet, timestamp=T0 + index)
        assert len(await ContactRepository.get_all(limit=100)) == 2
        assert ingest_guard.new_contacts_skipped == 2

    @pytest.mark.asyncio
    async def test_zero_means_no_limit(self, test_db):
        await _set_settings(advert_new_contacts_per_hour=0, auto_decrypt_dm_on_advert=False)
        for index in range(12):
            packet = _advert_packet(
                _advert_payload(_signer(200 + index), timestamp=1000, name=f"Mike{index}")
            )
            await process_raw_packet(packet, timestamp=T0 + index)
        assert ingest_guard.new_contacts_skipped == 0
        assert len(await ContactRepository.get_all(limit=100)) == 12

    @pytest.mark.asyncio
    async def test_counters_are_served(self, test_db, client):
        await _set_settings(advert_new_contacts_per_hour=2, auto_decrypt_dm_on_advert=False)
        for index in range(3):
            packet = _advert_packet(
                _advert_payload(_signer(300 + index), timestamp=1000, name=f"Nov{index}")
            )
            await process_raw_packet(packet, timestamp=T0 + index)
        async with client as http:
            response = await http.get("/api/packets/mesh-health/ingest-limits")
        assert response.status_code == 200
        body = response.json()
        assert body["new_contacts_last_hour"] == 2
        assert body["new_contacts_per_hour_limit"] == 2
        assert body["new_contacts_skipped"] == 1

    @pytest.mark.asyncio
    async def test_settings_round_trip(self, test_db, client):
        async with client as http:
            current = (await http.get("/api/settings")).json()
            assert current["advert_new_contacts_per_hour"] == 500
            assert current["contact_cleanup_enabled"] is False
            updated = await http.patch(
                "/api/settings",
                json={"advert_new_contacts_per_hour": 120, "contact_cleanup_enabled": True},
            )
            assert updated.status_code == 200
            assert updated.json()["advert_new_contacts_per_hour"] == 120
            assert updated.json()["contact_cleanup_enabled"] is True
            refused = await http.patch("/api/settings", json={"advert_new_contacts_per_hour": -1})
            assert refused.status_code == 422


# --------------------------------------------------------------------------
# Optional cleanup of unused contacts
# --------------------------------------------------------------------------


class TestContactCleanup:
    NOW = T0 + 400 * DAY

    async def _stale(self, key: str, **fields) -> None:
        await ContactRepository.upsert(
            {
                "public_key": key,
                "name": fields.pop("name", "Oscar"),
                "type": 1,
                "last_seen": self.NOW - 40 * DAY,
                "last_advert": self.NOW - 40 * DAY,
                "first_seen": self.NOW - 90 * DAY,
                **fields,
            }
        )

    @pytest.mark.asyncio
    async def test_only_unused_unheard_contacts_go(self, test_db, captured_broadcasts):
        keys = {name: f"{index:02x}" * 32 for index, name in enumerate(self._cases(), start=1)}
        for key in keys.values():
            await self._stale(key)

        await ContactRepository.set_favorite(keys["favourite"], True)
        await ContactRepository.update_last_contacted(keys["written_to"], self.NOW - 39 * DAY)
        await MessageRepository.create(
            msg_type="PRIV",
            text="hi",
            conversation_key=keys["has_dm"],
            sender_timestamp=1,
            received_at=1,
        )
        await MessageRepository.create(
            msg_type="CHAN",
            text="Oscar: hi",
            conversation_key="AA" * 16,
            sender_timestamp=2,
            received_at=2,
            sender_key=keys["channel_sender"],
        )
        await ContactRepository.set_annotations(keys["nickname"], {"nickname": "Ozzy"})
        await ContactRepository.set_annotations(keys["notes"], {"notes": "garage roof"})
        await ContactRepository.set_annotations(keys["manual_location"], {"manual_lat": 52.0})
        await ContactRepository.set_annotations(keys["power_source"], {"power_source": "solar"})
        await ContactRepository.set_routing_override(keys["route_override"], "aabb", 2, 0)
        await ContactRepository.set_routing_override(keys["kept_route"], "cc", 1, 0)
        await ContactRepository.set_route_keep(keys["kept_route"], True)
        await ContactRepository.set_radio_policy(keys["pinned"], "pinned")
        await ContactRepository.touch_last_seen(keys["heard_recently"], self.NOW - 2 * DAY)
        await ContactPathOutcomeRepository.record_success(keys["delivery_result"], "aa", 1, 5, 100)
        async with test_db.tx() as conn:
            await conn.execute(
                "UPDATE contacts SET on_radio = 1 WHERE public_key = ?", (keys["on_radio"],)
            )
            await conn.execute(
                "INSERT INTO node_watches (public_key, rules, created_at) VALUES (?, '{}', 1)",
                (keys["watched"],),
            )
            await conn.execute(
                "UPDATE app_settings SET blocked_keys = ? WHERE id = 1",
                (f'["{keys["in_settings"]}"]',),
            )

        _, mock_broadcast = captured_broadcasts
        broadcasts = captured_broadcasts[0]
        with patch("app.services.contact_cleanup.broadcast_event", mock_broadcast):
            removed = await cleanup_unused_contacts(self.NOW)

        assert removed == 1
        left = {name for name, key in keys.items() if await ContactRepository.get_by_key(key)}
        assert left == set(keys) - {"unused"}
        assert [b for b in broadcasts if b["type"] == "contact_deleted"] == [
            {"type": "contact_deleted", "data": {"public_key": keys["unused"]}}
        ]

    @staticmethod
    def _cases() -> list[str]:
        return [
            "unused",
            "favourite",
            "written_to",
            "has_dm",
            "channel_sender",
            "nickname",
            "notes",
            "manual_location",
            "power_source",
            "route_override",
            "kept_route",
            "pinned",
            "on_radio",
            "heard_recently",
            "delivery_result",
            "watched",
            "in_settings",
        ]

    @pytest.mark.asyncio
    async def test_it_only_runs_when_switched_on(self, test_db):
        from app.services.retention_pruner import prune_once

        key = "0f" * 32
        await self._stale(key)
        assert (await AppSettingsRepository.get()).contact_cleanup_enabled is False
        result = await prune_once(self.NOW)
        assert "unused_contacts" not in result
        assert await ContactRepository.get_by_key(key) is not None

        await _set_settings(contact_cleanup_enabled=True)
        result = await prune_once(self.NOW)
        assert result["unused_contacts"] == 1
        assert await ContactRepository.get_by_key(key) is None


# --------------------------------------------------------------------------
# The search for old direct messages of new contacts
# --------------------------------------------------------------------------


class TestHistoricalScanBatches:
    @pytest.mark.asyncio
    async def test_many_new_adverts_start_a_bounded_number_of_scans(self, test_db):
        import asyncio

        await _set_settings(advert_new_contacts_per_hour=0)
        scans: list[int] = []

        async def fake_batch(_private_key, contacts):
            scans.append(len(contacts))
            return {}

        priv, pub, getpub = _our_keys()
        with (
            priv,
            pub,
            getpub,
            patch.object(pp, "AUTO_SCAN_BATCH_DELAY_SECONDS", 0.05),
            patch.object(pp, "AUTO_SCAN_RECHECK_SECONDS", 0.02),
            patch.object(pp, "AUTO_SCAN_MIN_INTERVAL_SECONDS", 0.2),
            patch.object(pp, "run_historical_dm_decryption_batch", side_effect=fake_batch),
        ):
            for index in range(300):
                packet = _advert_packet(
                    _advert_payload(_signer(1000 + index), timestamp=1000, name=f"P{index}")
                )
                await process_raw_packet(packet, timestamp=T0 + index)
            await asyncio.sleep(0.5)

            # New contacts came in faster than the search allows: it waits. Only
            # the contacts from before that point were searched, in a few passes.
            assert ingest_guard.auto_scan_paused(int(time.time()))
            during_rush = list(scans)
            assert len(during_rush) <= 4
            assert sum(during_rush) <= AUTO_SCAN_MAX_NEW_CONTACTS + 1
            assert 0 < pp.auto_scan_waiting_count() <= pp.AUTO_SCAN_MAX_WAITING
            assert ingest_guard.auto_scans_paused >= 1

            # Once the rush is over, one pass takes everyone who waits.
            ingest_guard._created.clear()
            await asyncio.sleep(0.5)
            assert len(scans) == len(during_rush) + 1
            assert scans[-1] <= pp.AUTO_SCAN_MAX_WAITING
            assert pp.auto_scan_waiting_count() == 0
            pp.reset_auto_scan_state()

    @pytest.mark.asyncio
    async def test_a_few_new_contacts_share_one_scan(self, test_db):
        import asyncio

        scans: list[list[str]] = []

        async def fake_batch(_private_key, contacts):
            scans.append([key for _, key, _ in contacts])
            return {}

        priv, pub, getpub = _our_keys()
        with (
            priv,
            pub,
            getpub,
            patch.object(pp, "AUTO_SCAN_BATCH_DELAY_SECONDS", 0.6),
            patch.object(pp, "AUTO_SCAN_MIN_INTERVAL_SECONDS", 0.01),
            patch.object(pp, "run_historical_dm_decryption_batch", side_effect=fake_batch),
        ):
            assert AUTO_SCAN_MAX_NEW_CONTACTS >= 5
            for index in range(5):
                packet = _advert_packet(
                    _advert_payload(_signer(2000 + index), timestamp=1000, name=f"Q{index}")
                )
                await process_raw_packet(packet, timestamp=T0 + index)
            await asyncio.sleep(1.0)
        assert len(scans) == 1
        assert len(scans[0]) == 5

    @pytest.mark.asyncio
    async def test_one_scan_derives_the_key_once_and_reads_matching_packets_only(self, test_db):
        _their_priv, their_pub = _identity(41)
        key_hex = their_pub.hex()
        await ContactRepository.upsert({"public_key": key_hex, "name": "Romeo", "type": 1})

        async def store(packet: bytes, ts: int) -> None:
            info = decoder.parse_packet(packet)
            assert info is not None
            from app.services.packet_decoded_fields import decoded_stat_fields

            await RawPacketRepository.create(
                packet, ts, payload_type=info.payload_type.name, **decoded_stat_fields(info)
            )

        # Direct messages from the contact, also behind a path and a transport route.
        for index in range(6):
            await store(_dm_packet(their_pub, f"old {index}", timestamp=T0 + index), T0 + index)
        await store(
            _dm_packet(their_pub, "via two hops", timestamp=T0 + 50, path=b"\x10\x20"), T0 + 50
        )
        transport = _dm_packet(their_pub, "transport", timestamp=T0 + 60)
        transport = (
            bytes([(PayloadType.TEXT_MESSAGE << 2) | RouteType.TRANSPORT_FLOOD])
            + b"\x01\x02\x03\x04"
            + transport[1:]
        )
        await store(transport, T0 + 60)
        # Packets from other senders: never handed to the scan.
        other_byte = (their_pub[0] + 1) % 256
        for index in range(40):
            await store(_unreadable_dm_packet(other_byte, filler=index), T0 + 100 + index)

        yielded = [
            row
            async for row in RawPacketRepository.stream_undecrypted_text_messages(
                source_bytes={their_pub[0]}
            )
        ]
        assert len(yielded) == 8

        decoder.reset_shared_secret_cache()
        with patch("app.websocket.broadcast_success"):
            counts = await pp.run_historical_dm_decryption_batch(
                OUR_PRIV, [(their_pub, key_hex, "Romeo")]
            )
        assert counts == {key_hex: 8}
        assert key_agreement_count() == 1
        messages = await MessageRepository.get_all(
            msg_type="PRIV", conversation_key=key_hex, limit=20
        )
        assert {m.text for m in messages} >= {"old 0", "via two hops", "transport"}

    @pytest.mark.asyncio
    async def test_waiting_set_is_capped(self, test_db):
        priv, pub, getpub = _our_keys()
        with priv, pub, getpub, patch.object(pp, "run_in_background") as background:
            background.side_effect = lambda coro: coro.close()
            for index in range(pp.AUTO_SCAN_MAX_WAITING + 50):
                await pp.start_historical_dm_decryption(None, f"{index:064x}", None, automatic=True)
            assert pp.auto_scan_waiting_count() == pp.AUTO_SCAN_MAX_WAITING
            # One worker for all of them.
            assert background.call_count == 1
        pp.reset_auto_scan_state()

    @pytest.mark.asyncio
    async def test_a_requested_scan_runs_at_once(self, test_db):
        import asyncio

        runs: list[str] = []

        async def fake_scan(_priv, _pub, key, _name=None):
            runs.append(key)

        # Even while new contacts pour in.
        for _ in range(AUTO_SCAN_MAX_NEW_CONTACTS + 5):
            ingest_guard.note_new_contact(int(time.time()))
        assert ingest_guard.auto_scan_paused(int(time.time()))

        priv, pub, getpub = _our_keys()
        with priv, pub, getpub, patch.object(pp, "run_historical_dm_decryption", fake_scan):
            await pp.start_historical_dm_decryption(None, "ab" * 32, "Sierra")
            for _ in range(5):
                await asyncio.sleep(0)
        assert runs == ["ab" * 32]


# --------------------------------------------------------------------------
# PATH packets
# --------------------------------------------------------------------------


class TestPathUpdates:
    async def _contact(self, seed: int) -> bytes:
        _priv, their_pub = _identity(seed)
        await ContactRepository.upsert({"public_key": their_pub.hex(), "name": "Tango", "type": 1})
        return their_pub

    @pytest.mark.asyncio
    async def test_a_path_packet_received_before_changes_nothing(self, test_db):
        their_pub = await self._contact(51)
        key = their_pub.hex()
        first = _path_packet(their_pub, path_bytes=b"\x11\x22")
        second = _path_packet(their_pub, path_bytes=b"\x33")
        priv, pub, getpub = _our_keys()
        with priv, pub, getpub:
            await process_raw_packet(first, timestamp=T0)
            await process_raw_packet(second, timestamp=T0 + 100)
            before = await ContactRepository.get_by_key(key)
            assert before is not None
            assert before.direct_path == "33"
            assert before.direct_path_updated_at == T0 + 100

            await process_raw_packet(first, timestamp=T0 + 5000)

        after = await ContactRepository.get_by_key(key)
        assert after is not None
        assert after.direct_path == "33"
        assert after.direct_path_len == 1
        assert after.direct_path_updated_at == T0 + 100
        assert after.last_seen == before.last_seen
        assert ingest_guard.route_updates_ignored == 1

    @pytest.mark.asyncio
    async def test_a_copy_right_after_is_not_counted(self, test_db):
        their_pub = await self._contact(56)
        packet = _path_packet(their_pub, path_bytes=b"\x11\x22")
        priv, pub, getpub = _our_keys()
        with priv, pub, getpub:
            await process_raw_packet(packet, timestamp=T0)
            await process_raw_packet(packet, timestamp=T0 + 3)
        contact = await ContactRepository.get_by_key(their_pub.hex())
        assert contact is not None
        assert contact.direct_path == "1122"
        assert contact.direct_path_updated_at == T0
        assert ingest_guard.route_updates_ignored == 0

    @pytest.mark.asyncio
    async def test_a_working_route_is_not_replaced_by_an_unasked_path(self, test_db):
        their_pub = await self._contact(52)
        key = their_pub.hex()
        await ContactRepository.update_direct_path(key, "aabb", 2, 0, updated_at=T0)
        await ContactPathOutcomeRepository.record_success(key, "aabb", 2, int(time.time()), 900)

        priv, pub, getpub = _our_keys()
        with priv, pub, getpub:
            await process_raw_packet(_path_packet(their_pub, path_bytes=b"\x77"), timestamp=T0 + 60)
        contact = await ContactRepository.get_by_key(key)
        assert contact is not None
        assert contact.direct_path == "aabb"
        assert contact.direct_path_updated_at == T0
        assert ingest_guard.route_updates_ignored == 1

    @pytest.mark.asyncio
    async def test_a_path_that_answers_our_message_is_applied(self, test_db, captured_broadcasts):
        their_pub = await self._contact(53)
        key = their_pub.hex()
        await ContactRepository.update_direct_path(key, "aabb", 2, 0, updated_at=T0)
        await ContactPathOutcomeRepository.record_success(key, "aabb", 2, int(time.time()), 900)
        message_id = await MessageRepository.create(
            msg_type="PRIV",
            text="ping",
            conversation_key=key,
            sender_timestamp=T0,
            received_at=T0,
            outgoing=True,
        )
        assert message_id is not None
        dm_ack_tracker.track_pending_ack("0a0b0c0d", message_id, 30000)

        _, mock_broadcast = captured_broadcasts
        priv, pub, getpub = _our_keys()
        packet = _path_packet(
            their_pub,
            path_bytes=b"\x77",
            extra_type=PayloadType.ACK,
            extra=bytes.fromhex("0a0b0c0d"),
        )
        with priv, pub, getpub, patch("app.packet_processor.broadcast_event", mock_broadcast):
            await process_raw_packet(packet, timestamp=T0 + 60)
        contact = await ContactRepository.get_by_key(key)
        assert contact is not None
        assert contact.direct_path == "77"
        assert contact.direct_path_updated_at == T0 + 60

    @pytest.mark.asyncio
    async def test_an_old_success_does_not_hold_a_route(self, test_db):
        their_pub = await self._contact(54)
        key = their_pub.hex()
        await ContactRepository.update_direct_path(key, "aabb", 2, 0, updated_at=T0)
        await ContactPathOutcomeRepository.record_success(
            key, "aabb", 2, int(time.time()) - 2 * pp.ROUTE_PROTECT_SECONDS, 900
        )
        priv, pub, getpub = _our_keys()
        with priv, pub, getpub:
            await process_raw_packet(_path_packet(their_pub, path_bytes=b"\x77"), timestamp=T0 + 60)
        contact = await ContactRepository.get_by_key(key)
        assert contact is not None
        assert contact.direct_path == "77"

    @pytest.mark.asyncio
    async def test_a_path_packet_leaves_a_kept_route_alone(self, test_db):
        their_pub = await self._contact(55)
        key = their_pub.hex()
        await ContactRepository.set_routing_override(key, "c1c2", 2, 0)
        await ContactRepository.set_route_keep(key, True)
        priv, pub, getpub = _our_keys()
        with priv, pub, getpub:
            await process_raw_packet(_path_packet(their_pub, path_bytes=b"\x77"), timestamp=T0)
        contact = await ContactRepository.get_by_key(key)
        assert contact is not None
        assert contact.route_keep is True
        assert contact.route_override_path == "c1c2"
        assert contact.effective_route_source == "override"
        assert contact.effective_route is not None and contact.effective_route.path == "c1c2"


# --------------------------------------------------------------------------
# Per-packet log lines
# --------------------------------------------------------------------------


class TestPacketWarnings:
    def test_throttle_lets_a_burst_through_and_counts_the_rest(self, caplog):
        logger = logging.getLogger("test.throttle")
        throttle = ThrottledLog(logger, burst=3, window_seconds=60)
        with caplog.at_level(logging.WARNING, logger="test.throttle"):
            written = [throttle.log("line %d", index) for index in range(50)]
        assert written.count(True) == 3
        assert len(caplog.records) == 3
        # The next window starts with one line that says how many were left out.
        throttle._window_start -= 61
        with caplog.at_level(logging.WARNING, logger="test.throttle"):
            throttle.log("line again")
        assert "47 similar lines" in caplog.text

    @pytest.mark.asyncio
    async def test_a_thousand_bad_adverts_write_few_lines(self, test_db, caplog):
        signer = _signer(61)
        with caplog.at_level(logging.WARNING):
            for index in range(1000):
                payload = bytearray(_advert_payload(signer, timestamp=1000 + index, name="Uniform"))
                payload[40] ^= 0xFF  # break the signature
                await process_raw_packet(_advert_packet(bytes(payload)), timestamp=T0 + index)
        lines = [r for r in caplog.records if "invalid signature" in r.getMessage()]
        assert 0 < len(lines) <= 5
        assert await ContactRepository.get_by_key(bytes(signer.verify_key).hex()) is None

    @pytest.mark.asyncio
    async def test_unreadable_packets_write_few_lines(self, test_db, caplog):
        with caplog.at_level(logging.WARNING):
            for index in range(300):
                # A reserved path byte: stored, but not parsed.
                await process_raw_packet(
                    bytes([0x11, 0xFF]) + index.to_bytes(4, "big"), timestamp=T0 + index
                )
        lines = [r for r in caplog.records if "Failed to parse" in r.getMessage()]
        assert len(lines) <= 5

    def test_out_of_range_positions_write_few_lines(self, caplog):
        signer = _signer(62)
        flags = 1 | 0x80 | 0x10
        with caplog.at_level(logging.WARNING):
            for index in range(300):
                app_data = (
                    bytes([flags])
                    + (2_000_000_000).to_bytes(4, "little", signed=True)
                    + (2_000_000_000).to_bytes(4, "little", signed=True)
                    + b"Victor"
                )
                public_key = bytes(signer.verify_key)
                ts = (1000 + index).to_bytes(4, "little")
                signature = signer.sign(public_key + ts + app_data).signature
                advert = parse_advertisement(public_key + ts + signature + app_data)
                assert advert is not None and advert.lat is None
        lines = [r for r in caplog.records if "nonsensical" in r.getMessage()]
        assert 0 < len(lines) <= 5


# --------------------------------------------------------------------------
# A rush of adverts from new keys
# --------------------------------------------------------------------------


class TestAdvertRush:
    @pytest.mark.asyncio
    async def test_reception_keeps_working(self, test_db, captured_broadcasts):
        import json
        from pathlib import Path

        fixtures = json.loads(
            (Path(__file__).parent / "fixtures" / "websocket_events.json").read_text(
                encoding="utf-8"
            )
        )
        channel_fixture = fixtures["channel_message"]
        await ChannelRepository.upsert(
            key=channel_fixture["channel_key_hex"].upper(),
            name=channel_fixture["channel_name"],
            is_hashtag=True,
        )
        _their_priv, their_pub = _identity(71)
        await ContactRepository.upsert(
            {"public_key": their_pub.hex(), "name": "Whiskey", "type": 1, "last_seen": 5}
        )
        await ContactRepository.update_last_contacted(their_pub.hex(), 5)
        known = _signer(72)
        known_key = bytes(known.verify_key).hex()
        await process_raw_packet(
            _advert_packet(_advert_payload(known, timestamp=1000, name="Xray")), timestamp=T0
        )

        priv, pub, getpub = _our_keys()
        _, mock_broadcast = captured_broadcasts
        with priv, pub, getpub, patch("app.packet_processor.broadcast_event", mock_broadcast):
            # 600 adverts from keys never seen before; the limit is 500 an hour.
            started = time.perf_counter()
            for index in range(600):
                packet = _advert_packet(
                    _advert_payload(_signer(5000 + index), timestamp=1000, name=f"Y{index}")
                )
                await process_raw_packet(packet, timestamp=T0 + 10 + index)
            rush_seconds = time.perf_counter() - started

            snapshot = await ingest_guard.snapshot(500, pp.auto_scan_waiting_count())
            assert snapshot.new_contacts_last_hour == 500
            assert snapshot.new_contacts_skipped == 101
            assert pp.auto_scan_waiting_count() <= pp.AUTO_SCAN_MAX_WAITING

            # A channel message, a direct message and an advert of a known node
            # are handled as on a quiet day.
            started = time.perf_counter()
            channel = await process_raw_packet(
                bytes.fromhex(channel_fixture["raw_packet_hex"]), timestamp=T0 + 1000
            )
            direct = await process_raw_packet(
                _dm_packet(their_pub, "still here", timestamp=T0 + 1001), timestamp=T0 + 1001
            )
            await process_raw_packet(
                _advert_packet(_advert_payload(known, timestamp=2000, name="Xray-2")),
                timestamp=T0 + 1002,
            )
            after_seconds = time.perf_counter() - started
            pp.reset_auto_scan_state()

        assert channel["decrypted"] is True
        assert direct["decrypted"] is True
        assert direct["message"] == "still here"
        contact = await ContactRepository.get_by_key(known_key)
        assert contact is not None and contact.name == "Xray-2"
        assert key_agreement_count() <= DM_CANDIDATE_LIMIT
        assert after_seconds < 2.0
        assert rush_seconds < 120.0
