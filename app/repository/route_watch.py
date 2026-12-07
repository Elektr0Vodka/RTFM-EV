"""Route watch (migration _185): routes, day strip, alerts, push switch.

Also the read of stored receptions the evaluator matches against. Read and
write of local data only; nothing here transmits.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass
from typing import Any

from app.database import db
from app.models import RouteWatchDay, RouteWatchEvent, RouteWatchInput, RouteWatchSettingsModel
from app.route_watch import (
    Reception,
    RouteQuality,
    RouteSpec,
    RouteState,
    split_hops,
    worse_quality,
    worse_state,
)


@dataclass(frozen=True)
class RouteRow:
    """A stored route with its last judged result."""

    id: int
    name: str
    nodes: tuple[str, ...]
    match_width: int
    window_hours: int
    threshold: int
    clear_threshold: int
    max_hop_span: int
    max_path_length: int | None
    reversible: bool
    enabled: bool
    state: RouteState | None
    quality: RouteQuality | None
    matched: int | None
    judged_at: int | None
    created_at: int

    @property
    def spec(self) -> RouteSpec:
        return RouteSpec(
            nodes=self.nodes,
            match_width=self.match_width,
            window_hours=self.window_hours,
            threshold=self.threshold,
            clear_threshold=self.clear_threshold,
            max_hop_span=self.max_hop_span,
            max_path_length=self.max_path_length,
            reversible=self.reversible,
        )

    def as_input(self) -> RouteWatchInput:
        return RouteWatchInput(
            name=self.name,
            nodes=list(self.nodes),
            match_width=self.match_width,
            window_hours=self.window_hours,
            threshold=self.threshold,
            clear_threshold=self.clear_threshold,
            max_hop_span=self.max_hop_span,
            max_path_length=self.max_path_length,
            reversible=self.reversible,
            enabled=self.enabled,
        )


def _load_json(raw: Any) -> Any:
    if not raw:
        return None
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return None


def _nodes(raw: Any) -> tuple[str, ...]:
    loaded = _load_json(raw)
    if not isinstance(loaded, list):
        return ()
    return tuple(str(n).lower() for n in loaded if isinstance(n, str))


_ROUTE_COLUMNS = (
    "id, name, nodes, match_width, window_hours, threshold, clear_threshold, max_hop_span, "
    "max_path_length, reversible, enabled, state, quality, matched, judged_at, created_at"
)


def _row_to_route(row: Any) -> RouteRow:
    return RouteRow(
        id=row["id"],
        name=row["name"],
        nodes=_nodes(row["nodes"]),
        match_width=int(row["match_width"]),
        window_hours=int(row["window_hours"]),
        threshold=int(row["threshold"]),
        clear_threshold=int(row["clear_threshold"]),
        max_hop_span=int(row["max_hop_span"]),
        max_path_length=row["max_path_length"],
        reversible=bool(row["reversible"]),
        enabled=bool(row["enabled"]),
        state=row["state"],
        quality=row["quality"],
        matched=row["matched"],
        judged_at=row["judged_at"],
        created_at=row["created_at"],
    )


_EVENT_COLUMNS = (
    "e.id, e.route_id, r.name AS name, e.state, e.matched, e.detail, e.notified, "
    "e.fired_at, e.cleared_at, e.clear_matched"
)


def _row_to_event(row: Any) -> RouteWatchEvent:
    detail = _load_json(row["detail"])
    return RouteWatchEvent(
        id=row["id"],
        route_id=row["route_id"],
        name=row["name"],
        state=row["state"],
        matched=row["matched"],
        detail=detail if isinstance(detail, dict) else {},
        notified=bool(row["notified"]),
        fired_at=row["fired_at"],
        cleared_at=row["cleared_at"],
        clear_matched=row["clear_matched"],
    )


def _route_values(route: RouteWatchInput) -> tuple[Any, ...]:
    return (
        route.name,
        json.dumps([n.lower() for n in route.nodes]),
        route.match_width,
        route.window_hours,
        route.threshold,
        route.clear_threshold,
        route.max_hop_span,
        route.max_path_length,
        1 if route.reversible else 0,
        1 if route.enabled else 0,
    )


class RouteWatchRepository:
    # --- routes ---------------------------------------------------------------

    @staticmethod
    async def list_routes(
        route_id: int | None = None, *, enabled_only: bool = False
    ) -> list[RouteRow]:
        clauses: list[str] = []
        params: list[Any] = []
        if route_id is not None:
            clauses.append("id = ?")
            params.append(route_id)
        if enabled_only:
            clauses.append("enabled = 1")
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_ROUTE_COLUMNS} FROM route_watches {where} "
                "ORDER BY name COLLATE NOCASE, id",
                tuple(params),
            ) as cursor:
                rows = await cursor.fetchall()
        return [_row_to_route(row) for row in rows]

    @staticmethod
    async def get(route_id: int) -> RouteRow | None:
        routes = await RouteWatchRepository.list_routes(route_id)
        return routes[0] if routes else None

    @staticmethod
    async def create(route: RouteWatchInput, *, created_at: int | None = None) -> int:
        async with db.tx() as conn:
            async with conn.execute(
                "INSERT INTO route_watches (name, nodes, match_width, window_hours, threshold, "
                "clear_threshold, max_hop_span, max_path_length, reversible, enabled, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (*_route_values(route), created_at or int(time.time())),
            ) as cursor:
                return int(cursor.lastrowid or 0)

    @staticmethod
    async def update(route_id: int, route: RouteWatchInput, *, reset_judgement: bool) -> bool:
        """Replace a route's definition. ``reset_judgement``: the nodes or knobs
        changed, so the last judged state no longer applies (no alert compares
        against it, the day strip is cleared and open alerts close quietly)."""
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE route_watches SET name = ?, nodes = ?, match_width = ?, window_hours = ?, "
                "threshold = ?, clear_threshold = ?, max_hop_span = ?, max_path_length = ?, "
                "reversible = ?, enabled = ? WHERE id = ?",
                (*_route_values(route), route_id),
            ) as cursor:
                updated = cursor.rowcount > 0
            if updated and reset_judgement:
                async with conn.execute(
                    "UPDATE route_watches SET state = NULL, quality = NULL, matched = NULL, "
                    "judged_at = NULL WHERE id = ?",
                    (route_id,),
                ):
                    pass
                async with conn.execute(
                    "DELETE FROM route_watch_days WHERE route_id = ?", (route_id,)
                ):
                    pass
            if updated and (reset_judgement or not route.enabled):
                async with conn.execute(
                    "UPDATE route_watch_events SET cleared_at = ? "
                    "WHERE route_id = ? AND cleared_at IS NULL",
                    (now, route_id),
                ):
                    pass
        return updated

    @staticmethod
    async def delete(route_id: int) -> bool:
        async with db.tx() as conn:
            # Explicit deletes: do not rely on foreign_keys being on.
            for table in ("route_watch_days", "route_watch_events"):
                async with conn.execute(f"DELETE FROM {table} WHERE route_id = ?", (route_id,)):
                    pass
            async with conn.execute("DELETE FROM route_watches WHERE id = ?", (route_id,)) as cur:
                return cur.rowcount > 0

    @staticmethod
    async def set_judged(
        route_id: int, *, state: str, quality: str, matched: int, judged_at: int
    ) -> None:
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE route_watches SET state = ?, quality = ?, matched = ?, judged_at = ? "
                "WHERE id = ?",
                (state, quality, matched, judged_at, route_id),
            ):
                pass

    # --- day strip ------------------------------------------------------------

    @staticmethod
    async def record_day(
        route_id: int,
        day: str,
        *,
        matched: int,
        state: str | None = None,
        quality: str | None = None,
    ) -> None:
        """Keep the highest count and the worst state and quality seen for the day.

        The count only grows while receptions arrive and only shrinks when they
        are pruned, so the highest count is the day's count.
        """
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT matched, state, quality FROM route_watch_days "
                "WHERE route_id = ? AND day = ?",
                (route_id, day),
            ) as cursor:
                row = await cursor.fetchone()
            if row is not None:
                matched = max(matched, int(row["matched"] or 0))
                state = worse_state(row["state"], state)
                quality = worse_quality(row["quality"], quality)
            async with conn.execute(
                "INSERT INTO route_watch_days (route_id, day, matched, state, quality) "
                "VALUES (?, ?, ?, ?, ?) ON CONFLICT(route_id, day) DO UPDATE SET "
                "matched = excluded.matched, state = excluded.state, quality = excluded.quality",
                (route_id, day, matched, state, quality),
            ):
                pass

    @staticmethod
    async def days(route_ids: list[int], *, since_day: str) -> dict[int, list[RouteWatchDay]]:
        if not route_ids:
            return {}
        marks = ",".join("?" for _ in route_ids)
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT route_id, day, matched, state, quality FROM route_watch_days "
                f"WHERE route_id IN ({marks}) AND day >= ? ORDER BY day",
                (*route_ids, since_day),
            ) as cursor:
                rows = await cursor.fetchall()
        out: dict[int, list[RouteWatchDay]] = {}
        for row in rows:
            out.setdefault(row["route_id"], []).append(
                RouteWatchDay(
                    day=row["day"],
                    matched=row["matched"],
                    state=row["state"],
                    quality=row["quality"],
                )
            )
        return out

    @staticmethod
    async def prune_days(before_day: str) -> int:
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM route_watch_days WHERE day < ?", (before_day,)
            ) as cursor:
                return cursor.rowcount

    # --- events ---------------------------------------------------------------

    @staticmethod
    async def open_events() -> dict[int, RouteWatchEvent]:
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_EVENT_COLUMNS} FROM route_watch_events e "
                "LEFT JOIN route_watches r ON r.id = e.route_id "
                "WHERE e.cleared_at IS NULL ORDER BY e.fired_at, e.id"
            ) as cursor:
                rows = await cursor.fetchall()
        return {row["route_id"]: _row_to_event(row) for row in rows}

    @staticmethod
    async def last_fired(route_id: int) -> int | None:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT MAX(fired_at) AS t FROM route_watch_events WHERE route_id = ?",
                (route_id,),
            ) as cursor:
                row = await cursor.fetchone()
        return int(row["t"]) if row and row["t"] is not None else None

    @staticmethod
    async def fire(
        *,
        route_id: int,
        state: str,
        matched: int,
        detail: dict[str, Any],
        notified: bool,
        fired_at: int,
    ) -> RouteWatchEvent | None:
        """Store an alert. None when one is already open for the route."""
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT 1 FROM route_watch_events WHERE route_id = ? AND cleared_at IS NULL",
                (route_id,),
            ) as cursor:
                if await cursor.fetchone() is not None:
                    return None
            async with conn.execute(
                "INSERT INTO route_watch_events "
                "(route_id, state, matched, detail, notified, fired_at) VALUES (?, ?, ?, ?, ?, ?)",
                (route_id, state, matched, json.dumps(detail), 1 if notified else 0, fired_at),
            ) as cursor:
                new_id = cursor.lastrowid
            async with conn.execute(
                f"SELECT {_EVENT_COLUMNS} FROM route_watch_events e "
                "LEFT JOIN route_watches r ON r.id = e.route_id WHERE e.id = ?",
                (new_id,),
            ) as cursor:
                row = await cursor.fetchone()
        return _row_to_event(row) if row else None

    @staticmethod
    async def clear(event_id: int, *, cleared_at: int, clear_matched: int | None) -> None:
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE route_watch_events SET cleared_at = ?, clear_matched = ? "
                "WHERE id = ? AND cleared_at IS NULL",
                (cleared_at, clear_matched, event_id),
            ):
                pass

    @staticmethod
    async def list_events(*, route_id: int | None = None, limit: int = 50) -> list[RouteWatchEvent]:
        """Newest first."""
        where = "WHERE e.route_id = ?" if route_id is not None else ""
        params: tuple[Any, ...] = (route_id,) if route_id is not None else ()
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_EVENT_COLUMNS} FROM route_watch_events e "
                "LEFT JOIN route_watches r ON r.id = e.route_id "
                f"{where} ORDER BY e.fired_at DESC, e.id DESC LIMIT ?",
                (*params, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [_row_to_event(row) for row in rows]

    # --- inputs ---------------------------------------------------------------

    @staticmethod
    async def receptions(since: int, until: int) -> list[Reception]:
        """Stored copies with a path, observed in ``[since, until]``."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT observed_at, payload_hash, hash_size, hop_count, path_hex, "
                "raw_packet_id, payload_type, snr, rssi FROM packet_receptions "
                "WHERE observed_at >= ? AND observed_at <= ? AND hop_count > 0 "
                "AND path_hex IS NOT NULL",
                (since, until),
            ) as cursor:
                rows = await cursor.fetchall()
        out: list[Reception] = []
        for row in rows:
            hops = split_hops(row["path_hex"], int(row["hash_size"]), int(row["hop_count"]))
            if not hops:
                continue
            raw_hash = row["payload_hash"]
            payload_hash = raw_hash.hex() if isinstance(raw_hash, bytes) else str(raw_hash)
            out.append(
                Reception(
                    observed_at=int(row["observed_at"]),
                    payload_hash=payload_hash,
                    hash_size=int(row["hash_size"]),
                    hops=tuple(hops),
                    raw_packet_id=row["raw_packet_id"],
                    payload_type=row["payload_type"],
                    snr=row["snr"],
                    rssi=row["rssi"],
                )
            )
        return out

    @staticmethod
    async def relay_contacts() -> list[tuple[str, str | None]]:
        """``(public_key, name)`` of every known repeater and room server."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT public_key, name FROM contacts WHERE type IN (2, 3)"
            ) as cursor:
                return [(row["public_key"].lower(), row["name"]) for row in await cursor.fetchall()]

    @staticmethod
    async def contact_names(keys: list[str]) -> dict[str, str | None]:
        if not keys:
            return {}
        marks = ",".join("?" for _ in keys)
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT public_key, name FROM contacts WHERE public_key IN ({marks})",
                tuple(keys),
            ) as cursor:
                return {row["public_key"].lower(): row["name"] for row in await cursor.fetchall()}

    @staticmethod
    async def reception_retention_days() -> int | None:
        """``packet_reception_retention_days`` (0 = forever), None when unreadable."""
        try:
            async with db.readonly() as conn:
                async with conn.execute(
                    "SELECT packet_reception_retention_days AS d FROM app_settings WHERE id = 1"
                ) as cursor:
                    row = await cursor.fetchone()
        except Exception:
            return None
        return int(row["d"]) if row and row["d"] is not None else None

    # --- settings -------------------------------------------------------------

    @staticmethod
    async def get_settings() -> RouteWatchSettingsModel:
        async with db.readonly() as conn:
            async with conn.execute("SELECT route_watch FROM app_settings WHERE id = 1") as cursor:
                row = await cursor.fetchone()
        loaded = _load_json(row["route_watch"] if row else None)
        try:
            return RouteWatchSettingsModel(**(loaded if isinstance(loaded, dict) else {}))
        except ValueError:
            return RouteWatchSettingsModel()

    @staticmethod
    async def put_settings(settings: RouteWatchSettingsModel) -> RouteWatchSettingsModel:
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE app_settings SET route_watch = ? WHERE id = 1",
                (json.dumps(settings.model_dump()),),
            ):
                pass
        return settings
