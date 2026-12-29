import asyncio
import json
import re
import time
from collections.abc import AsyncIterator, Collection, Sequence
from dataclasses import dataclass
from datetime import date, datetime, tzinfo
from typing import Any, Literal

from app.database import db
from app.mesh_names import name_keys, sql_name_key_expr
from app.models import (
    ContactAnalyticsHourlyBucket,
    ContactAnalyticsWeeklyBucket,
    Message,
    MessagePath,
    RadioStamp,
)

# Most routes stored per message. A busy flood can be heard over many routes;
# past this the list only grows without telling the user anything new.
MAX_STORED_PATHS = 64

# Characters of message text a chat list preview carries (the row shows one line).
PREVIEW_TEXT_CHARS = 100

# The name chat shows for a channel row: the stored sender, or for a row stored
# without one the "Sender: " prefix of its text (``reaction_payloads.channel_sender``).
_TEXT_SENDER = "substr(text, 1, instr(text, ': ') - 1)"
_SHOWN_SENDER = (
    "COALESCE(NULLIF(sender_name, ''), CASE WHEN instr(text, ': ') BETWEEN 2 AND 50 "
    f"AND instr({_TEXT_SENDER}, ':') = 0 THEN {_TEXT_SENDER} END)"
)


# Sort keys of the Mentions, Bookmarks and Search lists that order by a name.
NAME_SORTS = ("conversation", "sender")


def name_sort_expr(sort: str, message: str, channels: str, contacts: str) -> str:
    """SQL expression for a name sort: the conversation's name or the sender's name."""
    if sort == "conversation":
        return (
            f"COALESCE({channels}.name, {contacts}.name, {message}.conversation_key) COLLATE NOCASE"
        )
    return f"COALESCE({message}.sender_name, '') COLLATE NOCASE"


