"""RawPacketRepository.get_oldest_undecrypted: correct result, and a query plan
that walks the timestamp index instead of every undecrypted row.

The health check (REST and WebSocket) runs this query. Through the
message_id index it read every undecrypted row (87% of a 150k-row live table)
and took 2 to 29 s; through the timestamp index it stops at the first match.
"""

import pytest

from app.repository.raw_packets import OLDEST_UNDECRYPTED_SQL, RawPacketRepository


async def _link_to_message(test_db, timestamp: int) -> None:
    # Synthetic link: FK enforcement off so the test needs no real message row.
    await test_db.conn.execute("PRAGMA foreign_keys = OFF")
    await test_db.conn.execute(
        "UPDATE raw_packets SET message_id = 42 WHERE timestamp = ?", (timestamp,)
    )
    await test_db.conn.execute("PRAGMA foreign_keys = ON")
    await test_db.conn.commit()


@pytest.mark.asyncio
async def test_none_when_no_packets(test_db):
    assert await RawPacketRepository.get_oldest_undecrypted() is None


@pytest.mark.asyncio
async def test_none_when_every_packet_is_decrypted(test_db):
    await RawPacketRepository.create(b"\x01only-row", 1000)
    await _link_to_message(test_db, 1000)

    assert await RawPacketRepository.get_oldest_undecrypted() is None


@pytest.mark.asyncio
async def test_skips_older_decrypted_packets(test_db):
    await RawPacketRepository.create(b"\x01decrypted", 1000)
    await RawPacketRepository.create(b"\x02undecrypted-a", 2000)
    await RawPacketRepository.create(b"\x03undecrypted-b", 3000)
    await _link_to_message(test_db, 1000)

    assert await RawPacketRepository.get_oldest_undecrypted() == 2000


@pytest.mark.asyncio
async def test_query_plan_uses_timestamp_index(test_db):
    async with test_db.conn.execute(f"EXPLAIN QUERY PLAN {OLDEST_UNDECRYPTED_SQL}") as cur:
        plan = " | ".join(str(row["detail"]) for row in await cur.fetchall())

    assert "idx_raw_packets_timestamp" in plan, plan
    assert "idx_raw_packets_message_id" not in plan, plan
