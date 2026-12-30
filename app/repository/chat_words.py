"""Storage for Learn from chat: the live learner's settings and held words."""

from __future__ import annotations

import json
import time
from dataclasses import dataclass, field
from typing import Literal

from app.chat_words import DEFAULT_EXCLUDE_CHANNELS
from app.database import db
from app.repository.messages import MessageRepository

LearnMode = Literal["review", "auto"]


@dataclass
class LearnerConfig:
    enabled: bool = False
    mode: LearnMode = "review"
    wordlist_id: int | None = None
    exclude_channels: list[str] = field(default_factory=lambda: list(DEFAULT_EXCLUDE_CHANNELS))
    cursor_id: int = 0
    words_added: int = 0
    last_run_at: int | None = None
    mentions_enabled: bool = True
    mentions_cursor_id: int = 0


@dataclass
class ChannelMessageRow:
    id: int
    text: str
    sender_name: str | None
    received_at: int
    channel_name: str | None


def _parse_channels(raw: str | None) -> list[str]:
    try:
        value = json.loads(raw) if raw else []
    except (json.JSONDecodeError, TypeError):
        return list(DEFAULT_EXCLUDE_CHANNELS)
    if not isinstance(value, list):
        return list(DEFAULT_EXCLUDE_CHANNELS)
    return [str(v) for v in value if isinstance(v, str)]


