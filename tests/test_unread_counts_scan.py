"""Unread counts: pinned behaviour and old/new equivalence.

``MessageRepository.get_unread_counts`` reads only each conversation's unread
tail. ``_reference_unread_counts`` below is the previous implementation (whole
type scans plus a ROW_NUMBER window), kept here only to prove the rewrite
returns identical results on a large randomised dataset.
"""

import json
import random

import pytest

from app.repository import ChannelRepository, MessageRepository
from app.repository import messages as messages_module

R = MessageRepository


async def _reference_unread_counts(
    name: str | None = None,
    blocked_keys: list[str] | None = None,
    blocked_names: list[str] | None = None,
    hidden_hop_widths: list[int] | None = None,
    hide_malformed: bool = False,
    hide_name_filtered: bool = False,
    hide_spam: bool = False,
    hidden_radio_sfs: list[int] | None = None,
) -> dict:
    """The pre-rewrite get_unread_counts, verbatim apart from names."""
    counts: dict[str, int] = {}
    mention_flags: dict[str, bool] = {}
    last_message_times: dict[str, int] = {}
    last_read_ats: dict[str, int | None] = {}
    first_unread_ids: dict[str, int | None] = {}
    mention_token = f"@[{name}]" if name else None

    blocked_clause, blocked_params = R._build_blocked_incoming_clause(
        "m", blocked_keys, blocked_names
    )
    blocked_sql = f" AND {blocked_clause}" if blocked_clause else ""
    for clause in (
        R._build_hidden_hop_width_clause("m", hidden_hop_widths),
        R._build_hidden_radio_sf_clause("m", hidden_radio_sfs),
        R._build_hidden_malformed_clause("m", hide_malformed),
        R._build_hidden_name_filter_clause("m", hide_name_filtered),
        R._build_hidden_spam_clause("m", hide_spam),
    ):
        if clause:
            blocked_sql += f" AND {clause}"
    blocked_sql += f" AND {R._build_cli_command_clause('m')}"

    last_time_clause, last_time_params = R._build_blocked_incoming_clause(
        blocked_keys=blocked_keys, blocked_names=blocked_names
    )
    last_time_clauses = [
        c
        for c in (
            last_time_clause,
            R._build_hidden_hop_width_clause("", hidden_hop_widths),
            R._build_hidden_radio_sf_clause("", hidden_radio_sfs),
            R._build_hidden_malformed_clause("", hide_malformed),
            R._build_hidden_name_filter_clause("", hide_name_filtered),
            R._build_hidden_spam_clause("", hide_spam),
            R._build_cli_command_clause(""),
        )
        if c
    ]
    last_time_where_sql = f"WHERE {' AND '.join(last_time_clauses)}" if last_time_clauses else ""

    async with messages_module.db.readonly() as conn:
        async with conn.execute(
            f"""
            SELECT m.conversation_key, COUNT(*) as unread_count,
                   SUM(CASE WHEN ? <> '' AND INSTR(LOWER(m.text), LOWER(?)) > 0
                            AND NOT is_reaction_text(m.text) THEN 1 ELSE 0 END) > 0 as has_mention
            FROM messages m
            JOIN channels c ON m.conversation_key = c.key
            WHERE m.type = 'CHAN' AND m.outgoing = 0
              AND (m.received_at > COALESCE(c.last_read_at, 0)
                   OR (m.received_at = COALESCE(c.last_read_at, 0)
                       AND m.id > COALESCE(c.last_read_message_id, 0)))
              AND COALESCE(c.muted, 0) = 0
              {blocked_sql}
            GROUP BY m.conversation_key
            """,
            (mention_token or "", mention_token or "", *blocked_params),
        ) as cursor:
            rows = await cursor.fetchall()
        for row in rows:
            key = f"channel-{row['conversation_key']}"
            counts[key] = row["unread_count"]
            if mention_token and row["has_mention"]:
                mention_flags[key] = True

        async with conn.execute(
            f"""
            SELECT m.conversation_key, COUNT(*) as unread_count,
                   SUM(CASE WHEN ? <> '' AND INSTR(LOWER(m.text), LOWER(?)) > 0
                            AND NOT is_reaction_text(m.text) THEN 1 ELSE 0 END) > 0 as has_mention
            FROM messages m
            LEFT JOIN contacts ct ON m.conversation_key = ct.public_key
            WHERE m.type = 'PRIV' AND m.outgoing = 0
              AND (m.received_at > COALESCE(ct.last_read_at, 0)
                   OR (m.received_at = COALESCE(ct.last_read_at, 0)
                       AND m.id > COALESCE(ct.last_read_message_id, 0)))
              {blocked_sql}
            GROUP BY m.conversation_key
            """,
            (mention_token or "", mention_token or "", *blocked_params),
        ) as cursor:
            rows = await cursor.fetchall()
        for row in rows:
            key = f"contact-{row['conversation_key']}"
            counts[key] = row["unread_count"]
            if mention_token and row["has_mention"]:
                mention_flags[key] = True

        async with conn.execute("SELECT key, last_read_at FROM channels") as cursor:
            for row in await cursor.fetchall():
                last_read_ats[f"channel-{row['key']}"] = row["last_read_at"]
        async with conn.execute("SELECT public_key, last_read_at FROM contacts") as cursor:
            for row in await cursor.fetchall():
                last_read_ats[f"contact-{row['public_key']}"] = row["last_read_at"]

        async with conn.execute(
            f"""
            WITH ranked AS (
                SELECT m.type, m.conversation_key, m.id,
                       ROW_NUMBER() OVER (
                           PARTITION BY m.type, m.conversation_key
                           ORDER BY m.received_at ASC, m.id ASC
                       ) AS rn
                FROM messages m
                LEFT JOIN channels c ON m.type = 'CHAN' AND m.conversation_key = c.key
                LEFT JOIN contacts ct ON m.type = 'PRIV' AND m.conversation_key = ct.public_key
                WHERE m.outgoing = 0
                  AND (
                      m.received_at > COALESCE(
                          CASE WHEN m.type = 'CHAN' THEN c.last_read_at ELSE ct.last_read_at END, 0)
                      OR (
                          m.received_at = COALESCE(
                              CASE WHEN m.type = 'CHAN' THEN c.last_read_at
                                   ELSE ct.last_read_at END, 0)
                          AND m.id > COALESCE(
                              CASE WHEN m.type = 'CHAN' THEN c.last_read_message_id
                                   ELSE ct.last_read_message_id END, 0)
                      )
                  )
                  AND (m.type <> 'CHAN' OR COALESCE(c.muted, 0) = 0)
                  {blocked_sql}
            )
            SELECT type, conversation_key, id FROM ranked WHERE rn = 1
            """,
            blocked_params,
        ) as cursor:
            rows = await cursor.fetchall()
        for row in rows:
            prefix = "channel" if row["type"] == "CHAN" else "contact"
            first_unread_ids[f"{prefix}-{row['conversation_key']}"] = row["id"]

        async with conn.execute(
            f"""
            SELECT type, conversation_key, MAX(received_at) as last_message_time
            FROM messages
            {last_time_where_sql}
            GROUP BY type, conversation_key
            """,
            last_time_params,
        ) as cursor:
            rows = await cursor.fetchall()
        for row in rows:
            prefix = "channel" if row["type"] == "CHAN" else "contact"
            last_message_times[f"{prefix}-{row['conversation_key']}"] = row["last_message_time"]

    last_read_ats = {k: v for k, v in last_read_ats.items() if k in last_message_times}
    return {
        "counts": counts,
        "mentions": mention_flags,
        "last_message_times": last_message_times,
        "last_read_ats": last_read_ats,
        "first_unread_ids": first_unread_ids,
    }


