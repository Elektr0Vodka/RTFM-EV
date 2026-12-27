"""Tests for migration 216: the connected radio's firmware is a source of its own."""

import json

import aiosqlite

from app.migrations._203_create_event_marks import migrate as marks
from app.migrations._209_create_event_sources import migrate as sources
from app.migrations._216_own_firmware_event_source import migrate


async def _install(conn, *, enabled: int, state: str) -> None:
    await marks(conn)
    await sources(conn)
    await conn.execute(
        "INSERT INTO event_sources (id, enabled, since, lang, state) "
        "VALUES ('firmware', ?, 50, 'nl', ?)",
        (enabled, state),
    )
    await conn.executemany(
        "INSERT INTO event_marks (category_id, title, starts_at, source, source_ref, deleted, "
        "created_at, updated_at) VALUES (1, 't', 5, ?, ?, ?, 5, 5)",
        [
            ("auto:firmware", "own:100", 0),
            ("auto:firmware", "own:200", 1),
            ("auto:firmware", "abababababababab:100", 0),
            ("auto:radio_settings", "own:100", 0),
        ],
    )


async def _all(conn, query: str) -> list:
    return [tuple(row) for row in await (await conn.execute(query)).fetchall()]


_OWN = "SELECT enabled, since, lang, state FROM event_sources WHERE id = 'own_firmware'"


async def test_who_had_firmware_on_keeps_both():
    seen = {"cd" * 32: "v1.18.0"}
    async with aiosqlite.connect(":memory:") as conn:
        await _install(conn, enabled=1, state=json.dumps({"seen": seen, "history_id": 7}))
        await migrate(conn)
        ((enabled, since, lang, state),) = await _all(conn, _OWN)
        assert (enabled, since, lang, json.loads(state)) == (1, 50, "nl", {"seen": seen})
        assert await _all(
            conn, "SELECT source, source_ref, deleted FROM event_marks ORDER BY id"
        ) == [
            ("auto:own_firmware", "own:100", 0),
            ("auto:own_firmware", "own:200", 1),
            ("auto:firmware", "abababababababab:100", 0),
            ("auto:radio_settings", "own:100", 0),
        ]
        # Switched off since: a second run does not switch it on again.
        await conn.execute("UPDATE event_sources SET enabled = 0 WHERE id = 'own_firmware'")
        await migrate(conn)
        assert (await _all(conn, _OWN))[0][0] == 0


async def test_off_stays_off():
    async with aiosqlite.connect(":memory:") as conn:
        await _install(conn, enabled=0, state="{}")
        await migrate(conn)
        assert await _all(conn, _OWN) == []


async def test_a_state_that_cannot_be_read_starts_empty():
    for state in ("not json", "[]", '{"seen": null}'):
        async with aiosqlite.connect(":memory:") as conn:
            await _install(conn, enabled=1, state=state)
            await migrate(conn)
            assert (await _all(conn, _OWN))[0][3] == '{"seen": {}}'


async def test_without_the_tables():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        assert await _all(conn, "SELECT name FROM sqlite_master") == []