class ChatWordsRepository:
    @staticmethod
    async def get_config() -> LearnerConfig:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT enabled, mode, wordlist_id, exclude_channels, cursor_id, "
                "words_added, last_run_at, mentions_enabled, mentions_cursor_id "
                "FROM chat_word_learner WHERE id = 1"
            ) as cursor:
                row = await cursor.fetchone()
        if row is None:
            return LearnerConfig()
        mode: LearnMode = "auto" if row["mode"] == "auto" else "review"
        return LearnerConfig(
            enabled=bool(row["enabled"]),
            mode=mode,
            wordlist_id=row["wordlist_id"],
            exclude_channels=_parse_channels(row["exclude_channels"]),
            cursor_id=int(row["cursor_id"] or 0),
            words_added=int(row["words_added"] or 0),
            last_run_at=row["last_run_at"],
            mentions_enabled=bool(row["mentions_enabled"]),
            mentions_cursor_id=int(row["mentions_cursor_id"] or 0),
        )

    @staticmethod
    async def save_config(config: LearnerConfig) -> None:
        async with db.tx() as conn:
            await conn.execute(
                "INSERT INTO chat_word_learner (id, enabled, mode, wordlist_id, exclude_channels, "
                "cursor_id, words_added, last_run_at, mentions_enabled, mentions_cursor_id) "
                "VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
                "ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, mode = excluded.mode, "
                "wordlist_id = excluded.wordlist_id, exclude_channels = excluded.exclude_channels, "
                "cursor_id = excluded.cursor_id, words_added = excluded.words_added, "
                "last_run_at = excluded.last_run_at, mentions_enabled = excluded.mentions_enabled, "
                "mentions_cursor_id = excluded.mentions_cursor_id",
                (
                    int(config.enabled),
                    config.mode,
                    config.wordlist_id,
                    json.dumps(config.exclude_channels),
                    config.cursor_id,
                    config.words_added,
                    config.last_run_at,
                    int(config.mentions_enabled),
                    config.mentions_cursor_id,
                ),
            )

    @staticmethod
    async def max_message_id() -> int:
        async with db.readonly() as conn:
            async with conn.execute("SELECT COALESCE(MAX(id), 0) FROM messages") as cursor:
                row = await cursor.fetchone()
        return int(row[0]) if row else 0

    @staticmethod
    async def channel_messages(
        *,
        after_id: int,
        limit: int,
        since: int | None = None,
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
    ) -> list[ChannelMessageRow]:
        """Received channel messages after ``after_id``, oldest first.

        Own messages and rows with a decoded picture or app payload are left out.
        So are messages a filter flagged (spam, repeats, malformed, a hidden
        name, a listed bot) and messages of the blocked senders given here
        (the chat's own rule, ``_build_blocked_incoming_clause``): what is kept
        out of chat teaches no words either.
        """
        sql = (
            "SELECT m.id, m.text, m.sender_name, m.received_at, c.name AS channel_name "
            "FROM messages m LEFT JOIN channels c ON c.key = m.conversation_key "
            "WHERE m.type = 'CHAN' AND m.outgoing = 0 AND m.app_payload IS NULL AND m.id > ? "
            "AND m.spam = 0 AND m.duplicate = 0 AND m.malformed = 0 "
            "AND m.name_filtered = 0 AND m.bot = 0"
        )
        params: list[object] = [after_id]
        blocked_sql, blocked_params = MessageRepository._build_blocked_incoming_clause(
            "m", blocked_keys, blocked_names
        )
        if blocked_sql:
            sql += f" AND {blocked_sql}"
            params.extend(blocked_params)
        if since is not None:
            sql += " AND m.received_at >= ?"
            params.append(since)
        sql += " ORDER BY m.id LIMIT ?"
        params.append(limit)
        async with db.readonly() as conn:
            async with conn.execute(sql, params) as cursor:
                rows = await cursor.fetchall()
        return [
            ChannelMessageRow(
                id=int(r["id"]),
                text=r["text"] or "",
                sender_name=r["sender_name"],
                received_at=int(r["received_at"] or 0),
                channel_name=r["channel_name"],
            )
            for r in rows
        ]

    @staticmethod
    async def held_words() -> dict[str, str]:
        """Every held word and its status (``pending`` or ``rejected``)."""
        async with db.readonly() as conn:
            async with conn.execute("SELECT word, status FROM chat_words") as cursor:
                rows = await cursor.fetchall()
        return {r["word"]: r["status"] for r in rows}

    @staticmethod
    async def hold(words: dict[str, tuple[int, int, str | None]]) -> None:
        """Hold words for review: ``word -> (mentions, last_seen, channel)``.

        A word already pending gets its mentions added and its last channel
        updated; a rejected word stays rejected.
        """
        if not words:
            return
        async with db.tx() as conn:
            for word, (mentions, seen_at, channel) in words.items():
                await conn.execute(
                    "INSERT INTO chat_words (word, status, mentions, first_seen, last_seen, channel) "
                    "VALUES (?, 'pending', ?, ?, ?, ?) "
                    "ON CONFLICT(word) DO UPDATE SET "
                    "mentions = chat_words.mentions + excluded.mentions, "
                    "last_seen = MAX(chat_words.last_seen, excluded.last_seen), "
                    "channel = COALESCE(excluded.channel, chat_words.channel) "
                    "WHERE chat_words.status = 'pending'",
                    (word, mentions, seen_at, seen_at, channel),
                )

    @staticmethod
    async def pending(limit: int) -> tuple[list[dict], int]:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT word, mentions, first_seen, last_seen, channel FROM chat_words "
                "WHERE status = 'pending' ORDER BY mentions DESC, last_seen DESC, word LIMIT ?",
                (limit,),
            ) as cursor:
                rows = await cursor.fetchall()
            async with conn.execute(
                "SELECT COUNT(*) FROM chat_words WHERE status = 'pending'"
            ) as cursor:
                total_row = await cursor.fetchone()
        return [dict(r) for r in rows], int(total_row[0]) if total_row else 0

    @staticmethod
    async def pending_count() -> int:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT COUNT(*) FROM chat_words WHERE status = 'pending'"
            ) as cursor:
                row = await cursor.fetchone()
        return int(row[0]) if row else 0

    @staticmethod
    async def known_mention_names(names: list[str]) -> set[str]:
        """Which of these ``#channel`` names already have a row."""
        known: set[str] = set()
        async with db.readonly() as conn:
            for start in range(0, len(names), 500):
                chunk = names[start : start + 500]
                marks = ", ".join("?" * len(chunk))
                async with conn.execute(
                    f"SELECT name FROM chat_channel_mentions WHERE name IN ({marks})", chunk
                ) as cursor:
                    known.update(r["name"] for r in await cursor.fetchall())
        return known

    @staticmethod
    async def forget(words: list[str]) -> None:
        """Drop held words (they went into a wordlist)."""
        if not words:
            return
        async with db.tx() as conn:
            await conn.executemany("DELETE FROM chat_words WHERE word = ?", [(w,) for w in words])

    @staticmethod
    async def reject(words: list[str]) -> None:
        """Mark words as turned down, so the learner and scans skip them."""
        if not words:
            return
        now = int(time.time())
        async with db.tx() as conn:
            await conn.executemany(
                "INSERT INTO chat_words (word, status, mentions, first_seen, last_seen) "
                "VALUES (?, 'rejected', 0, ?, ?) "
                "ON CONFLICT(word) DO UPDATE SET status = 'rejected'",
                [(w, now, now) for w in words],
            )

    @staticmethod
    async def clear_rejected() -> int:
        async with db.tx() as conn:
            async with conn.execute("DELETE FROM chat_words WHERE status = 'rejected'") as cursor:
                return cursor.rowcount or 0

    # --- #channel mentions --------------------------------------------------

    @staticmethod
    async def record_mentions(mentions: dict[str, tuple[int, int, str | None, str]]) -> None:
        """Count mentions: ``name -> (count, last_seen, source_channel, last_message)``."""
        if not mentions:
            return
        async with db.tx() as conn:
            for name, (count, seen_at, source, message) in mentions.items():
                await conn.execute(
                    "INSERT INTO chat_channel_mentions "
                    "(name, mentions, first_seen, last_seen, source_channel, last_message) "
                    "VALUES (?, ?, ?, ?, ?, ?) "
                    "ON CONFLICT(name) DO UPDATE SET "
                    "mentions = chat_channel_mentions.mentions + excluded.mentions, "
                    "first_seen = MIN(chat_channel_mentions.first_seen, excluded.first_seen), "
                    "last_seen = MAX(chat_channel_mentions.last_seen, excluded.last_seen), "
                    "source_channel = CASE WHEN excluded.last_seen >= chat_channel_mentions.last_seen "
                    "THEN excluded.source_channel ELSE chat_channel_mentions.source_channel END, "
                    "last_message = CASE WHEN excluded.last_seen >= chat_channel_mentions.last_seen "
                    "THEN excluded.last_message ELSE chat_channel_mentions.last_message END",
                    (name, count, seen_at, seen_at, source, message),
                )

    @staticmethod
    async def mentions() -> list[dict]:
        """Every mentioned name, most mentioned first, with ``known`` set when a
        stored channel has exactly that hashtag name."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT m.name, m.mentions, m.first_seen, m.last_seen, m.source_channel, "
                "m.last_message, EXISTS (SELECT 1 FROM channels c "
                "WHERE c.name = '#' || m.name) AS known "
                "FROM chat_channel_mentions m ORDER BY m.mentions DESC, m.last_seen DESC, m.name"
            ) as cursor:
                rows = await cursor.fetchall()
        return [{**dict(r), "known": bool(r["known"])} for r in rows]

    @staticmethod
    async def mention_name_count() -> int:
        async with db.readonly() as conn:
            async with conn.execute("SELECT COUNT(*) FROM chat_channel_mentions") as cursor:
                row = await cursor.fetchone()
        return int(row[0]) if row else 0

    @staticmethod
    async def mention_names() -> list[str]:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT name FROM chat_channel_mentions ORDER BY mentions DESC, last_seen DESC, name"
            ) as cursor:
                rows = await cursor.fetchall()
        return [r["name"] for r in rows]