async def _insert_message(
    conn,
    msg_type: str,
    key: str,
    text: str,
    received_at: int,
    *,
    outgoing: int = 0,
    sender_key: str | None = None,
    sender_name: str | None = None,
    paths: str | None = None,
    txt_type: int = 0,
    malformed: int = 0,
    name_filtered: int = 0,
    spam: int = 0,
    radio_sf: int | None = None,
) -> int:
    cursor = await conn.execute(
        """
        INSERT INTO messages (type, conversation_key, text, sender_timestamp, received_at,
                              paths, txt_type, outgoing, sender_name, sender_key,
                              malformed, name_filtered, spam, radio_sf)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            msg_type,
            key,
            text,
            received_at,
            received_at,
            paths,
            txt_type,
            outgoing,
            sender_name,
            sender_key,
            malformed,
            name_filtered,
            spam,
            radio_sf,
        ),
    )
    return cursor.lastrowid


async def _channel(conn, key: str, last_read_at=None, last_read_id=None, muted=0) -> None:
    await conn.execute(
        "INSERT INTO channels (key, name, last_read_at, last_read_message_id, muted)"
        " VALUES (?, ?, ?, ?, ?)",
        (key, f"#{key[:6]}", last_read_at, last_read_id, muted),
    )


async def _contact(conn, key: str, last_read_at=None, last_read_id=None) -> None:
    await conn.execute(
        "INSERT INTO contacts (public_key, name, last_read_at, last_read_message_id)"
        " VALUES (?, ?, ?, ?)",
        (key, f"n{key[:6]}", last_read_at, last_read_id),
    )


CHAN_A = "A1" * 16
CHAN_B = "B2" * 16
CHAN_ORPHAN = "C3" * 16
DM_A = "d4" * 32
DM_ORPHAN = "e5" * 32


class TestUnreadCountsPinned:
    """Behaviour pinned before the per-conversation rewrite."""

    @pytest.mark.asyncio
    async def test_never_read_conversations_count_everything(self, test_db):
        conn = test_db.conn
        await _channel(conn, CHAN_A)
        await _contact(conn, DM_A)
        c1 = await _insert_message(conn, "CHAN", CHAN_A, "Bob: one", 100)
        await _insert_message(conn, "CHAN", CHAN_A, "Bob: two", 200)
        d1 = await _insert_message(conn, "PRIV", DM_A, "hi", 150)
        await conn.commit()

        result = await R.get_unread_counts(None)

        assert result["counts"] == {f"channel-{CHAN_A}": 2, f"contact-{DM_A}": 1}
        assert result["first_unread_ids"] == {f"channel-{CHAN_A}": c1, f"contact-{DM_A}": d1}
        assert result["last_message_times"] == {f"channel-{CHAN_A}": 200, f"contact-{DM_A}": 150}
        assert result["last_read_ats"] == {f"channel-{CHAN_A}": None, f"contact-{DM_A}": None}

    @pytest.mark.asyncio
    async def test_fully_read_conversation_keeps_times_only(self, test_db):
        conn = test_db.conn
        await _insert_message(conn, "CHAN", CHAN_A, "Bob: old", 400)
        edge = await _insert_message(conn, "CHAN", CHAN_A, "Bob: @[Me] edge", 500)
        await _channel(conn, CHAN_A, last_read_at=500, last_read_id=edge)
        # Same second as the marker but no message id: the edge row is unread.
        b_edge = await _insert_message(conn, "CHAN", CHAN_B, "Bob: edge", 500)
        await _channel(conn, CHAN_B, last_read_at=500)
        await conn.commit()

        result = await R.get_unread_counts("Me")

        assert result["counts"] == {f"channel-{CHAN_B}": 1}
        assert result["mentions"] == {}
        assert result["first_unread_ids"] == {f"channel-{CHAN_B}": b_edge}
        assert result["last_message_times"] == {
            f"channel-{CHAN_A}": 500,
            f"channel-{CHAN_B}": 500,
        }
        assert result["last_read_ats"] == {f"channel-{CHAN_A}": 500, f"channel-{CHAN_B}": 500}

    @pytest.mark.asyncio
    async def test_orphan_conversation_keys(self, test_db):
        """A channel key with no channels row gets a boundary and a time but no
        count; a DM key with no contacts row counts every incoming message."""
        conn = test_db.conn
        c1 = await _insert_message(conn, "CHAN", CHAN_ORPHAN, "Bob: @[Me] lost", 100)
        d1 = await _insert_message(conn, "PRIV", DM_ORPHAN, "@[me] who", 120)
        await _insert_message(conn, "PRIV", DM_ORPHAN, "again", 130)
        await conn.commit()

        result = await R.get_unread_counts("Me")

        assert result["counts"] == {f"contact-{DM_ORPHAN}": 2}
        assert result["mentions"] == {f"contact-{DM_ORPHAN}": True}
        assert result["first_unread_ids"] == {
            f"channel-{CHAN_ORPHAN}": c1,
            f"contact-{DM_ORPHAN}": d1,
        }
        assert result["last_message_times"] == {
            f"channel-{CHAN_ORPHAN}": 100,
            f"contact-{DM_ORPHAN}": 130,
        }
        assert result["last_read_ats"] == {}

    @pytest.mark.asyncio
    async def test_key_case_must_match_exactly(self, test_db):
        """Keys join case-sensitively: a lower-case channel key is an orphan."""
        conn = test_db.conn
        await _channel(conn, CHAN_A, last_read_at=10_000)
        lower = CHAN_A.lower()
        c1 = await _insert_message(conn, "CHAN", lower, "Bob: x", 100)
        await conn.commit()

        result = await R.get_unread_counts(None)

        assert result["counts"] == {}
        assert result["first_unread_ids"] == {f"channel-{lower}": c1}
        assert result["last_read_ats"] == {}

    @pytest.mark.asyncio
    async def test_mentions_only_from_unread_and_not_reactions(self, test_db):
        conn = test_db.conn
        await _channel(conn, CHAN_A, last_read_at=100)
        await _channel(conn, CHAN_B, last_read_at=100)
        await _contact(conn, DM_A, last_read_at=100)
        # Read mention does not flag; unread reaction does not flag.
        await _insert_message(conn, "CHAN", CHAN_A, "Bob: @[Me] old", 90)
        await _insert_message(conn, "CHAN", CHAN_A, "Bob: @[Me]\U0001f44d\nABCD1234", 110)
        await _insert_message(conn, "CHAN", CHAN_B, "Bob: hey @[ME] look", 110)
        await _insert_message(conn, "PRIV", DM_A, "@[me] hi", 110)
        await conn.commit()

        result = await R.get_unread_counts("Me")

        assert result["counts"] == {
            f"channel-{CHAN_A}": 1,
            f"channel-{CHAN_B}": 1,
            f"contact-{DM_A}": 1,
        }
        assert result["mentions"] == {f"channel-{CHAN_B}": True, f"contact-{DM_A}": True}

    @pytest.mark.asyncio
    async def test_blocked_sender_excluded_everywhere(self, test_db):
        conn = test_db.conn
        blocked = "f6" * 32
        await _channel(conn, CHAN_A)
        await _contact(conn, blocked)
        await _insert_message(conn, "PRIV", blocked, "spam", 100, sender_key=blocked)
        await _insert_message(conn, "CHAN", CHAN_A, "Spammer: x", 100, sender_name="Spammer")
        await _insert_message(conn, "CHAN", CHAN_A, "Spammer: y", 110)  # name from text
        c3 = await _insert_message(conn, "CHAN", CHAN_A, "Ann: ok", 105, sender_name="Ann")
        await conn.commit()

        result = await R.get_unread_counts(None, blocked_keys=[blocked], blocked_names=["Spammer"])

        assert result["counts"] == {f"channel-{CHAN_A}": 1}
        assert result["first_unread_ids"] == {f"channel-{CHAN_A}": c3}
        assert result["last_message_times"] == {f"channel-{CHAN_A}": 105}

    @pytest.mark.asyncio
    async def test_outgoing_only_conversation(self, test_db):
        conn = test_db.conn
        await _contact(conn, DM_A)
        await _insert_message(conn, "PRIV", DM_A, "me 1", 100, outgoing=1)
        await _insert_message(conn, "PRIV", DM_A, "me 2", 200, outgoing=1)
        await conn.commit()

        result = await R.get_unread_counts(None, blocked_keys=[DM_A])

        assert result["counts"] == {}
        assert result["first_unread_ids"] == {}
        assert result["last_message_times"] == {f"contact-{DM_A}": 200}
        assert result["last_read_ats"] == {f"contact-{DM_A}": None}

    @pytest.mark.asyncio
    async def test_muted_channel_keeps_time_only(self, test_db):
        conn = test_db.conn
        await _channel(conn, CHAN_A, muted=1)
        await _insert_message(conn, "CHAN", CHAN_A, "Bob: m", 100)
        await conn.commit()

        result = await R.get_unread_counts(None)

        assert result["counts"] == {}
        assert result["first_unread_ids"] == {}
        assert result["last_message_times"] == {f"channel-{CHAN_A}": 100}

    @pytest.mark.asyncio
    async def test_api_channel_helpers_agree(self, test_db):
        """Rows written through the repositories go through the same path."""
        await ChannelRepository.upsert(key=CHAN_B, name="Public")
        msg_id = await R.create(
            msg_type="CHAN",
            text="Bob: hello",
            received_at=1001,
            conversation_key=CHAN_B,
            sender_timestamp=1001,
        )
        result = await R.get_unread_counts(None)
        assert result["counts"] == {f"channel-{CHAN_B}": 1}
        assert result["first_unread_ids"] == {f"channel-{CHAN_B}": msg_id}


def _paths(rng: random.Random) -> str | None:
    pick = rng.random()
    if pick < 0.3:
        return None
    if pick < 0.35:
        return "not json"
    entries = []
    for _ in range(rng.randint(1, 2)):
        width = rng.choice([1, 2, 3])
        hops = rng.randint(0, 3)
        entries.append({"path": "ab" * width * hops, "path_len": hops})
    return json.dumps(entries)


async def _seed_random(conn, seed: int) -> None:
    rng = random.Random(seed)
    base = 1_000_000
    names = ["Ann", "Bob", "Spammer", "Bot1", "Me"]
    blocked_dm = "0b" * 32

    chan_keys = [f"{i:02X}" * 16 for i in range(1, 19)]
    dm_keys = [f"{i:02x}" * 32 for i in range(40, 70)] + [blocked_dm]
    orphan_chans = [f"{i:02X}" * 16 for i in range(90, 93)] + [chan_keys[0].lower()]
    orphan_dms = [f"{i:02x}" * 32 for i in range(200, 205)]

    messages: list[tuple[str, str]] = []
    for key in chan_keys + orphan_chans:
        messages += [("CHAN", key)] * rng.randint(0, 120)
    for key in dm_keys + orphan_dms:
        messages += [("PRIV", key)] * rng.randint(0, 40)
    messages += [("XTRA", dm_keys[0])] * 5  # an unknown type still gets a boundary
    messages += [("XTRA", "zz")] * 3
    rng.shuffle(messages)

    ids_by_key: dict[str, list[tuple[int, int]]] = {}
    for n, (msg_type, key) in enumerate(messages):
        received_at = base + rng.randint(0, 400)  # narrow range: many same-second ties
        name = rng.choice(names)
        roll = rng.random()
        if roll < 0.1:
            text = f"{name}: hello @[me] #{n}"
        elif roll < 0.15:
            text = f"{name}: @[Me]\U0001f44d\nABCD{n:04d}"
        elif roll < 0.18:
            text = f"@[ME] r:1a2b:{n:02x}"
        else:
            text = f"{name}: msg {n}"
        msg_id = await _insert_message(
            conn,
            msg_type,
            key,
            text,
            received_at,
            outgoing=1 if rng.random() < 0.2 else 0,
            sender_key=rng.choice([None, blocked_dm, "aa" * 32]),
            sender_name=rng.choice([None, name]),
            paths=_paths(rng),
            txt_type=3 if rng.random() < 0.05 else rng.choice([0, 0, 1]),
            malformed=1 if rng.random() < 0.05 else 0,
            name_filtered=1 if rng.random() < 0.05 else 0,
            spam=1 if rng.random() < 0.05 else 0,
            radio_sf=rng.choice([None, 7, 8, 12]),
        )
        ids_by_key.setdefault(key, []).append((received_at, msg_id))

    def marker(key: str) -> tuple[int | None, int | None]:
        rows = sorted(ids_by_key.get(key, []))
        roll = rng.random()
        if roll < 0.2 or not rows:
            return None, None  # never read
        if roll < 0.3:
            return base + 10_000, None  # fully read
        received_at, msg_id = rows[rng.randrange(len(rows))]
        return received_at, rng.choice([None, msg_id, msg_id - 1, msg_id + 3])

    for i, key in enumerate(chan_keys):
        read_at, read_id = marker(key)
        await _channel(
            conn, key, read_at, read_id, muted=1 if i % 6 == 0 else rng.choice([0, None])
        )
    for key in dm_keys:
        read_at, read_id = marker(key)
        await _contact(conn, key, read_at, read_id)
    # Rows with no messages at all must not appear in last_read_ats.
    await _channel(conn, "EE" * 16, base, None)
    await _contact(conn, "ef" * 32, base, None)
    await conn.commit()


FILTER_CASES = [
    {},
    {"name": "Me"},
    {"name": "me", "blocked_keys": ["0b" * 32], "blocked_names": ["Spammer", "Bot1"]},
    {"name": "Me", "hidden_hop_widths": [1]},
    {"hidden_hop_widths": [2, 3], "hidden_radio_sfs": [0, 8]},
    {"name": "Me", "hide_malformed": True, "hide_name_filtered": True, "hide_spam": True},
    {
        "name": "Me",
        "blocked_keys": ["0b" * 32, "aa" * 32],
        "blocked_names": ["Ann"],
        "hidden_hop_widths": [1, 2, 3],
        "hidden_radio_sfs": [12],
        "hide_malformed": True,
        "hide_name_filtered": True,
        "hide_spam": True,
    },
]


class TestUnreadCountsEquivalence:
    @pytest.mark.asyncio
    @pytest.mark.parametrize("seed", [1, 2, 3])
    async def test_matches_reference_on_random_data(self, test_db, seed):
        await _seed_random(test_db.conn, seed)
        for case in FILTER_CASES:
            expected = await _reference_unread_counts(**case)
            actual = await R.get_unread_counts(**case)
            assert expected["counts"], case  # the dataset exercises real unreads
            assert actual == expected, case

    @pytest.mark.asyncio
    async def test_messages_reads_are_bounded_per_conversation(self, test_db):
        """No statement walks every message of a type: each messages access is
        keyed on (type, conversation_key)."""
        await _seed_random(test_db.conn, 4)
        plans: list[str] = []
        conn = test_db.conn
        original_execute = conn.execute

        def capturing_execute(sql, params=()):
            if "messages" in sql and not sql.lstrip().upper().startswith("EXPLAIN"):
                plans.append((sql, params))
            return original_execute(sql, params)

        conn.execute = capturing_execute
        try:
            await R.get_unread_counts("Me", blocked_names=["Spammer"], hidden_hop_widths=[1])
        finally:
            conn.execute = original_execute

        assert plans
        for sql, params in plans:
            async with original_execute(f"EXPLAIN QUERY PLAN {sql}", params) as cursor:
                details = [row[3] for row in await cursor.fetchall()]
            message_steps = [d for d in details if d.split()[1:2] in (["m"], ["messages"])]
            assert message_steps, details
            for detail in message_steps:
                assert detail.startswith("SEARCH"), details
                if detail.split()[1] == "m":
                    # Row reads: one (type, conversation_key) range each.
                    assert "conversation_key=?" in detail, details
                else:
                    # Key and type enumeration: MIN() over an index, a single seek.
                    assert "COVERING INDEX" in detail, details
                    assert "MIN(" in sql, sql
