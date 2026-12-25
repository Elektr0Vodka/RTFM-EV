"""LAN observers under load: our own radio's packets must not wait for theirs.

A real database file, packets at the highest rate the service lets through, the
table at its row limit so old rows go all the time, and our own reception through
the real packet processor next to it.
"""

import asyncio
import statistics
import time
from dataclasses import dataclass

import pytest

from app.database import Database
from app.lan_observer import service as service_module
from app.lan_observer.models import LanObserverSettingsUpdate
from app.lan_observer.repository import LanObserverRepository, PendingPacket
from app.lan_observer.service import LanObserverService
from app.main import _own_radio_has
from app.packet_processor import process_raw_packet
from tests.test_lan_observer_packets import encoded, packet_message, raw_packet, topic

BURST = service_module.PACKET_RATE_BURST
RATE = service_module.PACKET_RATE_PER_SECOND


@dataclass
class Result:
    alone: list[float]
    loaded: list[float]
    outcomes: dict[str, int]
    written: int
    batches: list[int]
    lock_ms: list[float]


async def on_disk(db: Database, path) -> None:
    """The ``test_db`` object keeps being the one every module uses, now with a file."""
    await db.disconnect()
    db.db_path = str(path)
    await db.connect()


async def fill(rows: int, key: str, viewpoints: bool) -> None:
    from app.lan_observer.messages import read_packet

    now = int(time.time())
    for start in range(0, rows, 1000):
        batch = [
            PendingPacket(key, now, read_packet(encoded(packet_message(raw_packet(n), key)), key))
            for n in range(10**9 + start, 10**9 + min(rows, start + 1000))
        ]
        for part in range(0, len(batch), 200):
            own = set() if viewpoints else None
            await LanObserverRepository.save_packets(batch[part : part + 200], own)


async def own_reception(start: int, seconds: float, per_second: int) -> list[float]:
    """Milliseconds from a received frame to it being stored and shown."""
    took = []
    for n in range(int(seconds * per_second)):
        began = time.perf_counter()
        await process_raw_packet(raw_packet(start + n, ["0a", "0b"]), snr=5.0, rssi=-90)
        took.append((time.perf_counter() - began) * 1000)
        await asyncio.sleep(max(0.0, 1 / per_second - (time.perf_counter() - began)))
    return took


async def run(
    db: Database,
    path,
    *,
    observers: int,
    seconds: float,
    rows: int,
    own: int,
    viewpoints: bool = False,
) -> Result:
    """``viewpoints``: hourly counts too, with our own radio asked per batch."""
    await on_disk(db, path)

    async def own_keys():
        return {"ee" * 32}

    keys = [f"{n:064x}" for n in range(1, observers + 1)]
    service = LanObserverService()

    async def no_reader(settings):
        await asyncio.Event().wait()

    service._read = no_reader  # type: ignore[method-assign]
    await service.start(own_keys, _own_radio_has)
    for key in keys:
        await service.add_observer(key, name=key[-4:], color=None, enabled=True)
    settings = {
        "enabled": True,
        "broker_host": "broker.lan",
        "read_packets": True,
        "viewpoints": viewpoints,
    }
    await service.save_settings(LanObserverSettingsUpdate(**settings, packet_max_rows=rows))
    await fill(rows, keys[0], viewpoints)

    result = Result(await own_reception(0, seconds, own), [], {}, 0, [], [])
    save = LanObserverRepository.save_packets

    async def measured(batch, own):
        began = time.perf_counter()
        new = await save(batch, own)
        result.lock_ms.append((time.perf_counter() - began) * 1000)
        result.batches.append(len(batch))
        result.written += len(new)
        return new

    async def observer(index: int, key: str) -> None:
        """Everything a catching-up observer may send at once, then the steady rate."""
        for n in range(BURST + int(seconds * RATE)):
            raw = raw_packet(10**12 * (index + 1) + n)
            outcome = await service.handle(topic(key), encoded(packet_message(raw, key)))
            result.outcomes[outcome] = result.outcomes.get(outcome, 0) + 1
            await asyncio.sleep(0 if n < BURST else 1 / RATE)

    async def prune_often() -> None:
        while True:
            await service.prune()
            await asyncio.sleep(0.5)

    LanObserverRepository.save_packets = staticmethod(measured)  # type: ignore[method-assign]
    pruning = asyncio.create_task(prune_often())
    try:
        loaded, *_ = await asyncio.gather(
            own_reception(10**6, seconds, own),
            *(observer(index, key) for index, key in enumerate(keys)),
        )
        result.loaded = loaded
    finally:
        pruning.cancel()
        await asyncio.gather(pruning, return_exceptions=True)
        await service.stop()
        await service.prune()
        LanObserverRepository.save_packets = staticmethod(save)  # type: ignore[method-assign]
    return result


@pytest.mark.asyncio
@pytest.mark.parametrize("viewpoints", [False, True])
async def test_our_own_reception_does_not_wait_for_the_observers(test_db, tmp_path, viewpoints):
    rows, seconds, observers = 1000, 3, 5
    result = await run(
        test_db,
        tmp_path / "load.db",
        observers=observers,
        seconds=seconds,
        rows=rows,
        own=20,
        viewpoints=viewpoints,
    )
    sent = observers * (BURST + seconds * RATE)
    assert sum(result.outcomes.values()) == sent
    assert set(result.outcomes) <= {"accepted", "rate_limited"}  # nothing lost for lack of room
    assert result.written == result.outcomes["accepted"]

    async with test_db.readonly() as conn:
        async with conn.execute(
            "SELECT (SELECT COUNT(*) FROM lan_receptions), (SELECT COUNT(*) FROM lan_packets), "
            "(SELECT COUNT(*) FROM raw_packets), "
            "(SELECT COALESCE(SUM(packets), 0) FROM lan_hourly_packets)"
        ) as cursor:
            *counts, counted = await cursor.fetchone()
    assert counts == [rows, rows, len(result.alone) + len(result.loaded)]
    # Every packet that was stored, those that are gone again included.
    assert counted == (rows + result.written if viewpoints else 0)
    assert max(result.batches) <= service_module.WRITE_ROWS
    # Far above what is measured (a few ms at the median). The slowest one is a commit
    # waiting for the disk, up to a second on a machine that is busy with other work.
    assert statistics.median(result.loaded) < 100
    assert max(result.loaded) < 5000
