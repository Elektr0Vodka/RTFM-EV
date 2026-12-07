"""Node watch (migration _184): watched nodes, raised conditions, push switch."""

from __future__ import annotations

import json
import time
from dataclasses import dataclass
from typing import Any

from app.database import db
from app.models import NodeWatchEvent, NodeWatchRules, NodeWatchSettingsModel


@dataclass(frozen=True)
class WatchRow:
    """A watch joined with what the evaluator needs from its contact."""

    public_key: str
    rules: NodeWatchRules
    created_at: int
    name: str | None
    type: int
    last_seen: int | None
    battery_chemistry: str | None


def _load_json(raw: Any) -> dict[str, Any]:
    if not raw:
        return {}
    try:
        loaded = json.loads(raw)
    except (TypeError, ValueError):
        return {}
    return loaded if isinstance(loaded, dict) else {}


def _rules(raw: Any) -> NodeWatchRules:
    try:
        return NodeWatchRules(**_load_json(raw))
    except ValueError:
        return NodeWatchRules()


_EVENT_COLUMNS = (
    "e.id, e.public_key, c.name AS name, e.kind, e.value, e.detail, e.notified, "
    "e.fired_at, e.cleared_at, e.clear_value"
)


def _row_to_event(row: Any) -> NodeWatchEvent:
    return NodeWatchEvent(
        id=row["id"],
        public_key=row["public_key"],
        name=row["name"],
        kind=row["kind"],
        value=row["value"],
        detail=_load_json(row["detail"]),
        notified=bool(row["notified"]),
        fired_at=row["fired_at"],
        cleared_at=row["cleared_at"],
        clear_value=row["clear_value"],
    )


class NodeWatchRepository:
    @staticmethod
    async def list_watches(public_key: str | None = None) -> list[WatchRow]:
        where = "WHERE w.public_key = ?" if public_key else ""
        params = (public_key.lower(),) if public_key else ()
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT w.public_key, w.rules, w.created_at, c.name, c.type, c.last_seen, "
                "c.battery_chemistry "
                "FROM node_watches w JOIN contacts c ON c.public_key = w.public_key "
                f"{where} ORDER BY COALESCE(c.name, w.public_key) COLLATE NOCASE",
                params,
            ) as cursor:
                rows = await cursor.fetchall()
        return [
            WatchRow(
                public_key=row["public_key"],
                rules=_rules(row["rules"]),
                created_at=row["created_at"],
                name=row["name"],
                type=int(row["type"] or 0),
                last_seen=row["last_seen"],
                battery_chemistry=row["battery_chemistry"],
            )
            for row in rows
        ]

    @staticmethod
    async def upsert(public_key: str, rules: NodeWatchRules) -> None:
        """Watch a node, or replace its rules (``created_at`` stays)."""
        async with db.tx() as conn:
            async with conn.execute(
                "INSERT INTO node_watches (public_key, rules, created_at) VALUES (?, ?, ?) "
                "ON CONFLICT(public_key) DO UPDATE SET rules = excluded.rules",
                (public_key.lower(), json.dumps(rules.model_dump()), int(time.time())),
            ):
                pass

    @staticmethod
    async def delete(public_key: str) -> bool:
        """Stop watching. Open events are closed (kept as history). False if not watched."""
        key = public_key.lower()
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute("DELETE FROM node_watches WHERE public_key = ?", (key,)) as cur:
                removed = cur.rowcount > 0
            async with conn.execute(
                "UPDATE node_watch_events SET cleared_at = ? "
                "WHERE public_key = ? AND cleared_at IS NULL",
                (now, key),
            ):
                pass
        return removed

    @staticmethod
    async def open_events(public_key: str | None = None) -> list[NodeWatchEvent]:
        where = "AND e.public_key = ?" if public_key else ""
        params = (public_key.lower(),) if public_key else ()
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_EVENT_COLUMNS} FROM node_watch_events e "
                "LEFT JOIN contacts c ON c.public_key = e.public_key "
                f"WHERE e.cleared_at IS NULL {where} ORDER BY e.fired_at, e.id",
                params,
            ) as cursor:
                rows = await cursor.fetchall()
        return [_row_to_event(row) for row in rows]

    @staticmethod
    async def last_fired(public_key: str, kind: str) -> int | None:
        """When this (node, kind) was last raised, open or not (for the re-alert cooldown)."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT MAX(fired_at) AS t FROM node_watch_events WHERE public_key = ? AND kind = ?",
                (public_key.lower(), kind),
            ) as cursor:
                row = await cursor.fetchone()
        return int(row["t"]) if row and row["t"] is not None else None

    @staticmethod
    async def fire(
        *,
        public_key: str,
        kind: str,
        value: float | None,
        detail: dict[str, Any],
        notified: bool,
        fired_at: int,
    ) -> NodeWatchEvent | None:
        """Store a raised condition. None when one is already open (the re-alert guard)."""
        key = public_key.lower()
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT 1 FROM node_watch_events "
                "WHERE public_key = ? AND kind = ? AND cleared_at IS NULL",
                (key, kind),
            ) as cursor:
                if await cursor.fetchone() is not None:
                    return None
            async with conn.execute(
                "INSERT INTO node_watch_events "
                "(public_key, kind, value, detail, notified, fired_at) VALUES (?, ?, ?, ?, ?, ?)",
                (key, kind, value, json.dumps(detail), 1 if notified else 0, fired_at),
            ) as cursor:
                new_id = cursor.lastrowid
            async with conn.execute(
                f"SELECT {_EVENT_COLUMNS} FROM node_watch_events e "
                "LEFT JOIN contacts c ON c.public_key = e.public_key WHERE e.id = ?",
                (new_id,),
            ) as cursor:
                row = await cursor.fetchone()
        return _row_to_event(row) if row else None

    @staticmethod
    async def clear(event_id: int, *, cleared_at: int, clear_value: float | None) -> None:
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE node_watch_events SET cleared_at = ?, clear_value = ? "
                "WHERE id = ? AND cleared_at IS NULL",
                (cleared_at, clear_value, event_id),
            ):
                pass

    @staticmethod
    async def list_events(
        *, public_key: str | None = None, limit: int = 200
    ) -> list[NodeWatchEvent]:
        """Newest first."""
        where = "WHERE e.public_key = ?" if public_key else ""
        params: tuple[Any, ...] = (public_key.lower(),) if public_key else ()
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_EVENT_COLUMNS} FROM node_watch_events e "
                "LEFT JOIN contacts c ON c.public_key = e.public_key "
                f"{where} ORDER BY e.fired_at DESC, e.id DESC LIMIT ?",
                (*params, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [_row_to_event(row) for row in rows]

    @staticmethod
    async def relay_contact_keys() -> list[str]:
        """Keys of every known repeater and room server (for prefix uniqueness)."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT public_key FROM contacts WHERE type IN (2, 3)"
            ) as cursor:
                return [row["public_key"] for row in await cursor.fetchall()]

    @staticmethod
    async def get_settings() -> NodeWatchSettingsModel:
        async with db.readonly() as conn:
            async with conn.execute("SELECT node_watch FROM app_settings WHERE id = 1") as cursor:
                row = await cursor.fetchone()
        try:
            return NodeWatchSettingsModel(**_load_json(row["node_watch"] if row else None))
        except ValueError:
            return NodeWatchSettingsModel()

    @staticmethod
    async def put_settings(settings: NodeWatchSettingsModel) -> NodeWatchSettingsModel:
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE app_settings SET node_watch = ? WHERE id = 1",
                (json.dumps(settings.model_dump()),),
            ):
                pass
        return settings