class MessageRepository:
    @dataclass
    class _SearchQuery:
        free_text: str
        user_terms: list[str]
        channel_terms: list[str]
        region_terms: list[str]

    _SEARCH_OPERATOR_RE = re.compile(
        r'(?<!\S)(user|channel|region):(?:"((?:[^"\\]|\\.)*)"|(\S+))',
        re.IGNORECASE,
    )

    @staticmethod
    def _contact_activity_filter(public_key: str) -> tuple[str, list[Any]]:
        lower_key = public_key.lower()
        return (
            "((type = 'PRIV' AND conversation_key = ?) OR (type = 'CHAN' AND sender_key = ?))",
            [lower_key, lower_key],
        )

    @staticmethod
    def _name_activity_filter(sender_name: str) -> tuple[str, list[Any]]:
        return "type = 'CHAN' AND sender_name = ?", [sender_name]

    @staticmethod
    def _parse_paths(paths_json: str | None) -> list[MessagePath] | None:
        """Parse paths JSON string to list of MessagePath objects."""
        if not paths_json:
            return None
        try:
            paths_data = json.loads(paths_json)
            return [MessagePath(**p) for p in paths_data]
        except (json.JSONDecodeError, TypeError, KeyError, ValueError):
            return None

    @staticmethod
    async def get_last_room_post(public_key: str, *, since: int = 0) -> tuple[int, int] | None:
        """``(sender_timestamp, received_at)`` of the last post stored from a room server.

        Room posts are the incoming signed messages (``txt_type`` 2) of the
        room's conversation; only those received at or after ``since`` count.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT sender_timestamp, received_at FROM messages
                WHERE type = 'PRIV' AND conversation_key = ? AND outgoing = 0
                  AND txt_type = 2 AND sender_timestamp IS NOT NULL AND received_at >= ?
                ORDER BY id DESC LIMIT 1
                """,
                (public_key.lower(), since),
            ) as cur:
                row = await cur.fetchone()
        if row is None:
            return None
        return int(row["sender_timestamp"]), int(row["received_at"])

    @staticmethod
    async def stored_channel_messages(
        texts: list[tuple[str, str, int]],
    ) -> set[tuple[str, str, int]]:
        """Which of these ``(channel key, text, sender_timestamp)`` are stored."""
        found: set[tuple[str, str, int]] = set()
        for start in range(0, len(texts), 200):
            part = texts[start : start + 200]
            async with db.readonly() as conn:
                async with conn.execute(
                    f"WITH asked(k, t, s) AS (VALUES {','.join(['(?, ?, ?)'] * len(part))}) "
                    "SELECT k, t, s FROM asked WHERE EXISTS (SELECT 1 FROM messages m "
                    "WHERE m.type = 'CHAN' AND m.conversation_key = k AND m.text = t "
                    "AND COALESCE(m.sender_timestamp, 0) = s)",
                    [value for text in part for value in text],
                ) as cursor:
                    found.update((row["k"], row["t"], row["s"]) for row in await cursor.fetchall())
        return found

    @staticmethod
    async def create(
        msg_type: str,
        text: str,
        received_at: int,
        conversation_key: str,
        sender_timestamp: int | None = None,
        path: str | None = None,
        path_len: int | None = None,
        rssi: int | None = None,
        snr: float | None = None,
        txt_type: int = 0,
        signature: str | None = None,
        outgoing: bool = False,
        send_status: str = "confirmed",
        sender_name: str | None = None,
        sender_key: str | None = None,
        transport_code: int | None = None,
        region: str | None = None,
        malformed: bool = False,
        malformed_reason: str | None = None,
        name_filtered: bool = False,
        bot: bool = False,
        cli_permitted: bool | None = None,
        radio_stamp: RadioStamp | None = None,
        smaz: bool = False,
        app_payload: bytes | None = None,
        reply_to_id: int | None = None,
        signature_status: str | None = None,
        signer_key: str | None = None,
        sent_here: bool = False,
    ) -> int | None:
        """Create a message, returning the ID or None if duplicate.

        ``sent_here`` (migration _207): True only from the app's own send path.
        ``outgoing`` is also set for one of our messages heard on air.

        ``app_payload`` keeps an MCOimg v3 picture (``0x13 | body``) with the row
        (migration _172).

        ``radio_stamp`` defaults to the radio's current settings (migration _160).

        ``signature_status`` / ``signer_key``: the MCMP v3 signature check
        (migration _179, ``app/signed_posts.py``).

        Uses INSERT OR IGNORE to handle the message dedup indexes:
        - channel messages dedupe by content/timestamp for echo reconciliation
        - incoming direct messages dedupe by conversation/text/timestamp so
          raw-packet and fallback observations merge onto one row

        The path parameter is converted to the paths JSON array format.
        """
        # Convert single path to paths array format
        paths_json = None
        if path is not None:
            entry: dict = {"path": path, "received_at": received_at}
            if path_len is not None:
                entry["path_len"] = path_len
            if rssi is not None:
                entry["rssi"] = rssi
            if snr is not None:
                entry["snr"] = snr
            paths_json = json.dumps([entry])

        # Normalize sender_key to lowercase so queries can match without LOWER().
        normalized_sender_key = sender_key.lower() if sender_key else sender_key
        if radio_stamp is None:
            from app import radio_stamp as radio_stamp_module

            radio_stamp = radio_stamp_module.current_radio_stamp()

        async with db.tx() as conn:
            async with conn.execute(
                """
                INSERT OR IGNORE INTO messages (type, conversation_key, text, sender_timestamp,
                                                received_at, paths, txt_type, signature, outgoing,
                                                send_status, sender_name, sender_key,
                                                transport_code, region, malformed,
                                                malformed_reason, name_filtered, bot,
                                                cli_permitted,
                                                radio_freq, radio_bw, radio_sf, radio_cr, smaz,
                                                app_payload, reply_to_id, signature_status,
                                                signer_key, sent_here)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                        ?, ?, ?)
                """,
                (
                    msg_type,
                    conversation_key,
                    text,
                    sender_timestamp,
                    received_at,
                    paths_json,
                    txt_type,
                    signature,
                    outgoing,
                    send_status,
                    sender_name,
                    normalized_sender_key,
                    transport_code,
                    region,
                    1 if malformed else 0,
                    malformed_reason,
                    1 if name_filtered else 0,
                    1 if bot else 0,
                    None if cli_permitted is None else (1 if cli_permitted else 0),
                    radio_stamp.freq if radio_stamp else None,
                    radio_stamp.bw if radio_stamp else None,
                    radio_stamp.sf if radio_stamp else None,
                    radio_stamp.cr if radio_stamp else None,
                    1 if smaz else 0,
                    app_payload,
                    reply_to_id,
                    signature_status,
                    signer_key,
                    1 if sent_here else 0,
                ),
            ) as cursor:
                rowcount = cursor.rowcount
                lastrowid = cursor.lastrowid
        # rowcount is 0 if INSERT was ignored due to UNIQUE constraint violation
        if rowcount == 0:
            return None
        return lastrowid

    @staticmethod
    async def set_spam(message_ids: list[int], spam: bool = True) -> list[int]:
        """Set or clear the spam flag; returns the ids whose flag actually changed."""
        if not message_ids:
            return []
        value = 1 if spam else 0
        changed: list[int] = []
        async with db.tx() as conn:
            for message_id in message_ids:
                async with conn.execute(
                    "UPDATE messages SET spam = ? WHERE id = ? AND spam != ?",
                    (value, message_id, value),
                ) as cursor:
                    if cursor.rowcount:
                        changed.append(message_id)
        return changed

    @staticmethod
    async def get_incoming_channel_senders() -> list[str]:
        """Every name chat shows on a stored incoming channel row (``_SHOWN_SENDER``)."""
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT DISTINCT {_SHOWN_SENDER} AS name FROM messages "
                "WHERE type = 'CHAN' AND outgoing = 0"
            ) as cursor:
                rows = await cursor.fetchall()
        return [row["name"] for row in rows if row["name"]]

    @staticmethod
    async def set_name_filtered(names: list[str]) -> int:
        """Flag incoming channel rows from exactly these senders and clear the rest.

        Returns how many rows changed.
        """
        matches = f"COALESCE({_SHOWN_SENDER} IN (SELECT value FROM json_each(?)), 0)"
        names_json = json.dumps(names)
        async with db.tx() as conn:
            async with conn.execute(
                f"UPDATE messages SET name_filtered = {matches} "
                f"WHERE type = 'CHAN' AND outgoing = 0 AND name_filtered != {matches}",
                (names_json, names_json),
            ) as cursor:
                return cursor.rowcount

    @staticmethod
    async def get_future_stamped_channel_rows() -> list[dict]:
        """Incoming channel text rows stamped after they were received.

        The only rows the malformed clock-ahead limit can change.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT id, text, sender_name, sender_timestamp, received_at, "
                "malformed, malformed_reason FROM messages "
                "WHERE type = 'CHAN' AND outgoing = 0 AND COALESCE(txt_type, 0) = 0 "
                "AND sender_timestamp IS NOT NULL AND sender_timestamp > received_at"
            ) as cursor:
                rows = await cursor.fetchall()
        return [dict(row) for row in rows]

    @staticmethod
    async def get_short_channel_rows(extra: int, after_id: int, limit: int) -> list[dict]:
        """Incoming channel text rows of at most ``extra`` characters besides the
        sender name, by id: those the short random text check can change."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT id, text, sender_name, sender_timestamp, received_at, "
                "malformed, malformed_reason FROM messages "
                "WHERE id > ? AND type = 'CHAN' AND outgoing = 0 AND COALESCE(txt_type, 0) = 0 "
                "AND LENGTH(text) - LENGTH(COALESCE(sender_name, '')) <= ? ORDER BY id LIMIT ?",
                (after_id, extra, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [dict(row) for row in rows]

    @staticmethod
    async def channel_texts_since(
        channel_keys: Sequence[str], since: int, limit: int
    ) -> list[tuple[int, str, str, str]]:
        """Incoming channel messages on these channels since ``since``, newest
        first: ``(received_at, sender name, text without the name, channel key)``."""
        keys = [key.upper() for key in channel_keys]
        if not keys:
            return []
        marks = ",".join("?" * len(keys))
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT received_at, sender_name, text, conversation_key FROM messages "
                "WHERE type = 'CHAN' AND received_at >= ? AND outgoing = 0 "
                "AND COALESCE(txt_type, 0) = 0 "
                f"AND UPPER(conversation_key) IN ({marks}) "
                "ORDER BY received_at DESC, id DESC LIMIT ?",
                (since, *keys, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        out = []
        for row in rows:
            sender, text = row["sender_name"] or "", row["text"] or ""
            if sender:
                text = text.removeprefix(f"{sender}: ")
            out.append((row["received_at"], sender, text, row["conversation_key"].upper()))
        return out

    @staticmethod
    async def set_malformed(updates: list[tuple[int, bool, str | None]]) -> int:
        """Write ``(id, malformed, malformed_reason)`` per row; returns rows written."""
        if not updates:
            return 0
        async with db.tx() as conn:
            await conn.executemany(
                "UPDATE messages SET malformed = ?, malformed_reason = ? WHERE id = ?",
                [(1 if flag else 0, reason, msg_id) for msg_id, flag, reason in updates],
            )
        return len(updates)

    @staticmethod
    async def set_duplicate(message_ids: list[int], duplicate: bool = True) -> list[int]:
        """Set or clear the duplicate marker; returns the ids whose marker actually changed."""
        if not message_ids:
            return []
        value = 1 if duplicate else 0
        changed: list[int] = []
        async with db.tx() as conn:
            for message_id in message_ids:
                async with conn.execute(
                    "UPDATE messages SET duplicate = ? WHERE id = ? AND duplicate != ?",
                    (value, message_id, value),
                ) as cursor:
                    if cursor.rowcount:
                        changed.append(message_id)
        return changed

    @staticmethod
    async def set_spam_outcomes(outcomes: list[tuple[int, str, str | None, bool]]) -> None:
        """Store what Spam Guard made of settled messages (migration _148).

        Each entry is ``(message_id, outcome, block_source, enforced)``. An id
        that no longer exists is skipped.
        """
        if not outcomes:
            return
        async with db.tx() as conn:
            await conn.executemany(
                "UPDATE messages SET spam_outcome = ?, spam_block = ?, spam_enforced = ? "
                "WHERE id = ?",
                [
                    (outcome, block, 1 if enforced else 0, message_id)
                    for message_id, outcome, block, enforced in outcomes
                ],
            )

    @staticmethod
    async def set_spam_label(message_id: int, label: str) -> None:
        """Store the user's own answer on a message: ``spam`` or ``genuine``."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE messages SET spam_label = ? WHERE id = ?", (label, message_id)
            ):
                pass

    @staticmethod
    async def add_path(
        message_id: int,
        path: str,
        received_at: int | None = None,
        path_len: int | None = None,
        rssi: int | None = None,
        snr: float | None = None,
    ) -> list[MessagePath]:
        """Add a new path to an existing message.

        This is used when a repeat/echo of a message arrives via a different route.
        Returns the updated list of paths.
        """
        ts = received_at if received_at is not None else int(time.time())

        # Atomic append: use json_insert to avoid read-modify-write race when
        # multiple duplicate packets arrive concurrently for the same message.
        entry: dict = {"path": path, "received_at": ts}
        if path_len is not None:
            entry["path_len"] = path_len
        if rssi is not None:
            entry["rssi"] = rssi
        if snr is not None:
            entry["snr"] = snr
        new_entry = json.dumps(entry)
        async with db.tx() as conn:
            async with conn.execute(
                """UPDATE messages SET paths = json_insert(
                    COALESCE(paths, '[]'), '$[#]', json(?)
                ) WHERE id = ?""",
                (new_entry, message_id),
            ):
                pass

            # Read back the full list for the return value, same transaction.
            async with conn.execute(
                "SELECT paths FROM messages WHERE id = ?", (message_id,)
            ) as cursor:
                row = await cursor.fetchone()
        if not row or not row["paths"]:
            return []

        try:
            all_paths = json.loads(row["paths"])
        except json.JSONDecodeError:
            return []

        return [MessagePath(**p) for p in all_paths]

    @staticmethod
    async def add_path_if_new(
        message_id: int,
        path: str,
        received_at: int | None = None,
        path_len: int | None = None,
        rssi: int | None = None,
        snr: float | None = None,
        *,
        max_paths: int = MAX_STORED_PATHS,
    ) -> tuple[list[MessagePath], bool]:
        """Add a path to a message unless it is already stored or the list is full.

        The same route heard again (a repeat of a repeat) adds nothing, and the
        list stops growing at ``max_paths``. Returns the stored paths and
        whether this path was added.
        """
        ts = received_at if received_at is not None else int(time.time())
        entry: dict = {"path": path, "received_at": ts}
        if path_len is not None:
            entry["path_len"] = path_len
        if rssi is not None:
            entry["rssi"] = rssi
        if snr is not None:
            entry["snr"] = snr
        new_entry = json.dumps(entry)
        async with db.tx() as conn:
            # One statement, so concurrent duplicates cannot both pass the checks.
            async with conn.execute(
                """UPDATE messages SET paths = json_insert(
                    COALESCE(paths, '[]'), '$[#]', json(?)
                ) WHERE id = ?
                  AND json_array_length(COALESCE(paths, '[]')) < ?
                  AND NOT EXISTS (
                      SELECT 1 FROM json_each(COALESCE(messages.paths, '[]'))
                      WHERE json_extract(json_each.value, '$.path') = ?
                  )""",
                (new_entry, message_id, max_paths, path),
            ) as cursor:
                added = cursor.rowcount > 0

            async with conn.execute(
                "SELECT paths FROM messages WHERE id = ?", (message_id,)
            ) as cursor:
                row = await cursor.fetchone()
        if not row or not row["paths"]:
            return [], added

        try:
            all_paths = json.loads(row["paths"])
        except json.JSONDecodeError:
            return [], added

        return [MessagePath(**p) for p in all_paths], added

    @staticmethod
    async def claim_prefix_messages(full_key: str) -> int:
        """Promote prefix-stored messages to the full conversation key.

        When a full key becomes known for a contact, any messages stored with
        only a prefix as conversation_key are updated to use the full key.
        """
        lower_key = full_key.lower()
        async with db.tx() as conn:
            async with conn.execute(
                """UPDATE messages SET conversation_key = ?,
                       sender_key = CASE
                           WHEN sender_key IS NOT NULL AND length(sender_key) < 64
                                AND ? LIKE sender_key || '%'
                           THEN ? ELSE sender_key END
                   WHERE type = 'PRIV' AND length(conversation_key) < 64
                   AND ? LIKE conversation_key || '%'
                   AND (
                       SELECT COUNT(*) FROM contacts
                       WHERE length(public_key) = 64
                         AND public_key LIKE messages.conversation_key || '%'
                   ) = 1""",
                (lower_key, lower_key, lower_key, lower_key),
            ) as cursor:
                rowcount = cursor.rowcount
        return rowcount

    @staticmethod
    async def backfill_channel_sender_key(public_key: str, name: str) -> int:
        """Backfill sender_key on channel messages that match a contact's name.

        When a contact becomes known (via advert, sync, or manual creation),
        any channel messages with a matching sender_name but no sender_key
        are updated to associate them with this contact's public key.
        """
        async with db.tx() as conn:
            async with conn.execute(
                """UPDATE messages SET sender_key = ?
                   WHERE type = 'CHAN' AND sender_name = ? AND sender_key IS NULL
                   AND (
                       SELECT COUNT(*) FROM contacts
                       WHERE name = ?
                   ) = 1
                   AND EXISTS (
                       SELECT 1 FROM contacts
                       WHERE public_key = ? AND name = ?
                   )""",
                (public_key.lower(), name, name, public_key.lower(), name),
            ) as cursor:
                rowcount = cursor.rowcount
        return rowcount

    @staticmethod
    def _normalize_conversation_key(conversation_key: str) -> tuple[str, str]:
        """Normalize a conversation key and return (sql_clause, normalized_key).

        Returns the WHERE clause fragment and the normalized key value.
        """
        if len(conversation_key) == 64:
            return "AND conversation_key = ?", conversation_key.lower()
        elif len(conversation_key) == 32:
            return "AND conversation_key = ?", conversation_key.upper()
        else:
            return "AND conversation_key LIKE ?", f"{conversation_key}%"

    @staticmethod
    def _unescape_search_quoted_value(value: str) -> str:
        return value.replace('\\"', '"').replace("\\\\", "\\")

    @staticmethod
    def _parse_search_query(q: str) -> _SearchQuery:
        user_terms: list[str] = []
        channel_terms: list[str] = []
        region_terms: list[str] = []
        fragments: list[str] = []
        last_end = 0

        for match in MessageRepository._SEARCH_OPERATOR_RE.finditer(q):
            fragments.append(q[last_end : match.start()])
            raw_value = match.group(2) if match.group(2) is not None else match.group(3) or ""
            value = MessageRepository._unescape_search_quoted_value(raw_value)
            operator = match.group(1).lower()
            if operator == "user":
                user_terms.append(value)
            elif operator == "region":
                region_terms.append(value)
            else:
                channel_terms.append(value)
            last_end = match.end()

        if not user_terms and not channel_terms and not region_terms:
            return MessageRepository._SearchQuery(
                free_text=q, user_terms=[], channel_terms=[], region_terms=[]
            )

        fragments.append(q[last_end:])
        free_text = " ".join(fragment.strip() for fragment in fragments if fragment.strip())
        return MessageRepository._SearchQuery(
            free_text=free_text,
            user_terms=user_terms,
            channel_terms=channel_terms,
            region_terms=region_terms,
        )

    @staticmethod
    def _build_region_scope_clause(value: str) -> tuple[str, list[Any]]:
        """SQL for one ``region:`` search term.

        ``none`` and ``unknown`` are the two states without a region name (see
        ``frontend/src/utils/messageScope.ts``): no transport code at all, and a
        transport code that matched no entry in ``known_regions``. Anything else
        is a region name, compared without case and without a leading ``#``.
        """
        term = value.strip().lstrip("#").lower()
        if term == "none":
            return "(messages.region IS NULL AND messages.transport_code IS NULL)", []
        if term == "unknown":
            return "(messages.region IS NULL AND messages.transport_code IS NOT NULL)", []
        return "LTRIM(messages.region, '#') = ? COLLATE NOCASE", [term]

    @staticmethod
    def _escape_like(value: str) -> str:
        return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")

    @staticmethod
    def _looks_like_hex_prefix(value: str) -> bool:
        return bool(value) and all(ch in "0123456789abcdefABCDEF" for ch in value)

    @staticmethod
    def _build_channel_scope_clause(value: str) -> tuple[str, list[Any]]:
        params: list[Any] = [value]
        clause = "(messages.type = 'CHAN' AND (channels.name = ? COLLATE NOCASE"

        if MessageRepository._looks_like_hex_prefix(value):
            if len(value) == 32:
                clause += " OR messages.conversation_key = ?"
                params.append(value.upper())
            else:
                clause += " OR messages.conversation_key LIKE ? ESCAPE '\\'"
                params.append(f"{MessageRepository._escape_like(value.upper())}%")

        clause += "))"
        return clause, params

    @staticmethod
    def _build_user_scope_clause(value: str) -> tuple[str, list[Any]]:
        params: list[Any] = [value, value]
        clause = (
            "((messages.type = 'PRIV' AND contacts.name = ? COLLATE NOCASE)"
            " OR (messages.type = 'CHAN' AND sender_name = ? COLLATE NOCASE)"
        )

        if MessageRepository._looks_like_hex_prefix(value):
            lower_value = value.lower()
            priv_key_clause: str
            chan_key_clause: str
            if len(value) == 64:
                priv_key_clause = "messages.conversation_key = ?"
                chan_key_clause = "sender_key = ?"
                params.extend([lower_value, lower_value])
            else:
                escaped_prefix = f"{MessageRepository._escape_like(lower_value)}%"
                priv_key_clause = "messages.conversation_key LIKE ? ESCAPE '\\'"
                chan_key_clause = "sender_key LIKE ? ESCAPE '\\'"
                params.extend([escaped_prefix, escaped_prefix])

            clause += (
                f" OR (messages.type = 'PRIV' AND {priv_key_clause})"
                f" OR (messages.type = 'CHAN' AND sender_key IS NOT NULL AND {chan_key_clause})"
            )

        clause += ")"
        return clause, params

    @staticmethod
    def _build_blocked_incoming_clause(
        message_alias: str = "",
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
    ) -> tuple[str, list[Any]]:
        prefix = f"{message_alias}." if message_alias else ""
        blocked_matchers: list[str] = []
        params: list[Any] = []

        if blocked_keys:
            placeholders = ",".join("?" for _ in blocked_keys)
            blocked_matchers.append(
                f"({prefix}type = 'PRIV' AND {prefix}conversation_key IN ({placeholders}))"
            )
            params.extend(blocked_keys)
            blocked_matchers.append(
                f"({prefix}type = 'CHAN' AND {prefix}sender_key IS NOT NULL"
                f" AND {prefix}sender_key IN ({placeholders}))"
            )
            params.extend(blocked_keys)

        if blocked_names:
            # A name is stored as it was sent and compared as it reads
            # (``app.mesh_names.name_key``), so an entry matches every way of
            # writing the same visible name. The exact comparison goes first:
            # it is the cheap one and nearly always decides.
            # The lists go in as two JSON texts, read with json_each: a long
            # list (bot lists hand over thousands of names) then costs four
            # bound values, not four per name.
            names_json = json.dumps(list(blocked_names))
            keys_json = json.dumps(sorted(name_keys(blocked_names)))
            in_names = "IN (SELECT value FROM json_each(?))"
            blocked_matchers.append(
                f"({prefix}sender_name IS NOT NULL AND ({prefix}sender_name {in_names}"
                f" OR {sql_name_key_expr(f'{prefix}sender_name')} {in_names}))"
            )
            params.extend((names_json, keys_json))
            # A channel row can be stored without a sender (the decoder rejects a
            # name with brackets) while chat still shows one: the "Sender: " prefix
            # of its text, by the rule of ``reaction_payloads.channel_sender``.
            shown_sender = f"substr({prefix}text, 1, instr({prefix}text, ': ') - 1)"
            blocked_matchers.append(
                f"({prefix}type = 'CHAN' AND {prefix}sender_name IS NULL"
                f" AND instr({prefix}text, ': ') BETWEEN 2 AND 50"
                f" AND instr({shown_sender}, ':') = 0"
                f" AND ({shown_sender} {in_names}"
                f" OR {sql_name_key_expr(shown_sender)} {in_names}))"
            )
            params.extend((names_json, keys_json))

        if not blocked_matchers:
            return "", []

        return f"NOT ({prefix}outgoing = 0 AND ({' OR '.join(blocked_matchers)}))", params

    @staticmethod
    def _build_hidden_hop_width_clause(
        message_alias: str = "",
        hidden_hop_widths: list[int] | None = None,
    ) -> str:
        """Exclude incoming messages hidden by the chat 'Hide by hop size' filter.

        Same rule as the frontend's isMessageHiddenByHopWidth and
        ``path_utils.message_hidden_by_hop_width``: a message is hidden when ANY
        stored path has a per-hop byte width in *hidden_hop_widths*. A path's
        width is only derivable when ``path_len`` > 0 and the hex path is exactly
        ``path_len`` hops of 2/4/6 hex chars; direct (0-hop) and legacy paths
        never match. Widths are validated ints, so they are inlined, not bound.
        """
        widths = sorted({w for w in hidden_hop_widths or [] if w in (1, 2, 3)})
        if not widths:
            return ""
        prefix = f"{message_alias}." if message_alias else ""
        path_expr = "json_extract(p.value, '$.path')"
        len_expr = "json_extract(p.value, '$.path_len')"
        width_matches = " OR ".join(f"length({path_expr}) = {len_expr} * {2 * w}" for w in widths)
        return (
            f"NOT ({prefix}outgoing = 0 AND EXISTS ("
            f"SELECT 1 FROM json_each(CASE WHEN json_valid({prefix}paths) "
            f"THEN {prefix}paths ELSE '[]' END) p "
            f"WHERE {len_expr} > 0 AND ({width_matches})))"
        )

    @staticmethod
    def _build_hidden_radio_sf_clause(
        message_alias: str = "",
        hidden_radio_sfs: list[int] | None = None,
    ) -> str:
        """Exclude incoming messages hidden by the chat SF filter (migration _160).

        Same rule as ``radio_stamp.message_hidden_by_radio_sf``: hidden when the
        stored SF is listed; 0 stands for rows without a stamp. Values are
        validated ints, so they are inlined, not bound.
        """
        from app.radio_stamp import clean_hidden_sfs

        sfs = clean_hidden_sfs(hidden_radio_sfs)
        if not sfs:
            return ""
        prefix = f"{message_alias}." if message_alias else ""
        # COALESCE: a NULL stamp is SF 0, so IN never yields NULL (which NOT
        # would turn into "hide" for every unstamped row).
        listed = ", ".join(str(sf) for sf in sfs)
        return f"NOT ({prefix}outgoing = 0 AND COALESCE({prefix}radio_sf, 0) IN ({listed}))"

    @staticmethod
    def _build_hidden_malformed_clause(
        message_alias: str = "", hide_malformed: bool = False
    ) -> str:
        """Exclude incoming messages hidden by the chat 'Hide malformed messages' filter."""
        if not hide_malformed:
            return ""
        prefix = f"{message_alias}." if message_alias else ""
        return f"NOT ({prefix}outgoing = 0 AND {prefix}malformed = 1)"

    @staticmethod
    def _build_hidden_name_filter_clause(
        message_alias: str = "", hide_name_filtered: bool = False
    ) -> str:
        """Exclude incoming messages hidden by the chat 'Hide by name pattern' filter."""
        if not hide_name_filtered:
            return ""
        prefix = f"{message_alias}." if message_alias else ""
        return f"NOT ({prefix}outgoing = 0 AND {prefix}name_filtered = 1)"

    @staticmethod
    def _build_cli_command_clause(message_alias: str = "") -> str:
        """Exclude incoming txt_type 3 rows (remote CLI commands are not chat)."""
        prefix = f"{message_alias}." if message_alias else ""
        return f"NOT ({prefix}outgoing = 0 AND COALESCE({prefix}txt_type, 0) = 3)"

    @staticmethod
    def _build_hidden_spam_clause(message_alias: str = "", hide_spam: bool = False) -> str:
        """Exclude incoming messages hidden by the chat 'Hide spam' filter."""
        if not hide_spam:
            return ""
        prefix = f"{message_alias}." if message_alias else ""
        return f"NOT ({prefix}outgoing = 0 AND {prefix}spam = 1)"

    @staticmethod
    def _row_to_message(row: Any) -> Message:
        """Convert a database row to a Message model."""
        packet_id = None
        transport_code = None
        region = None
        failed_at = None
        malformed = False
        name_filtered = False
        smaz = False
        send_status = "confirmed"
        spam = False
        duplicate = False
        cli_permitted = None
        radio_stamp = None
        app_payload = None
        bookmarked = False
        bookmark_note = None
        reply_to_id = None
        reply_to_text = None
        signature_status = None
        signer_key = None
        if hasattr(row, "keys"):
            row_keys = row.keys()
            if "packet_id" in row_keys:
                packet_id = row["packet_id"]
            if "transport_code" in row_keys:
                transport_code = row["transport_code"]
            if "region" in row_keys:
                region = row["region"]
            if "failed_at" in row_keys:
                failed_at = row["failed_at"]
            if "malformed" in row_keys:
                malformed = bool(row["malformed"])
            if "name_filtered" in row_keys:
                name_filtered = bool(row["name_filtered"])
            if "smaz" in row_keys:
                smaz = bool(row["smaz"])
            if "send_status" in row_keys:
                send_status = row["send_status"]
            if "spam" in row_keys:
                spam = bool(row["spam"])
            if "duplicate" in row_keys:
                duplicate = bool(row["duplicate"])
            if "cli_permitted" in row_keys and row["cli_permitted"] is not None:
                cli_permitted = bool(row["cli_permitted"])
            if "app_payload" in row_keys and row["app_payload"] is not None:
                app_payload = bytes(row["app_payload"])
            if "bookmarked" in row_keys:
                bookmarked = bool(row["bookmarked"])
            if "bookmark_note" in row_keys:
                bookmark_note = row["bookmark_note"]
            if "reply_to_id" in row_keys:
                reply_to_id = row["reply_to_id"]
            if "reply_to_text" in row_keys:
                reply_to_text = row["reply_to_text"]
            if "signature_status" in row_keys:
                signature_status = row["signature_status"]
            if "signer_key" in row_keys:
                signer_key = row["signer_key"]
            if "radio_sf" in row_keys and row["radio_sf"] is not None:
                radio_stamp = RadioStamp(
                    freq=row["radio_freq"],
                    bw=row["radio_bw"],
                    sf=row["radio_sf"],
                    cr=row["radio_cr"],
                )

        return Message(
            id=row["id"],
            type=row["type"],
            conversation_key=row["conversation_key"],
            text=row["text"],
            sender_timestamp=row["sender_timestamp"],
            received_at=row["received_at"],
            paths=MessageRepository._parse_paths(row["paths"]),
            txt_type=row["txt_type"],
            signature=row["signature"],
            sender_key=row["sender_key"],
            outgoing=bool(row["outgoing"]),
            acked=row["acked"],
            send_status=send_status,
            sender_name=row["sender_name"],
            packet_id=packet_id,
            transport_code=transport_code,
            region=region,
            failed_at=failed_at,
            malformed=malformed,
            name_filtered=name_filtered,
            smaz=smaz,
            spam=spam,
            duplicate=duplicate,
            cli_permitted=cli_permitted,
            radio_stamp=radio_stamp,
            app_payload=app_payload,
            bookmarked=bookmarked,
            bookmark_note=bookmark_note,
            reply_to_id=reply_to_id,
            reply_to_text=reply_to_text,
            signature_status=signature_status,
            signer_key=signer_key,
        )

    @staticmethod
    def _message_select(message_alias: str = "messages") -> str:
        return (
            f"{message_alias}.*, "
            f"(SELECT MIN(id) FROM raw_packets WHERE message_id = {message_alias}.id) AS packet_id, "
            f"EXISTS(SELECT 1 FROM message_bookmarks WHERE message_id = {message_alias}.id) "
            "AS bookmarked, "
            f"(SELECT note FROM message_bookmarks WHERE message_id = {message_alias}.id) "
            "AS bookmark_note, "
            f"(SELECT r.text FROM messages r WHERE r.id = {message_alias}.reply_to_id) "
            "AS reply_to_text"
        )

    @staticmethod
    def _mention_sql(text_expr: str) -> str:
        """The mention match: ``text_expr`` holds ``@[name]`` (bind that token to the
        ``?``), in any case, and is not a reaction payload."""
        return f"INSTR(LOWER({text_expr}), LOWER(?)) > 0 AND NOT is_reaction_text({text_expr})"

    @staticmethod
    async def text_mentions(text: str, name: str) -> bool:
        """Whether a message text mentions ``name``; same match as unread mentions."""
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {MessageRepository._mention_sql('body')} FROM (SELECT ? AS body)",
                (f"@[{name}]", text),
            ) as cursor:
                row = await cursor.fetchone()
        return bool(row and row[0])

    @staticmethod
    async def get_mentions(
        name: str,
        *,
        limit: int = 50,
        before: int | None = None,
        before_id: int | None = None,
        after: int | None = None,
        after_id: int | None = None,
        oldest_first: bool = False,
        sort: str = "time",
        offset: int = 0,
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
        hidden_hop_widths: list[int] | None = None,
        hidden_radio_sfs: list[int] | None = None,
        hide_malformed: bool = False,
        hide_name_filtered: bool = False,
        hide_spam: bool = False,
    ) -> list[Message]:
        """Incoming messages that mention ``name`` as ``@[name]``, newest first.

        Uses the same match as the unread mention flag (case-insensitive, no
        reactions) and leaves out what the chat hides (blocked senders, hidden
        hop widths and SFs, malformed, name-filtered and spam when hidden, CLI traffic).
        ``before``/``before_id`` page backwards. With ``oldest_first`` the list runs
        oldest to newest and ``after``/``after_id`` page forwards. ``sort`` of
        ``conversation`` or ``sender`` orders by that name instead (``oldest_first``
        then means A to Z) and pages with ``offset``.
        """
        token = f"@[{name}]"
        # A name order has to read every incoming message. Without NOT INDEXED the
        # planner picks idx_messages_unread_covering for ``outgoing = 0``, which
        # costs a random table lookup per row (5 to 6 s on a million messages,
        # against 1.2 to 1.9 s for the plain table scan).
        query = (
            f"SELECT {MessageRepository._message_select('m')} FROM messages m "
            + ("NOT INDEXED " if sort in NAME_SORTS else "")
            + (
                "LEFT JOIN contacts ON m.type = 'PRIV' AND m.conversation_key = contacts.public_key "
                "LEFT JOIN channels ON m.type = 'CHAN' AND m.conversation_key = channels.key "
                if sort == "conversation"
                else ""
            )
            + f"WHERE m.outgoing = 0 AND {MessageRepository._mention_sql('m.text')}"
        )
        params: list[Any] = [token]
        blocked_clause, blocked_params = MessageRepository._build_blocked_incoming_clause(
            "m", blocked_keys, blocked_names
        )
        if blocked_clause:
            query += f" AND {blocked_clause}"
            params.extend(blocked_params)
        for clause in (
            MessageRepository._build_hidden_hop_width_clause("m", hidden_hop_widths),
            MessageRepository._build_hidden_radio_sf_clause("m", hidden_radio_sfs),
            MessageRepository._build_hidden_malformed_clause("m", hide_malformed),
            MessageRepository._build_hidden_name_filter_clause("m", hide_name_filtered),
            MessageRepository._build_hidden_spam_clause("m", hide_spam),
            MessageRepository._build_cli_command_clause("m"),
        ):
            if clause:
                query += f" AND {clause}"
        if sort in NAME_SORTS:
            direction = "ASC" if oldest_first else "DESC"
            expr = name_sort_expr(sort, "m", "channels", "contacts")
            query += f" ORDER BY {expr} {direction}, m.received_at DESC, m.id DESC LIMIT ? OFFSET ?"
            params.extend([limit, offset])
            async with db.heavy_readonly() as conn:
                async with conn.execute(query, params) as cursor:
                    rows = await cursor.fetchall()
            return [MessageRepository._row_to_message(row) for row in rows]
        if oldest_first:
            if after is not None and after_id is not None:
                query += " AND (m.received_at > ? OR (m.received_at = ? AND m.id > ?))"
                params.extend([after, after, after_id])
            query += " ORDER BY m.received_at ASC, m.id ASC LIMIT ?"
        else:
            if before is not None and before_id is not None:
                query += " AND (m.received_at < ? OR (m.received_at = ? AND m.id < ?))"
                params.extend([before, before, before_id])
            query += " ORDER BY m.received_at DESC, m.id DESC LIMIT ?"
        params.append(limit)

        async with db.heavy_readonly() as conn:
            async with conn.execute(query, params) as cursor:
                rows = await cursor.fetchall()
        return [MessageRepository._row_to_message(row) for row in rows]

    @staticmethod
    async def get_all(
        limit: int = 100,
        offset: int = 0,
        msg_type: str | None = None,
        conversation_key: str | None = None,
        before: int | None = None,
        before_id: int | None = None,
        after: int | None = None,
        after_id: int | None = None,
        q: str | None = None,
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
        oldest_first: bool = False,
        sort: str = "time",
    ) -> list[Message]:
        search_query = MessageRepository._parse_search_query(q) if q else None
        query = (
            f"SELECT {MessageRepository._message_select('messages')} FROM messages "
            "LEFT JOIN contacts ON messages.type = 'PRIV' "
            "AND messages.conversation_key = contacts.public_key "
            "LEFT JOIN channels ON messages.type = 'CHAN' "
            "AND messages.conversation_key = channels.key "
            "WHERE 1=1"
        )
        params: list[Any] = []

        blocked_clause, blocked_params = MessageRepository._build_blocked_incoming_clause(
            "messages", blocked_keys, blocked_names
        )
        if blocked_clause:
            query += f" AND {blocked_clause}"
            params.extend(blocked_params)

        if msg_type:
            query += " AND messages.type = ?"
            params.append(msg_type)
        if conversation_key:
            clause, norm_key = MessageRepository._normalize_conversation_key(conversation_key)
            query += f" {clause.replace('conversation_key', 'messages.conversation_key')}"
            params.append(norm_key)

        if search_query and search_query.user_terms:
            scope_clauses: list[str] = []
            for term in search_query.user_terms:
                clause, clause_params = MessageRepository._build_user_scope_clause(term)
                scope_clauses.append(clause)
                params.extend(clause_params)
            query += f" AND ({' OR '.join(scope_clauses)})"

        if search_query and search_query.channel_terms:
            scope_clauses = []
            for term in search_query.channel_terms:
                clause, clause_params = MessageRepository._build_channel_scope_clause(term)
                scope_clauses.append(clause)
                params.extend(clause_params)
            query += f" AND ({' OR '.join(scope_clauses)})"

        if search_query and search_query.region_terms:
            scope_clauses = []
            for term in search_query.region_terms:
                clause, clause_params = MessageRepository._build_region_scope_clause(term)
                scope_clauses.append(clause)
                params.extend(clause_params)
            query += f" AND ({' OR '.join(scope_clauses)})"

        if search_query and search_query.free_text:
            escaped_q = MessageRepository._escape_like(search_query.free_text)
            query += " AND messages.text LIKE ? ESCAPE '\\' COLLATE NOCASE"
            params.append(f"%{escaped_q}%")

        if sort in NAME_SORTS:
            # Name orders page with offset only; the cursors are time based.
            direction = "ASC" if oldest_first else "DESC"
            expr = name_sort_expr(sort, "messages", "channels", "contacts")
            query += (
                f" ORDER BY {expr} {direction}, messages.received_at DESC, messages.id DESC"
                " LIMIT ? OFFSET ?"
            )
            params.extend([limit, offset])
            # Sorts every match, so it usually reads the whole table: a heavy read.
            async with db.heavy_readonly() as conn:
                async with conn.execute(query, params) as cursor:
                    rows = await cursor.fetchall()
            return [MessageRepository._row_to_message(row) for row in rows]

        # Forward cursor (after/after_id) - mutually exclusive with before/before_id.
        # Either half works alone: after_id alone pages by id, after alone by time.
        if after is not None or after_id is not None:
            if after is not None and after_id is not None:
                query += (
                    " AND (messages.received_at > ?"
                    " OR (messages.received_at = ? AND messages.id > ?))"
                )
                params.extend([after, after, after_id])
                query += " ORDER BY messages.received_at ASC, messages.id ASC LIMIT ?"
            elif after_id is not None:
                query += " AND messages.id > ?"
                params.append(after_id)
                query += " ORDER BY messages.id ASC LIMIT ?"
            else:
                query += " AND messages.received_at > ?"
                params.append(after)
                query += " ORDER BY messages.received_at ASC, messages.id ASC LIMIT ?"
            params.append(limit)
        else:
            if before is not None and before_id is not None:
                query += (
                    " AND (messages.received_at < ?"
                    " OR (messages.received_at = ? AND messages.id < ?))"
                )
                params.extend([before, before, before_id])

            direction = "ASC" if oldest_first else "DESC"
            query += f" ORDER BY messages.received_at {direction}, messages.id {direction} LIMIT ?"
            params.append(limit)
            if before is None or before_id is None:
                query += " OFFSET ?"
                params.append(offset)

        async with db.readonly() as conn:
            async with conn.execute(query, params) as cursor:
                rows = await cursor.fetchall()
        return [MessageRepository._row_to_message(row) for row in rows]

    @staticmethod
    async def get_latest_since(
        msg_type: str,
        conversation_key: str,
        since: int,
        limit: int,
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
        hidden_hop_widths: list[int] | None = None,
        hide_malformed: bool = False,
        hide_name_filtered: bool = False,
        hide_spam: bool = False,
        hidden_radio_sfs: list[int] | None = None,
    ) -> list[Message]:
        """Newest ``limit`` messages of a conversation received at or after ``since``.

        Returned oldest first. Blocked senders and incoming messages hidden by
        the hop-size, malformed, name or spam filters are left out before the limit applies,
        so the result is what the chat shows.
        """
        clause, norm_key = MessageRepository._normalize_conversation_key(conversation_key)
        query = (
            f"SELECT {MessageRepository._message_select('messages')} FROM messages "
            "WHERE messages.type = ? "
            f"{clause.replace('conversation_key', 'messages.conversation_key')} "
            "AND messages.received_at >= ?"
        )
        params: list[Any] = [msg_type, norm_key, since]

        blocked_clause, blocked_params = MessageRepository._build_blocked_incoming_clause(
            "messages", blocked_keys, blocked_names
        )
        if blocked_clause:
            query += f" AND {blocked_clause}"
            params.extend(blocked_params)
        for filter_clause in (
            MessageRepository._build_hidden_hop_width_clause("messages", hidden_hop_widths),
            MessageRepository._build_hidden_radio_sf_clause("messages", hidden_radio_sfs),
            MessageRepository._build_hidden_malformed_clause("messages", hide_malformed),
            MessageRepository._build_hidden_name_filter_clause("messages", hide_name_filtered),
            MessageRepository._build_hidden_spam_clause("messages", hide_spam),
        ):
            if filter_clause:
                query += f" AND {filter_clause}"

        query += " ORDER BY messages.received_at DESC, messages.id DESC LIMIT ?"
        params.append(limit)

        async with db.readonly() as conn:
            async with conn.execute(query, params) as cursor:
                rows = await cursor.fetchall()
        messages = [MessageRepository._row_to_message(row) for row in rows]
        messages.reverse()
        return messages

    @staticmethod
    async def get_around(
        message_id: int,
        msg_type: str | None = None,
        conversation_key: str | None = None,
        context_size: int = 100,
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
    ) -> tuple[list[Message], bool, bool]:
        """Get messages around a target message.

        Returns (messages, has_older, has_newer).
        """
        # Build common WHERE clause for optional conversation/type filtering.
        # If the target message doesn't match filters, return an empty result.
        where_parts: list[str] = []
        base_params: list[Any] = []
        if msg_type:
            where_parts.append("type = ?")
            base_params.append(msg_type)
        if conversation_key:
            clause, norm_key = MessageRepository._normalize_conversation_key(conversation_key)
            where_parts.append(clause.removeprefix("AND "))
            base_params.append(norm_key)

        blocked_clause, blocked_params = MessageRepository._build_blocked_incoming_clause(
            blocked_keys=blocked_keys, blocked_names=blocked_names
        )
        if blocked_clause:
            where_parts.append(blocked_clause)
            base_params.extend(blocked_params)

        where_sql = " AND ".join(["1=1", *where_parts])

        # 1. Get the target message (must satisfy filters if provided)
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {MessageRepository._message_select('messages')} "
                f"FROM messages WHERE id = ? AND {where_sql}",
                (message_id, *base_params),
            ) as target_cursor:
                target_row = await target_cursor.fetchone()
            if not target_row:
                return [], False, False

            target = MessageRepository._row_to_message(target_row)

            # 2. Get context_size+1 messages before target (DESC)
            before_query = f"""
                SELECT {MessageRepository._message_select("messages")} FROM messages WHERE {where_sql}
                AND (received_at < ? OR (received_at = ? AND id < ?))
                ORDER BY received_at DESC, id DESC LIMIT ?
            """
            before_params = [
                *base_params,
                target.received_at,
                target.received_at,
                target.id,
                context_size + 1,
            ]
            async with conn.execute(before_query, before_params) as before_cursor:
                before_rows = list(await before_cursor.fetchall())

            has_older = len(before_rows) > context_size
            before_messages = [
                MessageRepository._row_to_message(r) for r in before_rows[:context_size]
            ]

            # 3. Get context_size+1 messages after target (ASC)
            after_query = f"""
                SELECT {MessageRepository._message_select("messages")} FROM messages WHERE {where_sql}
                AND (received_at > ? OR (received_at = ? AND id > ?))
                ORDER BY received_at ASC, id ASC LIMIT ?
            """
            after_params = [
                *base_params,
                target.received_at,
                target.received_at,
                target.id,
                context_size + 1,
            ]
            async with conn.execute(after_query, after_params) as after_cursor:
                after_rows = list(await after_cursor.fetchall())

        has_newer = len(after_rows) > context_size
        after_messages = [MessageRepository._row_to_message(r) for r in after_rows[:context_size]]

        # Combine: before (reversed to ASC) + target + after
        all_messages = list(reversed(before_messages)) + [target] + after_messages
        return all_messages, has_older, has_newer

    @staticmethod
    async def count_by_day(
        msg_type: str,
        conversation_key: str,
        zone: tzinfo,
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
        hidden_hop_widths: list[int] | None = None,
        hidden_radio_sfs: list[int] | None = None,
        hide_malformed: bool = False,
        hide_name_filtered: bool = False,
        hide_spam: bool = False,
        hide_duplicates: bool = False,
    ) -> tuple[list[dict[str, int]], int]:
        """Shown messages of one conversation per local day, oldest first.

        Returns ``(days, last_id)``; each day has ``first_id``, ``first_at`` and
        ``count``. SQLite counts per quarter of an hour, because every time zone
        is a whole number of quarters away from UTC, and the quarters are added
        up to days here. That keeps the days right over a clock change.
        """
        shown_sql, shown_params = MessageRepository._build_shown_incoming_sql(
            blocked_keys,
            blocked_names,
            hidden_hop_widths,
            hidden_radio_sfs,
            hide_malformed,
            hide_name_filtered,
            hide_spam,
        )
        if hide_duplicates:
            # The rows with a DUPLICATE badge, as in the chat's own filter.
            shown_sql += " AND NOT (m.outgoing = 0 AND m.duplicate = 1 AND m.spam = 0)"
        clause, norm_key = MessageRepository._normalize_conversation_key(conversation_key)
        # With a single MIN() SQLite takes the other columns from the row it found.
        query = (
            "SELECT m.received_at / 900 AS slot, COUNT(*) AS n, MIN(m.received_at) AS first_at,"
            " m.id AS first_id, (SELECT MAX(id) FROM messages) AS last_id"
            " FROM messages m WHERE m.type = ?"
            f" {clause.replace('conversation_key', 'm.conversation_key')}{shown_sql}"
            " GROUP BY slot ORDER BY slot"
        )
        async with db.readonly() as conn:
            async with conn.execute(query, (msg_type, norm_key, *shown_params)) as cursor:
                rows = list(await cursor.fetchall())

        days: list[dict[str, int]] = []
        current: date | None = None
        for row in rows:
            day = datetime.fromtimestamp(row["first_at"], zone).date()
            if day == current:
                days[-1]["count"] += row["n"]
                continue
            current = day
            days.append(
                {"first_id": row["first_id"], "first_at": row["first_at"], "count": row["n"]}
            )
        return days, rows[0]["last_id"] if rows else 0

    @staticmethod
    async def increment_ack_count(message_id: int) -> int:
        """Increment ack count and return the new value.

        An ACK means the message was delivered, so this also clears a
        ``failed_at`` marker (late ACK after the DM was marked failed).

        NOTE: ``RETURNING`` leaves the prepared statement active until the
        row is fetched, so we MUST consume it inside the ``async with``
        block. Without that, the commit at the end of ``db.tx()`` fails
        with ``cannot commit transaction - SQL statements in progress``.
        """
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE messages SET acked = acked + 1, failed_at = NULL, "
                "send_status = 'confirmed' WHERE id = ? RETURNING acked",
                (message_id,),
            ) as cursor:
                row = await cursor.fetchone()
        return row["acked"] if row else 1

    @staticmethod
    async def update_send_status(message_id: int, send_status: str) -> None:
        """Update an outgoing message's persisted radio-send outcome."""
        if send_status not in {"pending", "confirmed", "unknown"}:
            raise ValueError(f"Invalid message send status: {send_status}")
        async with db.tx() as conn:
            await conn.execute(
                "UPDATE messages SET send_status = ? WHERE id = ? AND outgoing = 1",
                (send_status, message_id),
            )

    @staticmethod
    async def mark_pending_sends_unknown() -> int:
        """Turn every ``pending`` outgoing row into ``unknown``; returns how many.

        A row is only pending while a send runs, so at startup any pending row
        belongs to a send the previous process never finished.
        """
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE messages SET send_status = 'unknown' "
                "WHERE outgoing = 1 AND send_status = 'pending'"
            ) as cursor:
                return cursor.rowcount

    @staticmethod
    async def mark_failed(message_id: int, failed_at: int) -> bool:
        """Mark an unacknowledged outgoing message as failed.

        Returns False (and changes nothing) when the row is gone, incoming, or
        already acknowledged, so a racing ACK always wins.
        """
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE messages SET failed_at = ? WHERE id = ? AND outgoing = 1 AND acked = 0",
                (failed_at, message_id),
            ) as cursor:
                rowcount = cursor.rowcount
        return rowcount > 0

    @staticmethod
    async def get_ack_and_paths(message_id: int) -> tuple[int, list[MessagePath] | None]:
        """Get the current ack count and paths for a message."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT acked, paths FROM messages WHERE id = ?", (message_id,)
            ) as cursor:
                row = await cursor.fetchone()
        if not row:
            return 0, None
        return row["acked"], MessageRepository._parse_paths(row["paths"])

    @staticmethod
    async def get_radio_stamp(message_id: int) -> RadioStamp | None:
        """The settings a stored message was heard or sent on (migration _160)."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT radio_freq, radio_bw, radio_sf, radio_cr FROM messages WHERE id = ?",
                (message_id,),
            ) as cursor:
                row = await cursor.fetchone()
        if row is None or row["radio_sf"] is None:
            return None
        return RadioStamp(
            freq=row["radio_freq"], bw=row["radio_bw"], sf=row["radio_sf"], cr=row["radio_cr"]
        )

    @staticmethod
    async def find_reply_target(
        msg_type: str, conversation_key: str, author: str, sender_timestamp: int
    ) -> tuple[int, str] | None:
        """``(id, text)`` of the message an MCMP v3 reply anchor names, or None.

        Matches on conversation, the name shown as the sender (``sender_name``,
        which our own channel sends also carry) and ``sender_timestamp``. None
        when nothing matches or when more than one message does: an anchor that
        is not exact is not stored.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT id, text FROM messages WHERE type = ? AND conversation_key = ? "
                "AND sender_timestamp = ? AND sender_name = ? LIMIT 2",
                (msg_type, conversation_key, sender_timestamp, author),
            ) as cursor:
                rows = list(await cursor.fetchall())
        return (rows[0]["id"], rows[0]["text"]) if len(rows) == 1 else None

    @staticmethod
    async def get_by_id(message_id: int) -> "Message | None":
        """Look up a message by its ID."""
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {MessageRepository._message_select('messages')} FROM messages WHERE id = ?",
                (message_id,),
            ) as cursor:
                row = await cursor.fetchone()
        if not row:
            return None

        return MessageRepository._row_to_message(row)

    @staticmethod
    async def get_conversation_window(
        msg_type: str,
        conversation_key: str,
        since: int,
        until: int,
        exclude_id: int | None = None,
    ) -> list["Message"]:
        """Messages of one conversation received in [since, until], newest first."""
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {MessageRepository._message_select('messages')} FROM messages "
                "WHERE type = ? AND conversation_key = ? AND received_at BETWEEN ? AND ? "
                "AND id IS NOT ? ORDER BY received_at DESC, id DESC",
                (msg_type, conversation_key, since, until, exclude_id),
            ) as cursor:
                rows = await cursor.fetchall()
        return [MessageRepository._row_to_message(row) for row in rows]

    @staticmethod
    def _received_window_where(
        since: int | None,
        until: int | None,
        blocked_keys: list[str] | None,
        blocked_names: list[str] | None,
    ) -> tuple[str, list[Any]]:
        """WHERE clause shared by the received-window reads. Table name ``messages``."""
        where = "WHERE 1=1"
        params: list[Any] = []
        blocked_clause, blocked_params = MessageRepository._build_blocked_incoming_clause(
            "messages", blocked_keys, blocked_names
        )
        if blocked_clause:
            where += f" AND {blocked_clause}"
            params.extend(blocked_params)
        if since is not None:
            where += " AND messages.received_at > ?"
            params.append(since)
        if until is not None:
            where += " AND messages.received_at <= ?"
            params.append(until)
        return where, params

    @staticmethod
    async def count_received_window(
        since: int | None,
        until: int | None,
        limit: int,
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
    ) -> int:
        """Number of messages in the window of ``get_received_window``, at most ``limit``."""
        where, params = MessageRepository._received_window_where(
            since, until, blocked_keys, blocked_names
        )
        async with db.heavy_readonly() as conn:
            async with conn.execute(
                f"SELECT COUNT(*) FROM (SELECT 1 FROM messages {where} LIMIT ?)",
                [*params, limit],
            ) as cursor:
                row = await cursor.fetchone()
        return row[0] if row else 0

    @staticmethod
    async def get_received_window(
        since: int | None,
        until: int | None,
        limit: int,
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
        msg_type: str | None = None,
        text_contains_any: Sequence[str] | None = None,
        location_candidates_only: bool = False,
    ) -> list[tuple["Message", str | None]]:
        """Messages of every conversation received in (since, until], newest first.

        Each comes with its conversation's name (channel name or contact name,
        None when unknown). Lower bound exclusive, upper inclusive (the map's
        window convention). ``packet_id`` is not looked up. ``msg_type`` and
        ``text_contains_any`` (case-sensitive substrings, any one) narrow the rows
        before ``limit``. ``location_candidates_only`` filters after it: of the
        newest ``limit`` rows, only those that may hold a location share.
        """
        where, params = MessageRepository._received_window_where(
            since, until, blocked_keys, blocked_names
        )
        if msg_type is not None:
            where += " AND messages.type = ?"
            params.append(msg_type)
        if text_contains_any:
            matchers = " OR ".join("instr(messages.text, ?) > 0" for _ in text_contains_any)
            where += f" AND ({matchers})"
            params.extend(text_contains_any)
        newest = "ORDER BY messages.received_at DESC, messages.id DESC"
        source = "messages"
        if location_candidates_only:
            # A subquery with a LIMIT is not flattened, so the outer filter
            # cannot widen the window past ``limit`` rows.
            source = f"(SELECT * FROM messages {where} {newest} LIMIT ?) AS messages"
            where = "WHERE may_contain_location(messages.text)"
        query = (
            "SELECT messages.*, COALESCE(channels.name, contacts.name) AS conversation_name "
            f"FROM {source} "
            "LEFT JOIN contacts ON messages.type = 'PRIV' "
            "AND messages.conversation_key = contacts.public_key "
            "LEFT JOIN channels ON messages.type = 'CHAN' "
            "AND messages.conversation_key = channels.key "
            f"{where} {newest}"
        )
        if location_candidates_only:
            params.append(limit)
        else:
            query += " LIMIT ?"
            params.append(limit)
        async with db.heavy_readonly() as conn:
            async with conn.execute(query, params) as cursor:
                rows = await cursor.fetchall()
        # Up to 20,000 rows: building the models took over a second on the loop.
        return await asyncio.to_thread(
            lambda: [
                (MessageRepository._row_to_message(row), row["conversation_name"]) for row in rows
            ]
        )

    @staticmethod
    async def delete_by_id(message_id: int) -> None:
        """Delete a message row by ID."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE raw_packets SET message_id = NULL WHERE message_id = ?",
                (message_id,),
            ):
                pass
            async with conn.execute("DELETE FROM messages WHERE id = ?", (message_id,)):
                pass

    @staticmethod
    async def delete_with_raw_packets(message_ids: list[int]) -> tuple[int, int]:
        """Hard-delete messages and their linked raw packets in one transaction.

        Mirrors ``RetentionRepository.prune_messages_older_than``: the linked raw
        packets go first, in the same transaction, so historical decryption cannot
        recreate a deleted message from its stored packet. Returns
        ``(messages_deleted, raw_packets_deleted)``.
        """
        if not message_ids:
            return 0, 0
        placeholders = ",".join("?" for _ in message_ids)
        async with db.tx() as conn:
            async with conn.execute(
                f"DELETE FROM raw_packets WHERE message_id IN ({placeholders})",
                message_ids,
            ) as cursor:
                raw_deleted = cursor.rowcount
            async with conn.execute(
                f"DELETE FROM messages WHERE id IN ({placeholders})",
                message_ids,
            ) as cursor:
                return cursor.rowcount, raw_deleted

    @staticmethod
    async def stream_chan_messages_with_raw(
        batch_size: int = 500,
    ) -> "AsyncIterator[tuple[int, bytes]]":
        """Yield (message_id, raw_packet_bytes) for CHAN messages that still have a
        retained raw packet, in ascending id batches.

        Used by the region backfill: region is a property of the on-air payload, so
        any retained raw packet for the message yields the same transport code.
        """
        last_id = 0
        while True:
            async with db.readonly() as conn:
                async with conn.execute(
                    """
                    SELECT m.id AS mid, rp.data AS data
                    FROM messages m
                    JOIN raw_packets rp ON rp.message_id = m.id
                    WHERE m.type = 'CHAN' AND m.id > ?
                    GROUP BY m.id
                    ORDER BY m.id ASC
                    LIMIT ?
                    """,
                    (last_id, batch_size),
                ) as cursor:
                    rows = await cursor.fetchall()
            if not rows:
                return
            for row in rows:
                yield row["mid"], bytes(row["data"])
                last_id = row["mid"]

    @staticmethod
    async def set_transport_scope(
        message_id: int, transport_code: int | None, region: str | None
    ) -> None:
        """Set the resolved transport code / region on a stored message."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE messages SET transport_code = ?, region = ? WHERE id = ?",
                (transport_code, region, message_id),
            ):
                pass

    @staticmethod
    async def get_by_content(
        msg_type: str,
        conversation_key: str,
        text: str,
        sender_timestamp: int | None,
        outgoing: bool | None = None,
    ) -> "Message | None":
        """Look up a message by its unique content fields."""
        query = """
            SELECT messages.*,
                   (SELECT MIN(id) FROM raw_packets WHERE message_id = messages.id) AS packet_id
            FROM messages
            WHERE type = ? AND conversation_key = ? AND text = ?
              AND (sender_timestamp = ? OR (sender_timestamp IS NULL AND ? IS NULL))
        """
        params: list[Any] = [msg_type, conversation_key, text, sender_timestamp, sender_timestamp]
        if outgoing is not None:
            query += " AND outgoing = ?"
            params.append(1 if outgoing else 0)
        query += " ORDER BY id ASC"
        async with db.readonly() as conn:
            async with conn.execute(query, params) as cursor:
                row = await cursor.fetchone()
        if not row:
            return None

        return MessageRepository._row_to_message(row)

    @staticmethod
    async def has_recent_outgoing_dm(text: str, sender_timestamp: int, window_seconds: int) -> bool:
        """True if an outgoing DM to *any* contact used this text + timestamp recently.

        Bounded by ``received_at`` so the (type, received_at, ...) index serves it
        instead of scanning every stored DM.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT 1 FROM messages
                WHERE type = 'PRIV' AND received_at >= ? AND outgoing = 1
                  AND text = ? AND sender_timestamp = ?
                LIMIT 1
                """,
                (sender_timestamp - window_seconds, text, sender_timestamp),
            ) as cursor:
                return await cursor.fetchone() is not None

    @staticmethod
    async def has_channel_copy(
        conversation_key: str,
        text: str,
        sender_timestamp: int,
        cut_sender: str | None,
        since: int,
    ) -> bool:
        """True if the channel holds this message; ``cut_sender``: compare who, not the text."""
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT 1 FROM messages
                WHERE type = 'CHAN' AND conversation_key = ? AND received_at >= ?
                  AND sender_timestamp = ? AND (text = ? OR sender_name = ?)
                LIMIT 1
                """,
                (conversation_key.upper(), since, sender_timestamp, text, cut_sender),
            ) as cursor:
                return await cursor.fetchone() is not None

    @staticmethod
    async def has_recent_channel_text(text: str, since: int) -> bool:
        """True if any channel holds this text; for messages that carry no time."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT 1 FROM messages WHERE type = 'CHAN' "
                "AND received_at >= ? AND text = ? LIMIT 1",
                (since, text),
            ) as cursor:
                return await cursor.fetchone() is not None

    @staticmethod
    async def has_recent_copy_in_other_channel(
        text: str,
        sender_timestamp: int,
        conversation_key: str,
        since: int,
        cut_sender: str | None = None,
        ignore: Collection[int] = (),
    ) -> bool:
        """True if another channel stored this text + timestamp since ``since``.

        ``cut_sender``: the text is incomplete, so this sender with that time counts too.
        ``ignore``: message ids that do not count.

        Bounded by ``received_at`` so the (type, received_at, ...) index serves it
        instead of scanning every stored channel message.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT id FROM messages
                WHERE type = 'CHAN' AND received_at >= ? AND conversation_key <> ?
                  AND sender_timestamp = ? AND (text = ? OR sender_name = ?)
                """,
                (since, conversation_key, sender_timestamp, text, cut_sender),
            ) as cursor:
                return any(row["id"] not in ignore for row in await cursor.fetchall())

    @staticmethod
    async def get_read_cursor_state(
        conversation_type: Literal["channel", "contact"], key: str
    ) -> tuple[int | None, bool]:
        """A conversation's stored ``last_read_at`` and whether any incoming message is past it.

        ``key`` must already be normalized (channel keys upper case, contact
        keys lower case). The check ignores the hide filters and mute, so True
        only means unread messages may be left; False means none are.
        """
        if conversation_type == "channel":
            cursor_sql = "SELECT last_read_at, last_read_message_id FROM channels WHERE key = ?"
            msg_type = "CHAN"
        else:
            cursor_sql = (
                "SELECT last_read_at, last_read_message_id FROM contacts WHERE public_key = ?"
            )
            msg_type = "PRIV"
        async with db.readonly() as conn:
            async with conn.execute(cursor_sql, (key,)) as cursor:
                row = await cursor.fetchone()
            if row is None:
                return None, False
            read_at = row["last_read_at"] or 0
            read_id = row["last_read_message_id"] or 0
            async with conn.execute(
                """
                SELECT 1 FROM messages
                WHERE type = ? AND conversation_key = ? AND outgoing = 0
                  AND (received_at > ? OR (received_at = ? AND id > ?))
                LIMIT 1
                """,
                (msg_type, key, read_at, read_at, read_id),
            ) as cursor:
                has_unread = await cursor.fetchone() is not None
        return row["last_read_at"], has_unread

    @staticmethod
    def _build_shown_incoming_sql(
        blocked_keys: list[str] | None,
        blocked_names: list[str] | None,
        hidden_hop_widths: list[int] | None,
        hidden_radio_sfs: list[int] | None,
        hide_malformed: bool,
        hide_name_filtered: bool,
        hide_spam: bool,
    ) -> tuple[str, list[Any]]:
        """`` AND ...`` clauses (alias ``m``) that drop incoming rows chat hides.

        Shared by unread counts and conversation previews, so both skip the
        same blocked senders, hop widths, spreading factors, malformed,
        name-filtered and spam rows and remote CLI commands. Outgoing rows are
        never dropped.
        """
        blocked_clause, blocked_params = MessageRepository._build_blocked_incoming_clause(
            "m", blocked_keys, blocked_names
        )
        sql = f" AND {blocked_clause}" if blocked_clause else ""
        for clause in (
            MessageRepository._build_hidden_hop_width_clause("m", hidden_hop_widths),
            MessageRepository._build_hidden_radio_sf_clause("m", hidden_radio_sfs),
            MessageRepository._build_hidden_malformed_clause("m", hide_malformed),
            MessageRepository._build_hidden_name_filter_clause("m", hide_name_filtered),
            MessageRepository._build_hidden_spam_clause("m", hide_spam),
        ):
            if clause:
                sql += f" AND {clause}"
        sql += f" AND {MessageRepository._build_cli_command_clause('m')}"
        return sql, blocked_params

    @staticmethod
    async def get_unread_counts(
        name: str | None = None,
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
        hidden_hop_widths: list[int] | None = None,
        hide_malformed: bool = False,
        hide_name_filtered: bool = False,
        hide_spam: bool = False,
        hidden_radio_sfs: list[int] | None = None,
    ) -> dict:
        """Get unread message counts, mention flags, and last message times for all conversations.

        Args:
            name: User's display name for @[name] mention detection. If None, mentions are skipped.
            blocked_keys: Public keys whose messages should be excluded from counts.
            blocked_names: Display names whose messages should be excluded from counts.
            hidden_hop_widths: Per-hop byte widths (1/2/3) whose incoming messages the
                chat hop-size filter hides; excluded from counts, mentions, the unread
                boundary and last message times, like blocked traffic.
            hide_malformed: Exclude incoming messages flagged as malformed
                (``messages.malformed``) the same way.
            hide_name_filtered: Exclude incoming messages whose sender matches a
                name pattern (``messages.name_filtered``) the same way.
            hide_spam: Exclude incoming messages flagged as spam (``messages.spam``)
                the same way.

        Returns:
            Dict with 'counts', 'mentions', 'last_message_times', 'last_read_ats',
            and 'first_unread_ids' keys.
        """
        counts: dict[str, int] = {}
        mention_flags: dict[str, bool] = {}
        last_message_times: dict[str, int] = {}
        last_read_ats: dict[str, int | None] = {}
        # id of the oldest unread message per conversation.
        first_unread_ids: dict[str, int | None] = {}

        mention_token = f"@[{name}]" if name else None

        blocked_sql, blocked_params = MessageRepository._build_shown_incoming_sql(
            blocked_keys,
            blocked_names,
            hidden_hop_widths,
            hidden_radio_sfs,
            hide_malformed,
            hide_name_filtered,
            hide_spam,
        )

        # Last message times for all conversations (including read ones) use
        # the same filters, so refresh matches live WS behavior. Every clause
        # above only drops incoming rows; outgoing rows always count.

        # Every messages read below is keyed on (type, conversation_key), so a
        # conversation only costs its unread tail (or, for the latest time, its
        # newest shown row) instead of a walk over every message of the type.
        # Conversations come from the channels table (counts need a channels
        # row) or from a skip-scan over the distinct keys in the messages index
        # (DMs and boundaries also cover keys with no channels/contacts row).
        mention_sql = f"""SUM(CASE
                               WHEN ? <> '' AND {MessageRepository._mention_sql("m.text")} THEN 1
                               ELSE 0
                           END) > 0 as has_mention"""
        mention_params = (mention_token or "", mention_token or "")

        def unread_bound(read_at: str, read_id: str) -> str:
            # The >= copy of the bound lets the index range start at the marker.
            return f"""m.outgoing = 0
                  AND m.received_at >= {read_at}
                  AND (
                      m.received_at > {read_at}
                      OR (m.received_at = {read_at} AND m.id > {read_id})
                  )"""

        # Distinct conversation keys of one type, one index seek per key.
        conv_cte = """WITH RECURSIVE conv(key) AS (
                    SELECT (SELECT MIN(conversation_key) FROM messages WHERE type = ?)
                    UNION ALL
                    SELECT (
                        SELECT MIN(conversation_key) FROM messages
                        WHERE type = ? AND conversation_key > conv.key
                    )
                    FROM conv WHERE conv.key IS NOT NULL
                )"""

        # Single readonly acquisition for all queries - they form one logical
        # snapshot, and holding the lock for the batch is cheaper than acquiring
        # it once per query.
        async with db.readonly() as conn:
            # Channel unreads. CROSS JOIN keeps channels as the outer loop.
            chan_read_at = "COALESCE(c.last_read_at, 0)"
            chan_read_id = "COALESCE(c.last_read_message_id, 0)"
            async with conn.execute(
                f"""
                SELECT m.conversation_key,
                       COUNT(*) as unread_count,
                       {mention_sql}
                FROM channels c
                CROSS JOIN messages m
                WHERE COALESCE(c.muted, 0) = 0
                  AND m.type = 'CHAN' AND m.conversation_key = c.key
                  AND {unread_bound(chan_read_at, chan_read_id)}
                  {blocked_sql}
                GROUP BY m.conversation_key
                """,
                (*mention_params, *blocked_params),
            ) as cursor:
                rows = await cursor.fetchall()
            for row in rows:
                state_key = f"channel-{row['conversation_key']}"
                counts[state_key] = row["unread_count"]
                if mention_token and row["has_mention"]:
                    mention_flags[state_key] = True

            # Contact unreads, including DM keys with no contacts row (read at 0).
            priv_bound = unread_bound(
                "COALESCE(ct.last_read_at, 0)", "COALESCE(ct.last_read_message_id, 0)"
            )
            async with conn.execute(
                f"""
                {conv_cte}
                SELECT m.conversation_key,
                       COUNT(*) as unread_count,
                       {mention_sql}
                FROM conv
                LEFT JOIN contacts ct ON ct.public_key = conv.key
                CROSS JOIN messages m
                WHERE m.type = 'PRIV' AND m.conversation_key = conv.key
                  AND {priv_bound}
                  {blocked_sql}
                GROUP BY m.conversation_key
                """,
                ("PRIV", "PRIV", *mention_params, *blocked_params),
            ) as cursor:
                rows = await cursor.fetchall()
            for row in rows:
                state_key = f"contact-{row['conversation_key']}"
                counts[state_key] = row["unread_count"]
                if mention_token and row["has_mention"]:
                    mention_flags[state_key] = True

            async with conn.execute(
                """
                SELECT key, last_read_at
                FROM channels
                """
            ) as cursor:
                rows = await cursor.fetchall()
            for row in rows:
                last_read_ats[f"channel-{row['key']}"] = row["last_read_at"]

            async with conn.execute(
                """
                SELECT public_key, last_read_at
                FROM contacts
                """
            ) as cursor:
                rows = await cursor.fetchall()
            for row in rows:
                last_read_ats[f"contact-{row['public_key']}"] = row["last_read_at"]

            # Message types present, ascending (one index seek per type).
            async with conn.execute(
                """
                WITH RECURSIVE t(msg_type) AS (
                    SELECT (SELECT MIN(type) FROM messages)
                    UNION ALL
                    SELECT (SELECT MIN(type) FROM messages WHERE type > t.msg_type)
                    FROM t WHERE t.msg_type IS NOT NULL
                )
                SELECT msg_type FROM t WHERE msg_type IS NOT NULL
                """
            ) as cursor:
                msg_types = [row["msg_type"] for row in await cursor.fetchall()]

            # Per conversation: the oldest unread message and the latest shown
            # time. The oldest unread is the first row in (received_at, id)
            # order, not a MIN(received_at) with a bare id: sender timestamps
            # are whole seconds (a protocol constraint, see AGENTS.md), so
            # several unread messages routinely share the oldest second and the
            # client orders by (received_at, id) too. Channel keys without a
            # channels row and DM keys without a contacts row count as never
            # read; other types have no read marker at all.
            for msg_type in msg_types:
                if msg_type == "CHAN":
                    marker_join = "LEFT JOIN channels r ON r.key = conv.key"
                    not_muted = "COALESCE(r.muted, 0) = 0"
                    read_at = "COALESCE(r.last_read_at, 0)"
                    read_id = "COALESCE(r.last_read_message_id, 0)"
                elif msg_type == "PRIV":
                    marker_join = "LEFT JOIN contacts r ON r.public_key = conv.key"
                    not_muted = "1"
                    read_at = "COALESCE(r.last_read_at, 0)"
                    read_id = "COALESCE(r.last_read_message_id, 0)"
                else:
                    marker_join = ""
                    not_muted = "1"
                    read_at = "0"
                    read_id = "0"
                async with conn.execute(
                    f"""
                    {conv_cte}
                    SELECT conv.key AS conversation_key,
                           CASE WHEN {not_muted} THEN (
                               SELECT m.id FROM messages m
                               WHERE m.type = ? AND m.conversation_key = conv.key
                                 AND {unread_bound(read_at, read_id)}
                                 {blocked_sql}
                               ORDER BY m.received_at ASC, m.id ASC
                               LIMIT 1
                           ) END AS first_unread_id,
                           (
                               SELECT m.received_at FROM messages m
                               WHERE m.type = ? AND m.conversation_key = conv.key
                                 {blocked_sql}
                               ORDER BY m.received_at DESC
                               LIMIT 1
                           ) AS last_message_time
                    FROM conv
                    {marker_join}
                    WHERE conv.key IS NOT NULL
                    """,
                    (
                        msg_type,
                        msg_type,
                        msg_type,
                        *blocked_params,
                        msg_type,
                        *blocked_params,
                    ),
                ) as cursor:
                    rows = await cursor.fetchall()
                prefix = "channel" if msg_type == "CHAN" else "contact"
                for row in rows:
                    state_key = f"{prefix}-{row['conversation_key']}"
                    if row["first_unread_id"] is not None:
                        first_unread_ids[state_key] = row["first_unread_id"]
                    if row["last_message_time"] is not None:
                        last_message_times[state_key] = row["last_message_time"]

        # Only include last_read_ats for conversations that actually have messages.
        # Without this filter, every contact heard via advertisement (even without
        # any DMs) bloats the payload - 391KB down to ~46KB on a typical database.
        last_read_ats = {k: v for k, v in last_read_ats.items() if k in last_message_times}

        return {
            "counts": counts,
            "mentions": mention_flags,
            "last_message_times": last_message_times,
            "last_read_ats": last_read_ats,
            "first_unread_ids": first_unread_ids,
        }

    @staticmethod
    async def get_conversation_previews(
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
        hidden_hop_widths: list[int] | None = None,
        hide_malformed: bool = False,
        hide_name_filtered: bool = False,
        hide_spam: bool = False,
        hidden_radio_sfs: list[int] | None = None,
    ) -> dict[str, dict[str, Any]]:
        """The newest shown message of every conversation, for the chat list.

        Uses the same hide filters as ``get_unread_counts`` (so the preview is
        the message behind ``last_message_times``). Channel previews are only
        returned for channels the app holds a key for (a ``channels`` row);
        messages left behind by a removed channel are not shown. Text is cut
        to ``PREVIEW_TEXT_CHARS`` characters. Keyed by state key
        (``channel-<KEY>`` / ``contact-<key>``).
        """
        shown_sql, shown_params = MessageRepository._build_shown_incoming_sql(
            blocked_keys,
            blocked_names,
            hidden_hop_widths,
            hidden_radio_sfs,
            hide_malformed,
            hide_name_filtered,
            hide_spam,
        )
        previews: dict[str, dict[str, Any]] = {}
        async with db.readonly() as conn:
            async with conn.execute(
                """
                WITH RECURSIVE t(msg_type) AS (
                    SELECT (SELECT MIN(type) FROM messages)
                    UNION ALL
                    SELECT (SELECT MIN(type) FROM messages WHERE type > t.msg_type)
                    FROM t WHERE t.msg_type IS NOT NULL
                )
                SELECT msg_type FROM t WHERE msg_type IS NOT NULL
                """
            ) as cursor:
                msg_types = [row["msg_type"] for row in await cursor.fetchall()]

            for msg_type in msg_types:
                if msg_type == "CHAN":
                    # Only channels with a key: the channels table is the outer loop.
                    keys_sql = "SELECT key FROM channels"
                    keys_params: tuple[Any, ...] = ()
                else:
                    keys_sql = """WITH RECURSIVE conv(key) AS (
                        SELECT (SELECT MIN(conversation_key) FROM messages WHERE type = ?)
                        UNION ALL
                        SELECT (
                            SELECT MIN(conversation_key) FROM messages
                            WHERE type = ? AND conversation_key > conv.key
                        )
                        FROM conv WHERE conv.key IS NOT NULL
                    )
                    SELECT key FROM conv WHERE key IS NOT NULL"""
                    keys_params = (msg_type, msg_type)
                async with conn.execute(
                    f"""
                    WITH keys(key) AS ({keys_sql}),
                    newest(id) AS (
                        SELECT (
                            SELECT m.id FROM messages m
                            WHERE m.type = ? AND m.conversation_key = keys.key
                              {shown_sql}
                            ORDER BY m.received_at DESC, m.id DESC
                            LIMIT 1
                        )
                        FROM keys
                    )
                    SELECT m.id, m.conversation_key, SUBSTR(m.text, 1, ?) AS text,
                           m.sender_name, m.outgoing, m.received_at
                    FROM newest
                    JOIN messages m ON m.id = newest.id
                    """,
                    (*keys_params, msg_type, *shown_params, PREVIEW_TEXT_CHARS),
                ) as cursor:
                    rows = await cursor.fetchall()
                prefix = "channel" if msg_type == "CHAN" else "contact"
                for row in rows:
                    previews[f"{prefix}-{row['conversation_key']}"] = {
                        "message_id": row["id"],
                        "text": row["text"],
                        "sender_name": row["sender_name"],
                        "outgoing": bool(row["outgoing"]),
                        "received_at": row["received_at"],
                    }
        return previews

    @staticmethod
    async def count_dm_messages(contact_key: str) -> int:
        """Count total DM messages for a contact."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT COUNT(*) as cnt FROM messages WHERE type = 'PRIV' AND conversation_key = ?",
                (contact_key.lower(),),
            ) as cursor:
                row = await cursor.fetchone()
        return row["cnt"] if row else 0

    @staticmethod
    async def get_incoming_dm_paths(contact_key: str, limit: int = 50) -> list[MessagePath]:
        """Paths the newest incoming direct messages from a contact arrived on."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT paths FROM messages WHERE type = 'PRIV' AND conversation_key = ? "
                "AND outgoing = 0 AND paths IS NOT NULL ORDER BY received_at DESC LIMIT ?",
                (contact_key.lower(), limit),
            ) as cursor:
                rows = await cursor.fetchall()
        paths: list[MessagePath] = []
        for row in rows:
            paths.extend(MessageRepository._parse_paths(row["paths"]) or [])
        return paths

    @staticmethod
    async def count_channel_messages_by_sender(sender_key: str) -> int:
        """Count channel messages sent by a specific contact."""
        async with db.heavy_readonly() as conn:
            async with conn.execute(
                "SELECT COUNT(*) as cnt FROM messages WHERE type = 'CHAN' AND sender_key = ?",
                (sender_key.lower(),),
            ) as cursor:
                row = await cursor.fetchone()
        return row["cnt"] if row else 0

    @staticmethod
    async def count_channel_messages_by_sender_name(sender_name: str) -> int:
        """Count channel messages attributed to a display name."""
        async with db.heavy_readonly() as conn:
            async with conn.execute(
                "SELECT COUNT(*) as cnt FROM messages WHERE type = 'CHAN' AND sender_name = ?",
                (sender_name,),
            ) as cursor:
                row = await cursor.fetchone()
        return row["cnt"] if row else 0

    @staticmethod
    async def channel_sender_counts(
        channel_keys: Sequence[str], since: int
    ) -> list[tuple[str, int, int, int]]:
        """Who chatted on these channels since ``since``: ``(sender name, messages,
        first received_at, last received_at)``. Incoming messages only, without
        those flagged as spam. Spam Guard learns its first known people from it."""
        keys = [key.upper() for key in channel_keys]
        if not keys:
            return []
        marks = ",".join("?" * len(keys))
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT sender_name, COUNT(*) AS messages, MIN(received_at) AS first_at, "
                "MAX(received_at) AS last_at FROM messages "
                "WHERE type = 'CHAN' AND received_at >= ? AND outgoing = 0 AND spam = 0 "
                f"AND UPPER(conversation_key) IN ({marks}) AND sender_name IS NOT NULL "
                "GROUP BY sender_name",
                (since, *keys),
            ) as cursor:
                rows = await cursor.fetchall()
        return [
            (row["sender_name"], row["messages"], row["first_at"], row["last_at"]) for row in rows
        ]

    @staticmethod
    async def get_first_channel_message_by_sender_name(sender_name: str) -> int | None:
        """Get the earliest stored channel message timestamp for a display name."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT MIN(received_at) AS first_seen FROM messages WHERE type = 'CHAN' AND sender_name = ?",
                (sender_name,),
            ) as cursor:
                row = await cursor.fetchone()
        return row["first_seen"] if row and row["first_seen"] is not None else None

    @staticmethod
    async def get_channel_stats(conversation_key: str) -> dict:
        """Get channel message statistics: time-windowed counts, first message, unique senders, top senders, path hash widths.

        Returns a dict with message_counts, first_message_at, unique_sender_count, top_senders_24h, path_hash_width_24h.
        """
        import time as _time

        from app.path_utils import bucket_path_hash_widths

        now = int(_time.time())
        t_1h = now - 3600
        t_24h = now - 86400
        t_48h = now - 172800
        t_7d = now - 604800

        async with db.heavy_readonly() as conn:
            async with conn.execute(
                """
                SELECT COUNT(*) AS all_time,
                    SUM(CASE WHEN received_at >= ? THEN 1 ELSE 0 END) AS last_1h,
                    SUM(CASE WHEN received_at >= ? THEN 1 ELSE 0 END) AS last_24h,
                    SUM(CASE WHEN received_at >= ? THEN 1 ELSE 0 END) AS last_48h,
                    SUM(CASE WHEN received_at >= ? THEN 1 ELSE 0 END) AS last_7d,
                    MIN(received_at) AS first_message_at,
                    COUNT(DISTINCT sender_key) AS unique_sender_count
                FROM messages WHERE type = 'CHAN' AND conversation_key = ?
                """,
                (t_1h, t_24h, t_48h, t_7d, conversation_key),
            ) as cursor:
                row = await cursor.fetchone()
            assert row is not None  # Aggregate query always returns a row

            message_counts = {
                "last_1h": row["last_1h"] or 0,
                "last_24h": row["last_24h"] or 0,
                "last_48h": row["last_48h"] or 0,
                "last_7d": row["last_7d"] or 0,
                "all_time": row["all_time"] or 0,
            }

            async with conn.execute(
                """
                SELECT COALESCE(sender_name, sender_key, 'Unknown') AS display_name,
                    sender_key, COUNT(*) AS cnt
                FROM messages
                WHERE type = 'CHAN' AND conversation_key = ?
                    AND received_at >= ? AND sender_key IS NOT NULL
                GROUP BY sender_key ORDER BY cnt DESC LIMIT 5
                """,
                (conversation_key, t_24h),
            ) as cursor:
                top_rows = await cursor.fetchall()
            top_senders = [
                {
                    "sender_name": r["display_name"],
                    "sender_key": r["sender_key"],
                    "message_count": r["cnt"],
                }
                for r in top_rows
            ]

            # Path hash width distribution for last 24h: fetch raw rows under
            # the lock, then release BEFORE the CPU-bound in-Python envelope
            # parse. Parsing can iterate thousands of rows and previously held
            # the DB lock for the whole traversal - blocking every other repo
            # caller on a Pi. Keep the lock only for the fetch.
            async with conn.execute(
                """
                SELECT rp.data FROM raw_packets rp
                JOIN messages m ON rp.message_id = m.id
                WHERE m.type = 'CHAN' AND m.conversation_key = ?
                  AND rp.timestamp >= ?
                """,
                (conversation_key, t_24h),
            ) as cursor:
                rows3 = await cursor.fetchall()
            first_message_at = row["first_message_at"]
            unique_sender_count = row["unique_sender_count"] or 0

        path_hash_width_24h = bucket_path_hash_widths(rows3)

        return {
            "message_counts": message_counts,
            "first_message_at": first_message_at,
            "unique_sender_count": unique_sender_count,
            "top_senders_24h": top_senders,
            "path_hash_width_24h": path_hash_width_24h,
        }

    @staticmethod
    async def count_channels_with_incoming_messages() -> int:
        """Count distinct channel conversations with at least one incoming message."""
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT COUNT(DISTINCT conversation_key) AS cnt
                FROM messages
                WHERE type = 'CHAN' AND outgoing = 0
                """
            ) as cursor:
                row = await cursor.fetchone()
        return int(row["cnt"]) if row and row["cnt"] is not None else 0

    @staticmethod
    async def get_most_active_rooms(sender_key: str, limit: int = 5) -> list[tuple[str, str, int]]:
        """Get channels where a contact has sent the most messages.

        Returns list of (channel_key, channel_name, message_count) tuples.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT m.conversation_key, COALESCE(c.name, m.conversation_key) AS channel_name,
                       COUNT(*) AS cnt
                FROM messages m
                LEFT JOIN channels c ON m.conversation_key = c.key
                WHERE m.type = 'CHAN' AND m.sender_key = ?
                GROUP BY m.conversation_key
                ORDER BY cnt DESC
                LIMIT ?
                """,
                (sender_key.lower(), limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [(row["conversation_key"], row["channel_name"], row["cnt"]) for row in rows]

    @staticmethod
    async def get_most_active_rooms_by_sender_name(
        sender_name: str, limit: int = 5
    ) -> list[tuple[str, str, int]]:
        """Get channels where a display name has sent the most messages."""
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT m.conversation_key, COALESCE(c.name, m.conversation_key) AS channel_name,
                       COUNT(*) AS cnt
                FROM messages m
                LEFT JOIN channels c ON m.conversation_key = c.key
                WHERE m.type = 'CHAN' AND m.sender_name = ?
                GROUP BY m.conversation_key
                ORDER BY cnt DESC
                LIMIT ?
                """,
                (sender_name, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [(row["conversation_key"], row["channel_name"], row["cnt"]) for row in rows]

    @staticmethod
    async def _get_activity_hour_buckets(where_sql: str, params: list[Any]) -> dict[int, int]:
        async with db.readonly() as conn:
            async with conn.execute(
                f"""
                SELECT received_at / 3600 AS hour_bucket, COUNT(*) AS cnt
                FROM messages
                WHERE {where_sql}
                GROUP BY hour_bucket
                """,
                params,
            ) as cursor:
                rows = await cursor.fetchall()
        return {int(row["hour_bucket"]): row["cnt"] for row in rows}

    @staticmethod
    def _build_hourly_activity(
        hour_counts: dict[int, int], now: int
    ) -> list[ContactAnalyticsHourlyBucket]:
        current_hour = now // 3600
        if hour_counts:
            min_hour = min(hour_counts)
        else:
            min_hour = current_hour

        buckets: list[ContactAnalyticsHourlyBucket] = []
        for hour_bucket in range(current_hour - 23, current_hour + 1):
            last_24h_count = hour_counts.get(hour_bucket, 0)

            week_total = 0
            week_samples = 0
            all_time_total = 0
            all_time_samples = 0
            compare_hour = hour_bucket
            while compare_hour >= min_hour:
                count = hour_counts.get(compare_hour, 0)
                all_time_total += count
                all_time_samples += 1
                if week_samples < 7:
                    week_total += count
                    week_samples += 1
                compare_hour -= 24

            buckets.append(
                ContactAnalyticsHourlyBucket(
                    bucket_start=hour_bucket * 3600,
                    last_24h_count=last_24h_count,
                    last_week_average=round(week_total / week_samples, 2) if week_samples else 0,
                    all_time_average=round(all_time_total / all_time_samples, 2)
                    if all_time_samples
                    else 0,
                )
            )
        return buckets

    @staticmethod
    async def _get_weekly_activity(
        where_sql: str,
        params: list[Any],
        now: int,
        weeks: int = 26,
    ) -> list[ContactAnalyticsWeeklyBucket]:
        bucket_seconds = 7 * 24 * 3600
        current_day_start = (now // 86400) * 86400
        start = current_day_start - (weeks - 1) * bucket_seconds

        async with db.readonly() as conn:
            async with conn.execute(
                f"""
                SELECT (received_at - ?) / ? AS bucket_idx, COUNT(*) AS cnt
                FROM messages
                WHERE {where_sql} AND received_at >= ?
                GROUP BY bucket_idx
                """,
                [start, bucket_seconds, *params, start],
            ) as cursor:
                rows = await cursor.fetchall()
        counts = {int(row["bucket_idx"]): row["cnt"] for row in rows}

        return [
            ContactAnalyticsWeeklyBucket(
                bucket_start=start + bucket_idx * bucket_seconds,
                message_count=counts.get(bucket_idx, 0),
            )
            for bucket_idx in range(weeks)
        ]

    @staticmethod
    async def get_contact_activity_series(
        public_key: str,
        now: int | None = None,
    ) -> tuple[list[ContactAnalyticsHourlyBucket], list[ContactAnalyticsWeeklyBucket]]:
        """Get combined DM + channel activity series for a keyed contact."""
        ts = now if now is not None else int(time.time())
        where_sql, params = MessageRepository._contact_activity_filter(public_key)
        hour_counts = await MessageRepository._get_activity_hour_buckets(where_sql, params)
        hourly = MessageRepository._build_hourly_activity(hour_counts, ts)
        weekly = await MessageRepository._get_weekly_activity(where_sql, params, ts)
        return hourly, weekly

    @staticmethod
    async def get_sender_name_activity_series(
        sender_name: str,
        now: int | None = None,
    ) -> tuple[list[ContactAnalyticsHourlyBucket], list[ContactAnalyticsWeeklyBucket]]:
        """Get channel-only activity series for a sender name."""
        ts = now if now is not None else int(time.time())
        where_sql, params = MessageRepository._name_activity_filter(sender_name)
        hour_counts = await MessageRepository._get_activity_hour_buckets(where_sql, params)
        hourly = MessageRepository._build_hourly_activity(hour_counts, ts)
        weekly = await MessageRepository._get_weekly_activity(where_sql, params, ts)
        return hourly, weekly
