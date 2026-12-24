"""Full contact keys, links from messages and message text stay out of the log."""

import logging
from unittest.mock import MagicMock

import httpx
import pytest

from app.config import clear_recent_log_lines, get_recent_log_lines, setup_logging
from app.decoder import DecryptedDirectMessage
from app.repository import ContactRepository, RawPacketRepository
from app.services import unfurl
from app.services.dm_ingest import ingest_decrypted_direct_message
from app.services.messages import create_message_from_decrypted

CHANNEL_KEY = "1F" * 8 + "A7" * 8
CONTACT_KEY = "ce" * 32
CHANNEL_TEXT = "meet at the old mill"
DM_TEXT = "the gate code is under the mat"


@pytest.fixture
def logs():
    setup_logging()
    clear_recent_log_lines()
    yield lambda: "\n".join(get_recent_log_lines())
    clear_recent_log_lines()


@pytest.mark.asyncio
@pytest.mark.parametrize("name", ["CarolContact", None])
async def test_unmasked_snapshot_holds_no_contact_key_or_text(logs, test_db, client, name):
    """With Anonymize off too: the statements themselves do not write these."""
    await ContactRepository.upsert({"public_key": CONTACT_KEY, "name": name, "type": 1})
    packet_id, _ = await RawPacketRepository.create(b"\x01\x02\x03", 1_757_500_000)

    # A packet each: a second message on a linked packet counts as a repeat.
    dm_packet_id, _ = await RawPacketRepository.create(b"\x04\x05\x06", 1_757_500_001)

    await create_message_from_decrypted(
        packet_id=packet_id,
        channel_key=CHANNEL_KEY,
        sender="Someone",
        message_text=CHANNEL_TEXT,
        timestamp=1_757_500_000,
        channel_name=None,
        broadcast_fn=MagicMock(),
    )
    stored = await ingest_decrypted_direct_message(
        packet_id=dm_packet_id,
        decrypted=DecryptedDirectMessage(
            timestamp=1_757_500_001, flags=0, message=DM_TEXT, dest_hash="0d", src_hash="ce"
        ),
        their_public_key=CONTACT_KEY,
        broadcast_fn=MagicMock(),
    )

    assert stored is not None

    payload = (await client.get("/api/debug?anonymize=false")).json()
    text = "\n".join(payload["logs"])

    assert "Stored direct message" in text
    assert CONTACT_KEY[:10] not in text.lower()
    assert CHANNEL_KEY[:10] not in text.upper()
    assert CHANNEL_TEXT not in text
    assert DM_TEXT not in text


def test_request_lines_shorten_keys_and_leave_out_links(logs):
    access = logging.getLogger("uvicorn.access")
    level = access.level
    access.setLevel(logging.INFO)
    try:
        for path in (
            f"/api/contacts/{CONTACT_KEY}/trace",
            f"/api/messages?type=CHAN&conversation_key={CHANNEL_KEY}&limit=5",
            "/api/unfurl?url=https%3A%2F%2Fexample.org%2Fgate",
            "/api/messages?q=old+mill&limit=5",
        ):
            access.info('%s - "%s %s HTTP/%s" %d', "127.0.0.1:5000", "GET", path, "1.1", 200)
    finally:
        access.setLevel(level)

    text = logs()

    assert f"/api/contacts/{CONTACT_KEY[:8]}.../trace" in text
    assert f"conversation_key={CHANNEL_KEY[:8]}...&limit=5" in text
    assert "/api/unfurl?url=***" in text
    assert "/api/messages?q=***&limit=5" in text
    assert "example.org" not in text and "old+mill" not in text


@pytest.mark.asyncio
async def test_a_preview_fetch_writes_no_address(logs, monkeypatch):
    monkeypatch.setattr(unfurl, "resolve_public_ip", lambda url: "93.184.216.34")
    unfurl._cache.clear()

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200, headers={"content-type": "text/html"}, content=b"<title>x</title>"
        )

    httpx_logger = logging.getLogger("httpx")
    level = httpx_logger.level
    httpx_logger.setLevel(logging.INFO)
    try:
        await unfurl.fetch_link_preview(
            "https://example.org/secret-page", transport=httpx.MockTransport(handler)
        )
        assert "secret-page" not in logs()

        # Other requests keep their line.
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            await client.get("https://example.org/other-page")
        assert "other-page" in logs()
    finally:
        httpx_logger.setLevel(level)
        unfurl._cache.clear()
