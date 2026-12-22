"""The SQL only the MCP tools need. Read-only connections, bounded results."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import aiosqlite

from app.database import db
from app.mcp_server.views import clean_name, shown_channel_text
from app.meshcomod_contact import MESHCOMOD_COMMAND_CONTACT_PREFIX
from app.models import Contact
from app.repository import AppSettingsRepository, ContactRepository, MessageRepository
from app.services.bot_lists import bot_lists

_CHANNEL_SENDER = (
    "COALESCE(m.sender_name, CASE WHEN instr(m.text, ': ') BETWEEN 2 AND 50 "
    "THEN substr(m.text, 1, instr(m.text, ': ') - 1) ELSE '' END)"
)


def _text_has(stored: str | None, needle: str) -> int:
    return int(needle in shown_channel_text(stored or "").casefold())


def _name_has(name: str | None, needle: str) -> int:
    return int(needle in (clean_name(name) or "").casefold())


def _name_is(name: str | None, wanted: str) -> int:
    return int((name or "").strip().casefold() == wanted)


@asynccontextmanager
async def _reader() -> AsyncIterator[aiosqlite.Connection]:
    """A reader with our match functions; leaves the last reader for the app.

    They compare with the cleaned text a tool returns. A LIKE on the stored text
    would let a caller guess a removed key one digit at a time, and it folds
    only A to Z.
    """
    async with db.heavy_readonly() as conn:
        for name, function in (
            ("mcp_text_has", _text_has),
            ("mcp_name_has", _name_has),
            ("mcp_name_is", _name_is),
        ):
            await conn.create_function(name, 2, function, deterministic=True)
        yield conn


async def channel_message_sql(
    *, channel_keys: list[str], text: str | None, sender: str | None, since: int, limit: int
) -> tuple[str, list[Any]]:
    settings = await AppSettingsRepository.get()
    blocked_keys, blocked_names = await bot_lists.hidden_senders(settings)
    shown, params = MessageRepository._build_shown_incoming_sql(
        blocked_keys,
        blocked_names,
        settings.hidden_hop_widths or None,
        settings.hidden_radio_sfs or None,
        settings.hide_malformed,
        settings.hide_name_filtered,
        settings.hide_spam,
    )
    where = shown + " AND NOT is_reaction_text(m.text)"
    if settings.hide_duplicates:
        where += " AND NOT (m.outgoing = 0 AND m.duplicate = 1 AND m.spam = 0)"
    if text:
        where += " AND mcp_text_has(m.text, ?)"
        params = [*params, text.casefold()]
    if sender:
        where += f" AND mcp_name_has({_CHANNEL_SENDER}, ?)"
        params = [*params, sender.casefold()]
    keys = [key.upper() for key in channel_keys]
    sql = (
        "SELECT m.id, m.conversation_key, m.sender_name, m.text, m.received_at, m.outgoing, "
        "m.paths FROM messages m WHERE m.type = 'CHAN' "
        f"AND m.conversation_key IN ({','.join('?' for _ in keys)}) "
        f"AND m.received_at >= ? {where} ORDER BY m.received_at DESC, m.id DESC LIMIT ?"
    )
    return sql, [*keys, since, *params, limit]


async def search_channel_messages(
    *, channel_keys: list[str], text: str | None, sender: str | None, since: int, limit: int
) -> list[dict]:
    """Channel messages the chat shows, newest first. Direct messages cannot match."""
    if not channel_keys:
        return []
    sql, params = await channel_message_sql(
        channel_keys=channel_keys, text=text, sender=sender, since=since, limit=limit
    )
    async with _reader() as conn:
        async with conn.execute(sql, params) as cursor:
            return [dict(row) for row in await cursor.fetchall()]


async def channel_message_times(channel_keys: list[str]) -> dict[str, tuple[int, int]]:
    """(oldest, newest) ``received_at`` per channel: two index seeks each."""
    out: dict[str, tuple[int, int]] = {}
    sql = (
        "SELECT received_at FROM messages WHERE type = 'CHAN' AND conversation_key = ? "
        "ORDER BY received_at {} LIMIT 1"
    )
    async with _reader() as conn:
        for key in channel_keys:
            found = []
            for direction in ("ASC", "DESC"):
                async with conn.execute(sql.format(direction), (key.upper(),)) as cursor:
                    row = await cursor.fetchone()
                if row is not None:
                    found.append(int(row["received_at"]))
            if len(found) == 2:
                out[key] = (found[0], found[1])
    return out


async def count_contacts() -> int:
    async with _reader() as conn:
        async with conn.execute("SELECT COUNT(*) AS n FROM contacts") as cursor:
            row = await cursor.fetchone()
    return int(row["n"]) if row else 0


async def find_contacts(
    *,
    query: str | None = None,
    exact: bool = False,
    kind: int | None = None,
    heard_from: int | None = None,
    heard_before: int | None = None,
    limit: int,
) -> tuple[list[Contact], int]:
    """Contacts by name or key prefix; most recently heard first, and the total."""
    where = "public_key NOT LIKE ?"
    params: list[Any] = [f"{MESHCOMOD_COMMAND_CONTACT_PREFIX}%"]
    if query and exact:
        where += " AND mcp_name_is(name, ?)"
        params.append(query.casefold())
    elif query:
        where += " AND (mcp_name_has(name, ?) OR public_key LIKE ? ESCAPE '\\')"
        params += [query.casefold(), f"{MessageRepository._escape_like(query.lower())}%"]
    if kind is not None:
        where += " AND type = ?"
        params.append(kind)
    if heard_from is not None:
        where += " AND last_seen >= ?"
        params.append(heard_from)
    if heard_before is not None:
        where += " AND last_seen < ?"
        params.append(heard_before)
    async with _reader() as conn:
        async with conn.execute(
            f"SELECT COUNT(*) AS n FROM contacts WHERE {where}", params
        ) as cursor:
            row = await cursor.fetchone()
        async with conn.execute(
            f"SELECT * FROM contacts WHERE {where} "
            "ORDER BY last_seen IS NULL, last_seen DESC, public_key LIMIT ?",
            [*params, limit],
        ) as cursor:
            rows = await cursor.fetchall()
    return [ContactRepository._row_to_contact(r) for r in rows], int(row["n"]) if row else 0


async def contacts_by_key_prefix(prefix: str, limit: int) -> list[Contact]:
    async with _reader() as conn:
        async with conn.execute(
            "SELECT * FROM contacts WHERE public_key LIKE ? ORDER BY public_key LIMIT ?",
            (f"{prefix.lower()}%", limit),
        ) as cursor:
            rows = await cursor.fetchall()
    return [ContactRepository._row_to_contact(r) for r in rows]
