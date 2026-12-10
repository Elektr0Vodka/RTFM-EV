"""LinkEdgesRepository.window_edges: plan choice for narrow windows, same results."""

import pytest

from app.repository import link_edges as link_edges_module
from app.repository.link_edges import LinkEdgesRepository, WindowEdge

DAY = 86400
T0 = 1_700_000_000
SPAN_DAYS = 100

# The query as it was before the plan choice existed: the reference result.
_REFERENCE_SQL = """
SELECT a_pubkey, b_pubkey, hop_width,
       COUNT(DISTINCT raw_packet_id) AS n,
       MIN(ts) AS first_seen, MAX(ts) AS last_seen,
       MAX(CASE WHEN confidence IN ('unique', 'confirmed') THEN 1 ELSE 0 END) AS confident
FROM link_edge_events
WHERE 1 = 1{where}
GROUP BY a_pubkey, b_pubkey, hop_width
"""


def _key(e: WindowEdge) -> tuple[str, str, int]:
    return (e.a_pubkey, e.b_pubkey, e.hop_width)


def pk(prefix: str) -> str:
    return prefix + "0" * (64 - len(prefix))


async def _seed(dbi) -> None:
    pairs = [(pk("aa"), pk("bb")), (pk("aa"), pk("cc")), (pk("bb"), pk("dd"))]
    confidences = ("unique", "nearest", "confirmed", "ambiguous")
    rows = []
    packet = 0
    for day in range(SPAN_DAYS + 1):
        for k in range(6):
            packet += 1
            a, b = pairs[(day + k) % len(pairs)]
            ts = T0 + day * DAY + k * 3600
            for hop_width in (1, 2):
                rows.append((packet, ts, a, b, hop_width, confidences[(packet + hop_width) % 4]))
            # A second copy of the same packet on the same edge: counted once.
            rows.append((packet, ts + 1, a, b, 3, "nearest"))
    async with dbi.tx() as conn:
        await conn.executemany(
            "INSERT OR IGNORE INTO link_edge_events "
            "(raw_packet_id, ts, a_pubkey, b_pubkey, hop_width, confidence) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            rows,
        )


async def _reference(dbi, since, until) -> list[WindowEdge]:
    where, params = link_edges_module._window_sql(since, until)
    async with dbi.readonly() as conn:
        async with conn.execute(_REFERENCE_SQL.format(where=where), params) as cur:
            rows = await cur.fetchall()
    return sorted(
        (
            WindowEdge(
                a_pubkey=r["a_pubkey"],
                b_pubkey=r["b_pubkey"],
                hop_width=int(r["hop_width"]),
                count=int(r["n"]),
                first_seen=int(r["first_seen"]),
                last_seen=int(r["last_seen"]),
                confident=bool(r["confident"]),
            )
            for r in rows
        ),
        key=_key,
    )


async def _plan(dbi, since, until) -> str:
    async with dbi.readonly() as conn:
        sql, params = await link_edges_module._window_edges_query(conn, since, until)
        async with conn.execute(f"EXPLAIN QUERY PLAN {sql}", params) as cur:
            return " | ".join(str(r[3]) for r in await cur.fetchall())


END = T0 + SPAN_DAYS * DAY + 23 * 3600

WINDOWS = [
    (None, None),
    (END - DAY, None),
    (END - 7 * DAY, None),
    (END - 30 * DAY, None),
    (END - 70 * DAY, None),
    (T0 - DAY, None),
    (None, T0 + 10 * DAY),
    (T0 + 20 * DAY, T0 + 25 * DAY),
    (END + DAY, None),
    (T0 + 50 * DAY, T0 + 40 * DAY),
]


class TestWindowEdges:
    @pytest.mark.asyncio
    @pytest.mark.parametrize(("since", "until"), WINDOWS)
    async def test_same_rows_as_reference_query(self, test_db, since, until):
        await _seed(test_db)
        got = sorted(await LinkEdgesRepository.window_edges(since, until), key=_key)
        assert got == await _reference(test_db, since, until)

    @pytest.mark.asyncio
    async def test_empty_table(self, test_db):
        assert await LinkEdgesRepository.window_edges(T0, None) == []
        assert await LinkEdgesRepository.window_edges(None, None) == []

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        ("since", "until"),
        [(END - DAY, None), (END - 7 * DAY, None), (T0 + 20 * DAY, T0 + 25 * DAY)],
    )
    async def test_narrow_window_uses_ts_index(self, test_db, since, until):
        await _seed(test_db)
        assert "ix_link_edge_events_ts" in await _plan(test_db, since, until)

    @pytest.mark.asyncio
    @pytest.mark.parametrize(("since", "until"), [(None, None), (END - 70 * DAY, None)])
    async def test_wide_or_unwindowed_keeps_covering_index(self, test_db, since, until):
        await _seed(test_db)
        plan = await _plan(test_db, since, until)
        assert "ix_link_edge_events_ts" not in plan
        assert "ix_link_edge_events_group" in plan
