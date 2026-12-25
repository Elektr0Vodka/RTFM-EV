"""Distress alerts (migration _178): stored alerts and the detector switches."""

import json
import time
from typing import Any

from app.database import db
from app.models import DistressEvent, DistressSettingsModel

_COLUMNS = (
    "id, message_id, msg_type, conversation_key, conversation_name, sender_key, "
    "sender_name, kind, severity, codes, drill, alarm, throttled, lat, lon, battery, "
    "text, received_at, acknowledged_at"
)


def _row_to_event(row: Any) -> DistressEvent:
    codes = row["codes"] or ""
    return DistressEvent(
        id=row["id"],
        message_id=row["message_id"],
        msg_type=row["msg_type"],
        conversation_key=row["conversation_key"],
        conversation_name=row["conversation_name"],
        sender_key=row["sender_key"],
        sender_name=row["sender_name"],
        kind=row["kind"],
        severity=row["severity"],
        codes=codes.split(" ") if codes else [],
        drill=bool(row["drill"]),
        alarm=bool(row["alarm"]),
        throttled=bool(row["throttled"]),
        lat=row["lat"],
        lon=row["lon"],
        battery=row["battery"],
        text=row["text"],
        received_at=row["received_at"],
        acknowledged_at=row["acknowledged_at"],
    )


class DistressRepository:
    @staticmethod
    async def create(
        *,
        message_id: int | None,
        msg_type: str,
        conversation_key: str,
        conversation_name: str | None,
        sender_key: str | None,
        sender_name: str | None,
        kind: str,
        severity: int | None,
        codes: list[str],
        drill: bool,
        alarm: bool,
        throttled: bool,
        lat: float | None,
        lon: float | None,
        battery: int | None,
        text: str,
        received_at: int,
    ) -> DistressEvent | None:
        """Store an alert. None when this message already has one."""
        async with db.tx() as conn:
            async with conn.execute(
                "INSERT OR IGNORE INTO distress_events "
                "(message_id, msg_type, conversation_key, conversation_name, sender_key, "
                "sender_name, kind, severity, codes, drill, alarm, throttled, lat, lon, "
                "battery, text, received_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    message_id,
                    msg_type,
                    conversation_key,
                    conversation_name,
                    sender_key,
                    sender_name,
                    kind,
                    severity,
                    " ".join(codes),
                    1 if drill else 0,
                    1 if alarm else 0,
                    1 if throttled else 0,
                    lat,
                    lon,
                    battery,
                    text,
                    received_at,
                ),
            ) as cursor:
                if cursor.rowcount == 0:
                    return None
                new_id = cursor.lastrowid
            async with conn.execute(
                f"SELECT {_COLUMNS} FROM distress_events WHERE id = ?", (new_id,)
            ) as cursor:
                row = await cursor.fetchone()
        return _row_to_event(row) if row else None

    @staticmethod
    async def list_events(*, open_only: bool = False, limit: int = 200) -> list[DistressEvent]:
        """Newest first. ``open_only``: alarms nobody has acknowledged yet."""
        where = "WHERE alarm = 1 AND acknowledged_at IS NULL" if open_only else ""
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_COLUMNS} FROM distress_events {where} "
                "ORDER BY received_at DESC, id DESC LIMIT ?",
                (limit,),
            ) as cursor:
                rows = await cursor.fetchall()
        return [_row_to_event(row) for row in rows]

    @staticmethod
    async def acknowledge(event_id: int | None = None) -> list[int]:
        """Acknowledge one alert, or every open one (``event_id`` None). Returns the ids."""
        now = int(time.time())
        async with db.tx() as conn:
            if event_id is None:
                async with conn.execute(
                    "SELECT id FROM distress_events WHERE acknowledged_at IS NULL"
                ) as cursor:
                    ids = [row["id"] for row in await cursor.fetchall()]
            else:
                async with conn.execute(
                    "SELECT id FROM distress_events WHERE id = ? AND acknowledged_at IS NULL",
                    (event_id,),
                ) as cursor:
                    ids = [row["id"] for row in await cursor.fetchall()]
            if ids:
                marks = ",".join("?" for _ in ids)
                async with conn.execute(
                    f"UPDATE distress_events SET acknowledged_at = ? WHERE id IN ({marks})",
                    (now, *ids),
                ):
                    pass
        return ids

    @staticmethod
    async def sounded_since(since: int, until: int) -> list[tuple[str, str, int]]:
        """``(msg_type, conversation_key, received_at)`` of the open alarms that
        sounded, received after ``since`` and not after ``until``, and after
        the last acknowledge."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT msg_type, conversation_key, received_at FROM distress_events "
                "WHERE alarm = 1 AND throttled = 0 AND acknowledged_at IS NULL "
                "AND received_at > ? AND received_at <= ? "
                "AND received_at > COALESCE("
                "(SELECT MAX(acknowledged_at) FROM distress_events WHERE acknowledged_at <= ?), 0) "
                "ORDER BY received_at",
                (since, until, until),
            ) as cursor:
                rows = await cursor.fetchall()
        return [(r["msg_type"], r["conversation_key"], int(r["received_at"])) for r in rows]

    @staticmethod
    async def wrote_to(public_key: str) -> bool:
        """Whether this contact acknowledged a direct message the user sent.

        The acknowledgement is what counts: ``outgoing`` alone is also set for
        our own messages heard on air, which a received packet decides.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT 1 FROM messages WHERE type = 'PRIV' AND conversation_key = ? "
                "AND outgoing = 1 AND acked > 0 LIMIT 1",
                (public_key.lower(),),
            ) as cursor:
                return await cursor.fetchone() is not None

    @staticmethod
    async def mark_throttled(event_id: int) -> None:
        """Flag a just-stored alert as throttled (stored without siren or push)."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE distress_events SET throttled = 1 WHERE id = ?", (event_id,)
            ):
                pass

    @staticmethod
    async def exists(event_id: int) -> bool:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT 1 FROM distress_events WHERE id = ?", (event_id,)
            ) as cursor:
                return await cursor.fetchone() is not None

    @staticmethod
    async def get_settings() -> DistressSettingsModel:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT distress_alerts FROM app_settings WHERE id = 1"
            ) as cursor:
                row = await cursor.fetchone()
        raw: dict[str, Any] = {}
        if row and row["distress_alerts"]:
            try:
                loaded = json.loads(row["distress_alerts"])
                if isinstance(loaded, dict):
                    raw = loaded
            except (TypeError, ValueError):
                raw = {}
        try:
            return DistressSettingsModel(**raw)
        except ValueError:
            return DistressSettingsModel()

    @staticmethod
    async def put_settings(settings: DistressSettingsModel) -> DistressSettingsModel:
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE app_settings SET distress_alerts = ? WHERE id = 1",
                (json.dumps(settings.model_dump()),),
            ):
                pass
        return settings
