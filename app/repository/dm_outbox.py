"""DM outbox (migration _194): direct messages waiting to be sent later."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.database import db

OutboxMode = Literal["when_heard", "at_time"]
OutboxState = Literal["waiting", "sending", "failed"]

ACTIVE_STATES: tuple[OutboxState, ...] = ("waiting", "sending")


class OutboxItem(BaseModel):
    """One direct message waiting in the outbox."""

    id: int
    contact_key: str = Field(description="Public key of the contact (64-char hex)")
    contact_name: str | None = Field(default=None, description="Contact name, when known")
    text: str
    smaz: bool = Field(default=False, description="Send compressed when that is smaller")
    mode: OutboxMode = Field(description="when_heard: on the next reception; at_time: at send_at")
    send_at: int | None = Field(default=None, description="Unix time to send at (at_time)")
    state: OutboxState
    attempt_count: int = Field(description="Tries made so far")
    max_attempts: int = Field(default=0, description="Tries before the message is given up")
    next_attempt_at: int | None = Field(
        default=None, description="Earliest Unix time of the next try after a failed one"
    )
    forced: bool = Field(default=False, description="Send now was asked")
    last_attempt_at: int | None = None
    last_error: str | None = None
    message_id: int | None = Field(default=None, description="Chat row of the latest try")
    created_at: int
    # Internal to the worker: receptions after this moment release a when_heard item.
    heard_after: int = Field(default=0, exclude=True)
    # When the contact was last freshly sighted after heard_after (None: not yet).
    heard_at: int | None = Field(default=None, exclude=True)


# A fresh sighting of the contact after ``heard_after``, for waiting when_heard
# rows only. It is either a new incoming direct message from the contact, or an
# advert whose own (signed) timestamp is newer than every advert of that contact
# stored up to ``heard_after``. Without such an earlier advert the advert's own
# timestamp has to be later than ``heard_after`` itself. An advert that is not
# newer than what was already received is not a sighting.
_HEARD_AT = """
    CASE WHEN o.mode = 'when_heard' AND o.state = 'waiting' THEN MAX(
        COALESCE((
            SELECT MAX(m.received_at) FROM messages m
            WHERE m.type = 'PRIV' AND m.conversation_key = o.contact_key
              AND m.outgoing = 0 AND m.received_at > o.heard_after
        ), 0),
        COALESCE((
            SELECT MAX(a.first_seen) FROM advert_events a
            WHERE a.public_key = o.contact_key AND a.first_seen > o.heard_after
              AND a.sender_timestamp > COALESCE((
                  SELECT MAX(b.sender_timestamp) FROM advert_events b
                  WHERE b.public_key = o.contact_key AND b.first_seen <= o.heard_after
              ), o.heard_after)
        ), 0)
    ) END AS heard_at
