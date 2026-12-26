"""Read-only queries behind ``GET /api/display/feed``.

A wall display polls this every few seconds against databases of around 1 GB,
so every query is bounded: the message search looks at the newest
``SCAN_ROWS`` channel messages, the counts at the asked time window, and the
contacts come from an index seek per contact type. Channel messages only; no
query here can return a direct or room server message.
"""

from app.database import db
from app.mesh_names import name_keys, sql_name_key_expr
from app.meshcomod_contact import MESHCOMOD_COMMAND_CONTACT_PREFIX
from app.repository.messages import MessageRepository

SCAN_ROWS = 2000
TEXT_CHARS = 200
MAX_ACTIVITY_CHANNELS = 20
_CONTACT_TYPES = (0, 1, 2, 3, 4)


class DisplayRepository:
    @staticmethod
    def _shown_sql(
        blocked_keys: list[str] | None,
        blocked_names: list[str] | None,
        hidden_hop_widths: list[int] | None,
        hidden_radio_sfs: list[int] | None,
        hide_malformed: bool,
        hide_name_filtered: bool,
        hide_spam: bool,
        hide_duplicates: bool,
    ) -> tuple[str, list[str]]:
        """What the chat shows of channel rows ``m`` joined to channels ``c``.

        The unread and preview filters, plus muted channels, reactions (chat
        draws them on their target) and the 'Hide duplicates' setting.
        """
        sql, params = MessageRepository._build_shown_incoming_sql(
            blocked_keys,
            blocked_names,
            hidden_hop_widths,
            hidden_radio_sfs,
            hide_malformed,
            hide_name_filtered,
            hide_spam,
        )
        sql += " AND COALESCE(c.muted, 0) = 0 AND NOT is_reaction_text(m.text)"
        if hide_duplicates:
            sql += " AND NOT (m.outgoing = 0 AND m.duplicate = 1 AND m.spam = 0)"
        return sql, params

    @staticmethod
    async def get_latest_messages(limit: int, **hidden) -> list[dict]:
        """Newest shown channel messages, newest first."""
        shown_sql, params = DisplayRepository._shown_sql(**hidden)
        # The floor keeps the walk short when the filters hide nearly everything.
        query = f"""
            SELECT m.id, c.name AS channel, m.sender_name, m.text, m.outgoing, m.received_at
            FROM messages m INDEXED BY idx_messages_type_received_conversation
            CROSS JOIN channels c ON c.key = m.conversation_key
            WHERE m.type = 'CHAN'
              AND m.received_at >= COALESCE((
                  SELECT received_at FROM messages
                  WHERE type = 'CHAN' ORDER BY received_at DESC LIMIT 1 OFFSET ?
              ), 0)
              {shown_sql}
            ORDER BY m.received_at DESC, m.id DESC
            LIMIT ?
        """
        async with db.readonly() as conn:
            async with conn.execute(query, (SCAN_ROWS - 1, *params, limit)) as cursor:
                rows = await cursor.fetchall()
        return [dict(row) for row in rows]

    @staticmethod
    async def get_channel_activity(since: int, **hidden) -> list[dict]:
        """Shown messages per channel received at or after ``since``, busiest first."""
        shown_sql, params = DisplayRepository._shown_sql(**hidden)
        query = f"""
            SELECT c.name AS channel, COUNT(*) AS count
            FROM messages m INDEXED BY idx_messages_type_received_conversation
            CROSS JOIN channels c ON c.key = m.conversation_key
            WHERE m.type = 'CHAN' AND m.received_at >= ?
              {shown_sql}
            GROUP BY m.conversation_key
            ORDER BY count DESC, c.name
        """
        async with db.readonly() as conn:
            async with conn.execute(query, (since, *params)) as cursor:
                rows = await cursor.fetchall()
        return [dict(row) for row in rows]

    @staticmethod
    async def get_recent_contacts(
        limit: int,
        blocked_keys: list[str] | None,
        blocked_names: list[str] | None,
    ) -> list[dict]:
        """Most recently heard contacts, newest first, blocked ones left out."""
        where = "last_seen IS NOT NULL AND public_key NOT LIKE ?"
        params: list = [f"{MESHCOMOD_COMMAND_CONTACT_PREFIX}%"]
        if blocked_keys:
            where += f" AND public_key NOT IN ({','.join('?' for _ in blocked_keys)})"
            params.extend(key.lower() for key in blocked_keys)
        if blocked_names:
            keys = sorted(name_keys(blocked_names))
            where += f" AND COALESCE(name, '') NOT IN ({','.join('?' for _ in blocked_names)})"
            params.extend(blocked_names)
            if keys:
                where += (
                    f" AND COALESCE({sql_name_key_expr('name')}, '') NOT IN"
                    f" ({','.join('?' for _ in keys)})"
                )
                params.extend(keys)
        # One (type, last_seen) index seek per type, instead of sorting the table.
        per_type = " UNION ALL ".join(
            "SELECT * FROM (SELECT public_key, COALESCE(NULLIF(TRIM(nickname), ''), name)"
            f" AS name, type, last_seen FROM contacts WHERE type = {contact_type} AND {where}"
            " ORDER BY last_seen DESC LIMIT ?)"
            for contact_type in _CONTACT_TYPES
        )
        query = f"SELECT * FROM ({per_type}) ORDER BY last_seen DESC, public_key LIMIT ?"
        values: list = []
        for _ in _CONTACT_TYPES:
            values.extend([*params, limit])
        async with db.readonly() as conn:
            async with conn.execute(query, (*values, limit)) as cursor:
                rows = await cursor.fetchall()
        return [dict(row) for row in rows]
