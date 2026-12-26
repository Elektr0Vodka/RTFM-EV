"""Historical DM scans: no toast storm without a key, one scan per contact at a time."""

import asyncio
from unittest.mock import patch

import pytest

import app.packet_processor as pp

KEY = "ab" * 32


@pytest.fixture(autouse=True)
def _clear_pending():
    pp._historical_scans_pending.clear()
    yield
    pp._historical_scans_pending.clear()


@pytest.mark.asyncio
async def test_automatic_scan_without_a_key_does_not_warn_the_ui():
    with (
        patch.object(pp, "has_private_key", return_value=False),
        patch.object(pp, "broadcast_error") as warn,
    ):
        await pp.start_historical_dm_decryption(None, KEY, "Alice", automatic=True)
    warn.assert_not_called()


@pytest.mark.asyncio
async def test_requested_scan_without_a_key_still_warns():
    with (
        patch.object(pp, "has_private_key", return_value=False),
        patch.object(pp, "broadcast_error") as warn,
    ):
        await pp.start_historical_dm_decryption(None, KEY, "Alice")
    warn.assert_called_once()


@pytest.mark.asyncio
async def test_a_contact_already_queued_is_not_queued_again():
    started = asyncio.Event()
    release = asyncio.Event()
    runs: list[str] = []

    async def fake_scan(_priv, _pub, key, _name=None):
        runs.append(key)
        started.set()
        await release.wait()

    with (
        patch.object(pp, "has_private_key", return_value=True),
        patch.object(pp, "get_private_key", return_value=b"\x01" * 64),
        patch.object(pp, "run_historical_dm_decryption", side_effect=fake_scan),
    ):
        await pp.start_historical_dm_decryption(None, KEY, "Alice")
        await started.wait()
        await pp.start_historical_dm_decryption(None, KEY, "Alice")
        release.set()
        for _ in range(5):
            await asyncio.sleep(0)
        assert runs == [KEY]
        assert KEY not in pp._historical_scans_pending


async def _scan_one_packet(src_hash: str, dest_hash: str):
    """Run the scan over one stored packet that decrypts with the contact's key."""
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    async def packets(**_kwargs):
        yield 1, b"packet", 100

    created = AsyncMock(return_value=7)
    with (
        patch.object(pp, "derive_public_key", return_value=bytes.fromhex(KEY)),
        patch.object(pp, "_warm_shared_secrets", new=AsyncMock()),
        patch.object(pp.RawPacketRepository, "stream_undecrypted_text_messages", new=packets),
        patch.object(pp, "get_dm_hashes", return_value=(int(dest_hash, 16), int(src_hash, 16))),
        patch.object(
            pp,
            "try_decrypt_dm",
            return_value=SimpleNamespace(src_hash=src_hash, dest_hash=dest_hash),
        ),
        patch.object(pp, "parse_packet", return_value=None),
        patch.object(pp, "create_dm_message_from_decrypted", new=created),
        patch("app.websocket.broadcast_success"),
    ):
        await pp.run_historical_dm_decryption_batch(
            b"\x01" * 64, [(bytes.fromhex(KEY), KEY, "Alice")]
        )
    return created


@pytest.mark.asyncio
async def test_the_scan_stores_a_received_message_as_incoming():
    created = await _scan_one_packet(src_hash="ab", dest_hash="ab")

    assert created.await_args.kwargs["outgoing"] is False


@pytest.mark.asyncio
async def test_the_scan_stores_nothing_as_sent_by_us():
    # Sender byte ours, recipient byte not: what we sent is stored when it is
    # sent, never from a packet found later.
    created = await _scan_one_packet(src_hash="ab", dest_hash="11")

    created.assert_not_awaited()