"""

_SELECT = (
    f"SELECT o.id, o.contact_key, c.name AS contact_name, {_HEARD_AT}, "
    "o.text, o.smaz, o.mode, o.send_at, o.state, o.attempt_count, o.next_attempt_at, "
    "o.heard_after, o.forced, o.last_attempt_at, o.last_error, o.message_id, o.created_at "
    "FROM dm_outbox o LEFT JOIN contacts c ON c.public_key = o.contact_key"
)


def _row_to_item(row: Any) -> OutboxItem:
    return OutboxItem(
        id=row["id"],
        contact_key=row["contact_key"],
        contact_name=row["contact_name"],
        heard_at=row["heard_at"] or None,
        text=row["text"],
        smaz=bool(row["smaz"]),
        mode=row["mode"],
        send_at=row["send_at"],
        state=row["state"],
        attempt_count=row["attempt_count"],
        next_attempt_at=row["next_attempt_at"],
        heard_after=row["heard_after"],
        forced=bool(row["forced"]),
        last_attempt_at=row["last_attempt_at"],
        last_error=row["last_error"],
        message_id=row["message_id"],
        created_at=row["created_at"],
    )


class DmOutboxRepository:
    @staticmethod
    async def list_all() -> list[OutboxItem]:
        """Every outbox row, oldest first."""
        async with db.readonly() as conn:
            async with conn.execute(f"{_SELECT} ORDER BY o.id") as cursor:
                rows = await cursor.fetchall()
        return [_row_to_item(row) for row in rows]

    @staticmethod
    async def get(item_id: int) -> OutboxItem | None:
        async with db.readonly() as conn:
            async with conn.execute(f"{_SELECT} WHERE o.id = ?", (item_id,)) as cursor:
                row = await cursor.fetchone()
        return _row_to_item(row) if row else None

    @staticmethod
    async def count_for_contact(contact_key: str) -> int:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT COUNT(*) FROM dm_outbox WHERE contact_key = ?", (contact_key.lower(),)
            ) as cursor:
                row = await cursor.fetchone()
        return int(row[0]) if row else 0

    @staticmethod
    async def active_contact_keys() -> list[str]:
        """Contacts with a message still waiting or on air, oldest message first."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT contact_key, MIN(id) AS first_id FROM dm_outbox "
                "WHERE state IN ('waiting', 'sending') GROUP BY contact_key ORDER BY first_id"
            ) as cursor:
                rows = await cursor.fetchall()
        return [row["contact_key"] for row in rows]

    @staticmethod
    async def create(
        *,
        contact_key: str,
        text: str,
        smaz: bool,
        mode: OutboxMode,
        send_at: int | None,
        now: int,
    ) -> OutboxItem:
        async with db.tx() as conn:
            async with conn.execute(
                "INSERT INTO dm_outbox "
                "(contact_key, text, smaz, mode, send_at, state, heard_after, created_at) "
                "VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?)",
                (contact_key.lower(), text, int(smaz), mode, send_at, now, now),
            ) as cursor:
                item_id = cursor.lastrowid
        item = await DmOutboxRepository.get(int(item_id or 0))
        assert item is not None
        return item

    @staticmethod
    async def delete(item_id: int) -> bool:
        async with db.tx() as conn:
            async with conn.execute("DELETE FROM dm_outbox WHERE id = ?", (item_id,)) as cursor:
                return cursor.rowcount > 0

    @staticmethod
    async def mark_sending(item_id: int, *, message_id: int, now: int) -> None:
        """A try went to the radio: count it and wait for its ACK."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE dm_outbox SET state = 'sending', attempt_count = attempt_count + 1, "
                "forced = 0, message_id = ?, last_attempt_at = ?, next_attempt_at = NULL, "
                "last_error = NULL WHERE id = ?",
                (message_id, now, item_id),
            ):
                pass

    @staticmethod
    async def mark_try_failed(
        item_id: int,
        *,
        state: OutboxState,
        attempt_count: int,
        next_attempt_at: int | None,
        last_error: str,
        now: int,
    ) -> None:
        """Store the outcome of a failed try: back to waiting, or failed for good."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE dm_outbox SET state = ?, attempt_count = ?, next_attempt_at = ?, "
                "forced = 0, last_error = ?, last_attempt_at = ?, heard_after = ? WHERE id = ?",
                (state, attempt_count, next_attempt_at, last_error, now, now, item_id),
            ):
                pass

    @staticmethod
    async def rearm_when_heard(contact_key: str, *, now: int) -> None:
        """After a failed try, the contact's other when_heard messages wait for a new reception."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE dm_outbox SET heard_after = ? "
                "WHERE contact_key = ? AND mode = 'when_heard' AND state = 'waiting'",
                (now, contact_key.lower()),
            ):
                pass

    @staticmethod
    async def force(item_id: int) -> bool:
        """Send now: due at once, with a fresh set of tries when it had failed."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE dm_outbox SET forced = 1, next_attempt_at = NULL, "
                "attempt_count = CASE WHEN state = 'failed' THEN 0 ELSE attempt_count END, "
                "state = 'waiting' WHERE id = ? AND state IN ('waiting', 'failed')",
                (item_id,),
            ) as cursor:
                return cursor.rowcount > 0
