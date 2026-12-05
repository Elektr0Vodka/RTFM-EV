"""Translate cache (migration _177): one row per (message, target language, model)."""

import time

from app.database import db
from app.models import MessageTranslation


class MessageTranslationRepository:
    @staticmethod
    async def get(message_id: int, target: str, model: str) -> MessageTranslation | None:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT message_id, target, model, text, same_language, created_at "
                "FROM message_translations WHERE message_id = ? AND target = ? AND model = ?",
                (message_id, target, model),
            ) as cursor:
                row = await cursor.fetchone()
        if row is None:
            return None
        return MessageTranslation(
            message_id=row["message_id"],
            target=row["target"],
            model=row["model"],
            text=row["text"],
            same_language=bool(row["same_language"]),
            created_at=row["created_at"],
            cached=True,
        )

    @staticmethod
    async def put(
        message_id: int, target: str, model: str, text: str, same_language: bool
    ) -> MessageTranslation | None:
        """Store a translation. None when the message no longer exists."""
        created_at = int(time.time())
        async with db.tx() as conn:
            async with conn.execute("SELECT 1 FROM messages WHERE id = ?", (message_id,)) as cur:
                if await cur.fetchone() is None:
                    return None
            async with conn.execute(
                "INSERT INTO message_translations "
                "(message_id, target, model, text, same_language, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?) "
                "ON CONFLICT(message_id, target, model) DO UPDATE SET "
                "text = excluded.text, same_language = excluded.same_language, "
                "created_at = excluded.created_at",
                (message_id, target, model, text, 1 if same_language else 0, created_at),
            ):
                pass
        return MessageTranslation(
            message_id=message_id,
            target=target,
            model=model,
            text=text,
            same_language=same_language,
            created_at=created_at,
            cached=False,
        )
