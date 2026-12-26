import logging
import time
from collections.abc import Mapping
from typing import Any, Literal

from app.database import db
from app.models import (
    CONTACT_TYPE_CLIENT,
    REMOTE_CLI_FLAG,
    TELEMETRY_PERM_MASK,
    Contact,
    ContactAdvertPath,
    ContactAdvertPathSummary,
    ContactLocationHistory,
    ContactNameHistory,
    ContactPathOutcome,
    ContactUpsert,
)
from app.path_utils import first_hop_hex, normalize_contact_route, normalize_route_override

logger = logging.getLogger(__name__)

# A contact first heard longer ago than this is one we have known for a while,
# and after the second span one we have known for long.
KNOWN_AFTER_SECONDS = 86400
LONG_KNOWN_AFTER_SECONDS = 30 * 86400

# How well a contact is known, as a sort key:
# 2: first heard long ago and heard again lately,
# 1: known for more than a day, or long known but silent since, or read from
#    the radio's own list and not heard by the app yet (no ``first_seen``),
# 0: first heard in the last day.
# Parameters: long cutoff, heard-lately cutoff, day cutoff.
_KNOWN_RANK = (
    "CASE WHEN {c}first_seen IS NULL THEN 1 "
    "WHEN {c}first_seen <= ? AND COALESCE({c}last_seen, {c}last_advert, 0) >= ? THEN 2 "
    "WHEN {c}first_seen <= ? THEN 1 ELSE 0 END"
)


def _known_cutoffs(now: int | None) -> tuple[int, int, int]:
    """Parameters of ``_KNOWN_RANK``: long known before, heard since, known before."""
    at = now if now is not None else int(time.time())
    long_cut = at - LONG_KNOWN_AFTER_SECONDS
    return long_cut, long_cut, at - KNOWN_AFTER_SECONDS


class AmbiguousPublicKeyPrefixError(ValueError):
    """Raised when a public key prefix matches multiple contacts."""

    def __init__(self, prefix: str, matches: list[str]):
        self.prefix = prefix.lower()
        self.matches = matches
        super().__init__(f"Ambiguous public key prefix '{self.prefix}'")


# (table, column) pairs holding observed per-node data, cleared by
# ContactRepository.purge. Rows where the node is either side of a link go.
_NODE_HISTORY_COLUMNS: tuple[tuple[str, str], ...] = (
    ("contact_name_history", "public_key"),
    ("contact_advert_paths", "public_key"),
    ("advert_events", "public_key"),
    ("contact_location_history", "public_key"),
    ("contact_telemetry_history", "public_key"),
    ("repeater_telemetry_history", "public_key"),
    ("device_config_history", "public_key"),
    ("contact_path_outcomes", "public_key"),
    ("analyzer_resolved_names", "pubkey"),
    ("partial_node_resolutions", "resolved_pubkey"),
    ("snmp_history", "public_key"),
    ("link_signal", "observer_pubkey"),
    ("link_signal", "subject_pubkey"),
    ("link_edge_events", "a_pubkey"),
    ("link_edge_events", "b_pubkey"),
    ("contact_radio_sightings", "public_key"),
    ("contact_radio_profiles", "public_key"),
)


# Most contacts tried for one direct message or PATH packet. They are tried in
# the order of ``_CANDIDATE_ORDER_SQL``: favourites, then contacts a direct
# message was exchanged with, then the most recently heard.
DM_CANDIDATE_LIMIT = 64
# Most same-name contacts whose key a signed channel message is checked against.
SIGNATURE_CANDIDATE_LIMIT = 8
# Most rows ``get_by_name`` returns; its callers only ask whether a name is unique.
NAME_LOOKUP_LIMIT = 16

# Indexed by migration _198 (idx_contacts_first_byte_rank and
# idx_contacts_trimmed_name_rank): keep these three spelled as they are there,
# or the lookups below read every matching row again.
FIRST_BYTE_SQL = "substr(public_key, 1, 2)"
TRIMMED_NAME_SQL = "TRIM(name, ' ' || char(9, 10, 13))"
_CANDIDATE_ORDER_SQL = "favorite DESC, (last_contacted IS NOT NULL) DESC, last_seen DESC"

# A contact not heard for this long can be removed by the optional cleanup.
CLEANUP_UNHEARD_DAYS = 30

# What the cleanup never touches, part 1: a contact row with any of these set.
_CLEANUP_UNUSED_ROW_SQL = """
    length(public_key) = 64
    AND COALESCE(favorite, 0) = 0
    AND COALESCE(on_radio, 0) = 0
    AND COALESCE(radio_policy, 'auto') = 'auto'
    AND last_contacted IS NULL
    AND COALESCE(flags, 0) = 0
    AND COALESCE(telemetry_perms, 0) = 0
    AND COALESCE(remote_cli, 0) = 0
    AND COALESCE(route_keep, 0) = 0
    AND route_override_len IS NULL
    AND flood_scope_override IS NULL
    AND COALESCE(nickname, '') = ''
    AND COALESCE(notes, '') = ''
    AND COALESCE(owner_info, '') = ''
    AND COALESCE(owner_key, '') = ''
    AND manual_lat IS NULL
    AND manual_lon IS NULL
    AND battery_chemistry IS NULL
    AND power_source IS NULL
    AND vessel_type IS NULL
"""

# Part 2: a contact that any of these rows names. Messages in either direction,
# lists and settings the user made for it, and data that was fetched from it on
# request (telemetry, device settings, SNMP, delivery results).
_CLEANUP_REFERENCE_COLUMNS: tuple[tuple[str, str], ...] = (
    ("messages", "conversation_key"),
    ("messages", "sender_key"),
    ("bot_list_entries", "public_key"),
    ("contact_radio_profiles", "public_key"),
    ("contact_snmp", "public_key"),
    ("dm_outbox", "contact_key"),
    ("fleet_assets", "public_key"),
    ("node_watches", "public_key"),
    ("sensor_push_subscriptions", "public_key"),
    ("wardrive_radios", "public_key"),
    ("contact_telemetry_history", "public_key"),
    ("repeater_telemetry_history", "public_key"),
    ("device_config_history", "public_key"),
    ("snmp_history", "public_key"),
    ("contact_path_outcomes", "public_key"),
    ("repeater_declared_regions", "public_key"),
    ("distress_events", "sender_key"),
)

# Part 3: a contact whose key (or its first 12 characters) is written anywhere
# in these settings documents: tracked repeaters, blocked keys, dashboards,
# watched routes, integration scopes, filter rules.
_CLEANUP_DOCUMENT_COLUMNS: tuple[tuple[str, str], ...] = (
    ("app_settings", "*"),
    ("dashboards", "doc"),
    ("route_watches", "nodes"),
    ("fanout_configs", "config"),
    ("fanout_configs", "scope"),
    ("host_repeater_config", "settings"),
    ("spam_guard_config", "settings"),
    ("filter_profiles", "payload"),
)


class ContactRepository:
    @staticmethod
    def _coerce_contact_upsert(
        contact: ContactUpsert | Contact | Mapping[str, Any],
    ) -> ContactUpsert:
        if isinstance(contact, ContactUpsert):
            return contact
        if isinstance(contact, Contact):
            return contact.to_upsert()
        return ContactUpsert.model_validate(contact)

    @staticmethod
    async def add_if_new(public_key: str, name: str | None, contact_type: int) -> bool:
        """Add a contact, or change nothing when there is one with this key already.

        A contact with only the start of this key, and of no other, is about to become this
        one (``promote_prefix_placeholders``): a name it has is kept.
        """
        key = public_key.lower()
        async with db.tx() as conn:
            async with conn.execute(
                "INSERT INTO contacts (public_key, name, type) VALUES (?, COALESCE(("
                "SELECT p.name FROM contacts p WHERE length(p.public_key) < 64 "
                "AND ? LIKE p.public_key || '%' AND p.name <> '' AND NOT EXISTS ("
                "SELECT 1 FROM contacts f WHERE length(f.public_key) = 64 "
                "AND f.public_key LIKE p.public_key || '%') "
                "ORDER BY length(p.public_key) DESC LIMIT 1), ?), ?) "
                "ON CONFLICT(public_key) DO NOTHING",
                (key, key, name, contact_type),
            ) as cursor:
                return cursor.rowcount == 1

    @staticmethod
    async def upsert(contact: ContactUpsert | Contact | Mapping[str, Any]) -> None:
        contact_row = ContactRepository._coerce_contact_upsert(contact)
        if (
            contact_row.direct_path is None
            and contact_row.direct_path_len is None
            and contact_row.direct_path_hash_mode is None
        ):
            direct_path = None
            direct_path_len = None
            direct_path_hash_mode = None
        else:
            direct_path, direct_path_len, direct_path_hash_mode = normalize_contact_route(
                contact_row.direct_path,
                contact_row.direct_path_len,
                contact_row.direct_path_hash_mode,
            )
        route_override_path, route_override_len, route_override_hash_mode = (
            normalize_route_override(
                contact_row.route_override_path,
                contact_row.route_override_len,
                contact_row.route_override_hash_mode,
            )
        )

        async with db.tx() as conn:
            async with conn.execute(
                """
                INSERT INTO contacts (public_key, name, type, flags, direct_path, direct_path_len,
                                      direct_path_hash_mode, direct_path_updated_at,
                                      route_override_path, route_override_len,
                                      route_override_hash_mode,
                                      last_advert, lat, lon, last_seen,
                                      on_radio, last_contacted, first_seen,
                                      notes, owner_info, owner_key, manual_lat, manual_lon)
                VALUES (?, ?, ?, COALESCE(?, 0), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(public_key) DO UPDATE SET
                    name = COALESCE(excluded.name, contacts.name),
                    type = CASE WHEN excluded.type = 0 THEN contacts.type ELSE excluded.type END,
                    -- flags carry per-contact telemetry permission bits. Writers that do
                    -- not supply flags (adverts, DM placeholders) keep the stored value.
                    flags = CASE WHEN ? IS NULL THEN contacts.flags ELSE excluded.flags END,
                    direct_path = COALESCE(excluded.direct_path, contacts.direct_path),
                    direct_path_len = COALESCE(excluded.direct_path_len, contacts.direct_path_len),
                    direct_path_hash_mode = COALESCE(
                        excluded.direct_path_hash_mode, contacts.direct_path_hash_mode
                    ),
                    -- A learned route that changes here has no known origin.
                    direct_path_source = CASE
                        WHEN excluded.direct_path_len IS NULL
                          OR (excluded.direct_path_len IS contacts.direct_path_len
                              AND COALESCE(excluded.direct_path, '')
                                  = COALESCE(contacts.direct_path, ''))
                        THEN contacts.direct_path_source
                        ELSE NULL
                    END,
                    direct_path_updated_at = COALESCE(
                        excluded.direct_path_updated_at, contacts.direct_path_updated_at
                    ),
                    route_override_path = COALESCE(
                        excluded.route_override_path, contacts.route_override_path
                    ),
                    route_override_len = COALESCE(
                        excluded.route_override_len, contacts.route_override_len
                    ),
                    route_override_hash_mode = COALESCE(
                        excluded.route_override_hash_mode, contacts.route_override_hash_mode
                    ),
                    last_advert = COALESCE(excluded.last_advert, contacts.last_advert),
                    lat = COALESCE(excluded.lat, contacts.lat),
                    lon = COALESCE(excluded.lon, contacts.lon),
                    last_seen = CASE
                        WHEN excluded.last_seen IS NULL THEN contacts.last_seen
                        WHEN contacts.last_seen IS NULL THEN excluded.last_seen
                        WHEN excluded.last_seen > contacts.last_seen THEN excluded.last_seen
                        ELSE contacts.last_seen
                    END,
                    on_radio = COALESCE(excluded.on_radio, contacts.on_radio),
                    last_contacted = COALESCE(excluded.last_contacted, contacts.last_contacted),
                    first_seen = COALESCE(contacts.first_seen, excluded.first_seen),
                    notes = COALESCE(excluded.notes, contacts.notes),
                    owner_info = COALESCE(excluded.owner_info, contacts.owner_info),
                    owner_key = COALESCE(excluded.owner_key, contacts.owner_key),
                    manual_lat = COALESCE(excluded.manual_lat, contacts.manual_lat),
                    manual_lon = COALESCE(excluded.manual_lon, contacts.manual_lon)
                """,
                (
                    contact_row.public_key.lower(),
                    contact_row.name,
                    contact_row.type,
                    contact_row.flags,
                    direct_path,
                    direct_path_len,
                    direct_path_hash_mode,
                    contact_row.direct_path_updated_at,
                    route_override_path,
                    route_override_len,
                    route_override_hash_mode,
                    contact_row.last_advert,
                    contact_row.lat,
                    contact_row.lon,
                    contact_row.last_seen,
                    contact_row.on_radio,
                    contact_row.last_contacted,
                    contact_row.first_seen,
                    contact_row.notes,
                    contact_row.owner_info,
                    contact_row.owner_key,
                    contact_row.manual_lat,
                    contact_row.manual_lon,
                    contact_row.flags,
                ),
            ):
                pass

    @staticmethod
    def _row_to_contact(row) -> Contact:
        """Convert a database row to a Contact model."""
        available_columns = set(row.keys())
        direct_path, direct_path_len, direct_path_hash_mode = normalize_contact_route(
            row["direct_path"] if "direct_path" in available_columns else None,
            row["direct_path_len"] if "direct_path_len" in available_columns else None,
            row["direct_path_hash_mode"] if "direct_path_hash_mode" in available_columns else None,
        )
        route_override_path = (
            row["route_override_path"] if "route_override_path" in available_columns else None
        )
        route_override_len = (
            row["route_override_len"] if "route_override_len" in available_columns else None
        )
        route_override_hash_mode = (
            row["route_override_hash_mode"]
            if "route_override_hash_mode" in available_columns
            else None
        )
        route_override_path, route_override_len, route_override_hash_mode = (
            normalize_route_override(
                route_override_path,
                route_override_len,
                route_override_hash_mode,
            )
        )
        return Contact(
            public_key=row["public_key"],
            name=row["name"],
            type=row["type"],
            flags=row["flags"],
            direct_path=direct_path,
            direct_path_len=direct_path_len,
            direct_path_hash_mode=direct_path_hash_mode,
            direct_path_updated_at=(
                row["direct_path_updated_at"]
                if "direct_path_updated_at" in available_columns
                else None
            ),
            route_override_path=route_override_path,
            route_override_len=route_override_len,
            route_override_hash_mode=route_override_hash_mode,
            route_keep=bool(row["route_keep"]) if "route_keep" in available_columns else False,
            route_override_set_at=(
                row["route_override_set_at"]
                if "route_override_set_at" in available_columns
                else None
            ),
            route_replaced_at=(
                row["route_replaced_at"] if "route_replaced_at" in available_columns else None
            ),
            route_written_back_at=(
                row["route_written_back_at"]
                if "route_written_back_at" in available_columns
                else None
            ),
            direct_path_source=(
                row["direct_path_source"] if "direct_path_source" in available_columns else None
            ),
            last_advert=row["last_advert"],
            lat=row["lat"],
            lon=row["lon"],
            last_seen=row["last_seen"],
            on_radio=bool(row["on_radio"]),
            favorite=bool(row["favorite"]) if "favorite" in available_columns else False,
            radio_policy=(
                row["radio_policy"]
                if "radio_policy" in available_columns and row["radio_policy"]
                else "auto"
            ),
            telemetry_perms=(
                row["telemetry_perms"] if "telemetry_perms" in available_columns else None
            ),
            remote_cli=(
                bool(row["remote_cli"])
                if "remote_cli" in available_columns and row["remote_cli"] is not None
                else None
            ),
            last_contacted=row["last_contacted"],
            last_read_at=row["last_read_at"],
            first_seen=row["first_seen"],
            advert_timestamp=(
                row["advert_timestamp"] if "advert_timestamp" in available_columns else None
            ),
            advert_stale_at=(
                row["advert_stale_at"] if "advert_stale_at" in available_columns else None
            ),
            advert_stale_timestamp=(
                row["advert_stale_timestamp"]
                if "advert_stale_timestamp" in available_columns
                else None
            ),
            advert_stale_count=(
                (row["advert_stale_count"] or 0) if "advert_stale_count" in available_columns else 0
            ),
            flood_scope_override=(
                row["flood_scope_override"] if "flood_scope_override" in available_columns else None
            ),
            nickname=row["nickname"] if "nickname" in available_columns else None,
            notes=row["notes"] if "notes" in available_columns else None,
            owner_info=row["owner_info"] if "owner_info" in available_columns else None,
            owner_key=row["owner_key"] if "owner_key" in available_columns else None,
            manual_lat=row["manual_lat"] if "manual_lat" in available_columns else None,
            manual_lon=row["manual_lon"] if "manual_lon" in available_columns else None,
            battery_chemistry=(
                row["battery_chemistry"] if "battery_chemistry" in available_columns else None
            ),
            power_source=row["power_source"] if "power_source" in available_columns else None,
            vessel_type=row["vessel_type"] if "vessel_type" in available_columns else None,
        )

    @staticmethod
    async def get_first_heard(
        since: int | None, until: int, node_type: int | None = None
    ) -> list[dict[str, Any]]:
        """Full-key contacts first heard in [since, until], oldest first."""
        clauses = ["length(public_key) = 64", "first_seen > 0", "first_seen <= ?"]
        params: list[int] = [until]
        if since is not None:
            clauses.append("first_seen >= ?")
            params.append(since)
        if node_type is not None:
            clauses.append("type = ?")
            params.append(node_type)
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT public_key, name, type, first_seen FROM contacts "
                f"WHERE {' AND '.join(clauses)} ORDER BY first_seen, public_key",
                params,
            ) as cursor:
                rows = await cursor.fetchall()
        return [dict(row) for row in rows]

    @staticmethod
    async def get_by_key(public_key: str) -> Contact | None:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM contacts WHERE public_key = ?", (public_key.lower(),)
            ) as cursor:
                row = await cursor.fetchone()
        return ContactRepository._row_to_contact(row) if row else None

    @staticmethod
    async def get_names_and_types(public_keys: list[str]) -> dict[str, tuple[str | None, int]]:
        """``public_key -> (name, type)`` for the keys that have a contact row."""
        found: dict[str, tuple[str | None, int]] = {}
        # Chunked: SQLite caps the number of bound parameters.
        for start in range(0, len(public_keys), 500):
            chunk = public_keys[start : start + 500]
            placeholders = ",".join("?" * len(chunk))
            async with db.readonly() as conn:
                async with conn.execute(
                    f"SELECT public_key, name, type FROM contacts WHERE public_key IN ({placeholders})",
                    chunk,
                ) as cursor:
                    for row in await cursor.fetchall():
                        found[row["public_key"]] = (row["name"], row["type"])
        return found

    @staticmethod
    async def get_by_key_prefix(prefix: str) -> Contact | None:
        """Get a contact by key prefix only if it resolves uniquely.

        Returns None when no contacts match OR when multiple contacts match
        the prefix (to avoid silently selecting the wrong contact).
        """
        normalized_prefix = prefix.lower()
        exact = await ContactRepository.get_by_key(normalized_prefix)
        if exact:
            return exact
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM contacts WHERE public_key LIKE ? ORDER BY public_key LIMIT 2",
                (f"{normalized_prefix}%",),
            ) as cursor:
                rows = list(await cursor.fetchall())
        if len(rows) != 1:
            return None
        return ContactRepository._row_to_contact(rows[0])

    @staticmethod
    async def _get_prefix_matches(prefix: str, limit: int = 2) -> list[Contact]:
        """Get contacts matching a key prefix, up to limit."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM contacts WHERE public_key LIKE ? ORDER BY public_key LIMIT ?",
                (f"{prefix.lower()}%", limit),
            ) as cursor:
                rows = list(await cursor.fetchall())
        return [ContactRepository._row_to_contact(row) for row in rows]

    @staticmethod
    async def get_by_key_or_prefix(key_or_prefix: str) -> Contact | None:
        """Get a contact by exact key match, falling back to prefix match.

        Useful when the input might be a full 64-char public key or a shorter prefix.
        """
        contact = await ContactRepository.get_by_key(key_or_prefix)
        if contact:
            return contact

        matches = await ContactRepository._get_prefix_matches(key_or_prefix, limit=2)
        if len(matches) == 1:
            return matches[0]
        if len(matches) > 1:
            raise AmbiguousPublicKeyPrefixError(
                key_or_prefix,
                [m.public_key for m in matches],
            )
        return None

    @staticmethod
    async def get_by_name(name: str, limit: int = NAME_LOOKUP_LIMIT) -> list[Contact]:
        """Contacts with the given exact name, at most ``limit`` of them.

        Enough to tell whether a name is unique; never the full list of a name
        that many contacts share.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM contacts WHERE name = ? LIMIT ?", (name, limit)
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactRepository._row_to_contact(row) for row in rows]

    @staticmethod
    async def get_by_trimmed_name(
        name: str, limit: int = SIGNATURE_CANDIDATE_LIMIT
    ) -> list[Contact]:
        """Contacts whose name, trimmed, equals ``name`` trimmed (case-sensitive).

        At most ``limit``: favourites first, then contacts a direct message was
        exchanged with, then the most recently heard.
        """
        target = name.strip()
        if not target:
            return []
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT * FROM contacts WHERE {TRIMMED_NAME_SQL} = ? "
                f"ORDER BY {_CANDIDATE_ORDER_SQL} LIMIT ?",
                (target, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [
            contact
            for contact in (ContactRepository._row_to_contact(row) for row in rows)
            if (contact.name or "").strip() == target
        ]

    @staticmethod
    async def resolve_prefixes(prefixes: list[str]) -> dict[str, Contact]:
        """Resolve multiple key prefixes to contacts in a single query.

        Returns a dict mapping each prefix to its Contact, only for prefixes
        that resolve uniquely (exactly one match). Ambiguous or unmatched
        prefixes are omitted.
        """
        if not prefixes:
            return {}
        normalized = [p.lower() for p in prefixes]
        conditions = " OR ".join(["public_key LIKE ?"] * len(normalized))
        params = [f"{p}%" for p in normalized]
        async with db.readonly() as conn:
            async with conn.execute(f"SELECT * FROM contacts WHERE {conditions}", params) as cursor:
                rows = await cursor.fetchall()
        # Group by which prefix each row matches
        prefix_to_rows: dict[str, list] = {p: [] for p in normalized}
        for row in rows:
            pk = row["public_key"]
            for p in normalized:
                if pk.startswith(p):
                    prefix_to_rows[p].append(row)
        # Only include uniquely-resolved prefixes
        result: dict[str, Contact] = {}
        for p in normalized:
            if len(prefix_to_rows[p]) == 1:
                result[p] = ContactRepository._row_to_contact(prefix_to_rows[p][0])
        return result

    @staticmethod
    async def get_all(limit: int = 100, offset: int = 0) -> list[Contact]:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM contacts ORDER BY COALESCE(name, public_key) LIMIT ? OFFSET ?",
                (limit, offset),
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactRepository._row_to_contact(row) for row in rows]

    @staticmethod
    async def get_positioned(since: int) -> list[Contact]:
        """Contacts heard since ``since`` with an advertised or manual location (not 0,0)."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM contacts WHERE last_seen >= ? AND ("
                "(lat IS NOT NULL AND lon IS NOT NULL AND NOT (lat = 0 AND lon = 0)) OR "
                "(manual_lat IS NOT NULL AND manual_lon IS NOT NULL "
                "AND NOT (manual_lat = 0 AND manual_lon = 0)))",
                (since,),
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactRepository._row_to_contact(row) for row in rows]

    @staticmethod
    async def full_key_identities() -> list[tuple[str, str | None, float | None, float | None]]:
        """(public_key, name, lat, lon) for every contact with a full 64-hex key.

        Coordinates are the effective location (a manual override wins over the
        advertised lat/lon). Prefix-only placeholder contacts (shorter keys) are
        excluded so they do not create phantom prefix collisions in the Mesh
        Health prefix-collision view.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT public_key, name, "
                "COALESCE(manual_lat, lat) AS eff_lat, "
                "COALESCE(manual_lon, lon) AS eff_lon "
                "FROM contacts WHERE LENGTH(public_key) = 64"
            ) as cursor:
                rows = await cursor.fetchall()
        return [(row["public_key"], row["name"], row["eff_lat"], row["eff_lon"]) for row in rows]

    @staticmethod
    async def prefix_only_keys() -> list[str]:
        """Public keys of prefix-only placeholder contacts (shorter than 64 hex).

        These are partial identities we hold but have never heard a full advert
        for, so they are candidates for soft resolution against the external map.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT public_key FROM contacts WHERE LENGTH(public_key) < 64"
            ) as cursor:
                rows = await cursor.fetchall()
        return [row["public_key"] for row in rows]

    @staticmethod
    async def get_repeaters_by_recent(limit: int = 8) -> list[Contact]:
        """Get repeater contacts ordered by most recently seen.

        Used by the region discovery sweep, which prefers recently-heard
        repeaters since the anon regions request is direct-routed and only
        in-range repeaters will answer.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT * FROM contacts
                WHERE type = 2 AND length(public_key) = 64
                ORDER BY COALESCE(last_seen, 0) DESC
                LIMIT ?
                """,
                (limit,),
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactRepository._row_to_contact(row) for row in rows]

    @staticmethod
    async def get_recently_contacted_non_repeaters(limit: int = 200) -> list[Contact]:
        """Get recently interacted-with non-repeater contacts."""
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT * FROM contacts
                WHERE type != 2 AND last_contacted IS NOT NULL AND length(public_key) = 64
                ORDER BY last_contacted DESC
                LIMIT ?
                """,
                (limit,),
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactRepository._row_to_contact(row) for row in rows]

    @staticmethod
    async def get_recently_dm_active_non_repeaters(
        limit: int = 200, *, we_wrote: bool | None = None, now: int | None = None
    ) -> list[Contact]:
        """Non-repeater contacts with direct messages.

        ``we_wrote`` True: only contacts this app sent a message to
        (``messages.sent_here``, set only by the app's own send path), the
        most recent conversation first. False: only contacts that wrote to us
        and never got an answer, the best known first (``_KNOWN_RANK``), each
        by the most recent message. None: both, the first group before the
        second.
        """
        cutoffs = _known_cutoffs(now)
        rank = _KNOWN_RANK.format(c="c.")
        wrote = "" if we_wrote is None else f"AND m.we_wrote = {1 if we_wrote else 0}"
        async with db.readonly() as conn:
            async with conn.execute(
                f"""
                SELECT c.*
                FROM contacts c
                INNER JOIN (
                    SELECT conversation_key, MAX(received_at) AS last_dm,
                           MAX(sent_here) AS we_wrote
                    FROM messages
                    WHERE type = 'PRIV'
                    GROUP BY conversation_key
                ) m ON c.public_key = m.conversation_key
                WHERE c.type != 2 AND length(c.public_key) = 64 {wrote}
                ORDER BY m.we_wrote DESC,
                         CASE WHEN m.we_wrote = 1 THEN 2 ELSE {rank} END DESC,
                         m.last_dm DESC
                LIMIT ?
                """,
                (*cutoffs, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactRepository._row_to_contact(row) for row in rows]

    @staticmethod
    async def get_dm_active_non_repeater_groups(
        wrote_limit: int, incoming_limit: int, *, now: int | None = None
    ) -> tuple[list[Contact], list[Contact]]:
        """Both groups of ``get_recently_dm_active_non_repeaters`` from one read.

        ``(contacts this app wrote to, contacts that only wrote to us)``, each
        in that method's order. The pass over the direct messages is the
        costly part, and the radio fill needs both groups.
        """
        cutoffs = _known_cutoffs(now)
        rank = _KNOWN_RANK.format(c="c.")
        async with db.readonly() as conn:
            async with conn.execute(
                f"""
                SELECT c.*, m.we_wrote AS _we_wrote
                FROM contacts c
                INNER JOIN (
                    SELECT conversation_key, MAX(received_at) AS last_dm,
                           MAX(sent_here) AS we_wrote
                    FROM messages
                    WHERE type = 'PRIV'
                    GROUP BY conversation_key
                ) m ON c.public_key = m.conversation_key
                WHERE c.type != 2 AND length(c.public_key) = 64
                ORDER BY m.we_wrote DESC,
                         CASE WHEN m.we_wrote = 1 THEN 2 ELSE {rank} END DESC,
                         m.last_dm DESC
                """,
                cutoffs,
            ) as cursor:
                rows = await cursor.fetchall()
        wrote = [ContactRepository._row_to_contact(r) for r in rows if r["_we_wrote"]]
        incoming = [ContactRepository._row_to_contact(r) for r in rows if not r["_we_wrote"]]
        return wrote[:wrote_limit], incoming[:incoming_limit]

    @staticmethod
    async def get_recently_advertised_non_repeaters(
        limit: int = 200, *, now: int | None = None
    ) -> list[Contact]:
        """Advert-heard non-repeater contacts, the best known first.

        Order: ``_KNOWN_RANK``, within each group the most recent advert first.
        """
        cutoffs = _known_cutoffs(now)
        rank = _KNOWN_RANK.format(c="")
        async with db.readonly() as conn:
            async with conn.execute(
                f"""
                SELECT * FROM contacts
                WHERE type != 2 AND last_advert IS NOT NULL AND length(public_key) = 64
                ORDER BY {rank} DESC, last_advert DESC
                LIMIT ?
                """,
                (*cutoffs, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactRepository._row_to_contact(row) for row in rows]

    # ── Spam Guard: contacts the user has a relationship with ────────────

    @staticmethod
    async def related_client_names(limit: int = 2000) -> list[tuple[str, str]]:
        """``(name, public key)`` of the people the user has a relationship with:
        favourites, contacts pinned on the radio, and contacts with whom direct
        messages went both ways: one this app sent (``messages.sent_here``) and
        one received. Spam Guard counts these names as trusted.

        Having heard an advert is not a relationship, and neither is a direct
        message that was never answered. Favourites and pinned contacts come
        first, then whoever the user wrote to last, so what is heard on the mesh
        does not decide who is on the list. Type 0 is a contact added by hand
        whose own advert has not been heard yet.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                """
                WITH dm AS (
                    SELECT conversation_key,
                           MAX(CASE WHEN sent_here = 1 THEN received_at END) AS sent,
                           MAX(CASE WHEN outgoing = 0 THEN received_at END) AS heard
                    FROM messages
                    WHERE type = 'PRIV'
                    GROUP BY conversation_key
                )
                SELECT c.name, c.public_key,
                       (COALESCE(c.favorite, 0) = 1 OR c.radio_policy = 'pinned') AS marked
                FROM contacts c
                LEFT JOIN dm ON dm.conversation_key = c.public_key
                WHERE c.type IN (0, ?) AND length(c.public_key) = 64
                      AND c.name IS NOT NULL AND TRIM(c.name) != ''
                      AND (marked OR (dm.sent IS NOT NULL AND dm.heard IS NOT NULL))
                ORDER BY marked DESC, dm.sent DESC, c.public_key
                LIMIT ?
                """,
                (CONTACT_TYPE_CLIENT, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [(row["name"], row["public_key"]) for row in rows]

    @staticmethod
    async def advertised_client_names(limit: int = 2000) -> list[str]:
        """Names of the stored client contacts heard by advert, most recently
        heard first. Spam Guard counts these names as trusted."""
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT name, MAX(last_advert) AS heard FROM contacts
                WHERE type = ? AND last_advert IS NOT NULL AND length(public_key) = 64
                      AND name IS NOT NULL AND TRIM(name) != ''
                GROUP BY name
                ORDER BY heard DESC
                LIMIT ?
                """,
                (CONTACT_TYPE_CLIENT, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [row["name"] for row in rows]

    @staticmethod
    async def update_direct_path(
        public_key: str,
        path: str,
        path_len: int,
        path_hash_mode: int | None = None,
        updated_at: int | None = None,
        source: Literal["reply", "discovery"] = "reply",
    ) -> None:
        """Persist a learned direct route for a contact.

        ``source`` is kept with the route: a path the contact returned, or a
        path discovery the user ran.

        All callers (the RF PATH packet processor, the firmware PATH_UPDATE
        event handler and path discovery) are RF-backed: firmware ``onContactPathUpdated`` only
        fires from ``onContactPathRecv`` during RF PATH packet reception. So
        this method also advances ``last_seen`` monotonically. Never moves
        ``last_seen`` backwards if an out-of-order arrival lands with an older
        timestamp.
        """
        normalized_path, normalized_path_len, normalized_hash_mode = normalize_contact_route(
            path,
            path_len,
            path_hash_mode,
        )
        ts = updated_at if updated_at is not None else int(time.time())
        async with db.tx() as conn:
            async with conn.execute(
                """UPDATE contacts SET direct_path = ?, direct_path_len = ?,
                   direct_path_hash_mode = COALESCE(?, direct_path_hash_mode),
                   direct_path_updated_at = ?,
                   direct_path_source = ?,
                   last_seen = CASE
                       WHEN last_seen IS NULL THEN ?
                       WHEN ? > last_seen THEN ?
                       ELSE last_seen
                   END
                   WHERE public_key = ?""",
                (
                    normalized_path,
                    normalized_path_len,
                    normalized_hash_mode,
                    ts,
                    source,
                    ts,
                    ts,
                    ts,
                    public_key.lower(),
                ),
            ):
                pass

    _ANNOTATION_COLUMNS = (
        "nickname",
        "notes",
        "owner_info",
        "owner_key",
        "manual_lat",
        "manual_lon",
        "battery_chemistry",
        "power_source",
        "vessel_type",
    )

    @staticmethod
    async def set_annotations(public_key: str, changes: dict) -> None:
        """Update only the annotation columns present in ``changes``.

        A key mapped to ``None`` clears that column. Keys absent from ``changes``
        are left untouched. Unknown keys are ignored.
        """
        cols = [c for c in ContactRepository._ANNOTATION_COLUMNS if c in changes]
        if not cols:
            return
        assignments = ", ".join(f"{c} = ?" for c in cols)
        params = [changes[c] for c in cols]
        params.append(public_key.lower())
        async with db.tx() as conn:
            async with conn.execute(
                f"UPDATE contacts SET {assignments} WHERE public_key = ?",
                params,
            ):
                pass

    @staticmethod
    async def set_name_if_empty(public_key: str, name: str) -> bool:
        """Set ``name`` only when the contact currently has none.

        Used by analyzer name resolution (plan 16 case (a)): a name a real
        advert delivered is never overwritten. Returns True if a row changed.
        """
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET name = ?
                WHERE public_key = ?
                  AND (name IS NULL OR name = '')
                """,
                (name, public_key.lower()),
            ) as cursor:
                rowcount = cursor.rowcount
        return rowcount > 0

    @staticmethod
    async def unnamed_full_keys(limit: int = 100) -> list[str]:
        """Full (64-hex) public keys of contacts with no name, most recently seen first."""
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT public_key FROM contacts
                WHERE length(public_key) = 64 AND (name IS NULL OR name = '')
                ORDER BY COALESCE(last_seen, 0) DESC, public_key
                LIMIT ?
                """,
                (limit,),
            ) as cursor:
                rows = await cursor.fetchall()
        return [row["public_key"] for row in rows]

    @staticmethod
    async def set_owner_info_if_empty(public_key: str, owner_info: str) -> bool:
        """Set ``owner_info`` only when it is currently NULL or empty.

        Returns True if a row was actually updated (auto-filled), False otherwise
        (already had a value, or contact not found).
        """
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET owner_info = ?
                WHERE public_key = ?
                  AND (owner_info IS NULL OR owner_info = '')
                """,
                (owner_info, public_key.lower()),
            ) as cursor:
                rowcount = cursor.rowcount
        return rowcount > 0

    @staticmethod
    async def set_routing_override(
        public_key: str,
        path: str | None,
        path_len: int | None,
        path_hash_mode: int | None = None,
    ) -> None:
        normalized_path, normalized_len, normalized_hash_mode = normalize_route_override(
            path,
            path_len,
            path_hash_mode,
        )
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET route_override_path = ?, route_override_len = ?, route_override_hash_mode = ?,
                    route_override_set_at = ?, route_replaced_at = NULL,
                    route_written_back_at = NULL
                WHERE public_key = ?
                """,
                (
                    normalized_path,
                    normalized_len,
                    normalized_hash_mode,
                    int(time.time()),
                    public_key.lower(),
                ),
            ):
                pass

    @staticmethod
    async def clear_routing_override(public_key: str) -> None:
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET route_override_path = NULL,
                    route_override_len = NULL,
                    route_override_hash_mode = NULL,
                    route_keep = 0,
                    route_override_set_at = NULL,
                    route_replaced_at = NULL,
                    route_written_back_at = NULL
                WHERE public_key = ?
                """,
                (public_key.lower(),),
            ):
                pass

    @staticmethod
    async def forget_route(public_key: str) -> None:
        """Clear the routing override and the learned route, so the next send floods."""
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET route_override_path = NULL,
                    route_override_len = NULL,
                    route_override_hash_mode = NULL,
                    route_keep = 0,
                    route_override_set_at = NULL,
                    route_replaced_at = NULL,
                    route_written_back_at = NULL,
                    direct_path = '',
                    direct_path_len = -1,
                    direct_path_hash_mode = -1,
                    direct_path_updated_at = NULL,
                    direct_path_source = NULL
                WHERE public_key = ?
                """,
                (public_key.lower(),),
            ):
                pass

    @staticmethod
    async def set_route_keep(public_key: str, keep: bool) -> None:
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE contacts SET route_keep = ? WHERE public_key = ?",
                (int(keep), public_key.lower()),
            ):
                pass

    @staticmethod
    async def record_route_check(
        public_key: str, *, replaced_at: int | None, written_back_at: int | None
    ) -> None:
        """Note when the radio replaced the override and when it was written back."""
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET route_replaced_at = COALESCE(?, route_replaced_at),
                    route_written_back_at = COALESCE(?, route_written_back_at)
                WHERE public_key = ?
                """,
                (replaced_at, written_back_at, public_key.lower()),
            ):
                pass

    @staticmethod
    async def clear_on_radio_except(keep_keys: list[str]) -> None:
        """Set on_radio=False for all contacts NOT in keep_keys."""
        async with db.tx() as conn:
            if not keep_keys:
                async with conn.execute("UPDATE contacts SET on_radio = 0 WHERE on_radio = 1"):
                    pass
            else:
                placeholders = ",".join("?" * len(keep_keys))
                async with conn.execute(
                    f"UPDATE contacts SET on_radio = 0 WHERE on_radio = 1 AND public_key NOT IN ({placeholders})",
                    keep_keys,
                ):
                    pass

    @staticmethod
    async def get_favorites() -> list[Contact]:
        """Return all contacts marked as favorite."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM contacts WHERE favorite = 1 AND LENGTH(public_key) = 64"
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactRepository._row_to_contact(row) for row in rows]

    @staticmethod
    async def set_favorite(public_key: str, value: bool) -> None:
        """Set or clear the favorite flag for a contact."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE contacts SET favorite = ? WHERE public_key = ?",
                (1 if value else 0, public_key.lower()),
            ):
                pass

    @staticmethod
    async def set_telemetry_perms(public_key: str, perms: int) -> None:
        """Store app-set telemetry permissions and mirror them into the flag bits."""
        perms &= TELEMETRY_PERM_MASK
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET telemetry_perms = ?,
                    flags = (COALESCE(flags, 0) & ?) | (? << 1)
                WHERE public_key = ?
                """,
                (perms, ~(TELEMETRY_PERM_MASK << 1), perms, public_key.lower()),
            ):
                pass

    @staticmethod
    async def set_flags(public_key: str, flags: int) -> None:
        """Record the flags now held by the radio for a contact."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE contacts SET flags = ? WHERE public_key = ?",
                (flags, public_key.lower()),
            ):
                pass

    @staticmethod
    async def set_remote_cli(public_key: str, enabled: bool) -> None:
        """Store the app-set Remote CLI permission and mirror it into flags bit 0x10."""
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET remote_cli = ?,
                    flags = CASE WHEN ? THEN COALESCE(flags, 0) | ?
                                 ELSE COALESCE(flags, 0) & ? END
                WHERE public_key = ?
                """,
                (
                    1 if enabled else 0,
                    1 if enabled else 0,
                    REMOTE_CLI_FLAG,
                    ~REMOTE_CLI_FLAG,
                    public_key.lower(),
                ),
            ):
                pass

    @staticmethod
    async def get_with_app_permissions() -> list[Contact]:
        """Contacts with an app-set telemetry or Remote CLI permission."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM contacts WHERE telemetry_perms IS NOT NULL OR remote_cli IS NOT NULL"
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactRepository._row_to_contact(row) for row in rows]

    @staticmethod
    async def get_with_telemetry_perms() -> list[Contact]:
        """Return contacts whose telemetry permissions were set in the app."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM contacts WHERE telemetry_perms IS NOT NULL"
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactRepository._row_to_contact(row) for row in rows]

    @staticmethod
    async def get_pinned() -> list[Contact]:
        """Return all contacts with radio_policy == 'pinned'."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM contacts WHERE radio_policy = 'pinned' AND LENGTH(public_key) = 64"
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactRepository._row_to_contact(row) for row in rows]

    @staticmethod
    async def set_radio_policy(public_key: str, policy: str) -> None:
        """Set the radio residency policy ('auto', 'pinned', or 'excluded')."""
        if policy not in {"auto", "pinned", "excluded"}:
            raise ValueError(f"Invalid radio_policy: {policy!r}")
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE contacts SET radio_policy = ? WHERE public_key = ?",
                (policy, public_key.lower()),
            ):
                pass

    @staticmethod
    async def delete(public_key: str) -> None:
        normalized = public_key.lower()
        # contact_name_history and contact_advert_paths cascade via FK.
        # Messages are intentionally preserved so history re-surfaces
        # if the contact is re-added later.
        async with db.tx() as conn:
            async with conn.execute("DELETE FROM contacts WHERE public_key = ?", (normalized,)):
                pass
            # Radio settings it was heard on and its saved settings (migration _160).
            await conn.execute(
                "DELETE FROM contact_radio_sightings WHERE public_key = ?", (normalized,)
            )
            await conn.execute(
                "DELETE FROM contact_radio_profiles WHERE public_key = ?", (normalized,)
            )

    @staticmethod
    async def purge(public_key: str, *, include_messages: bool) -> dict[str, int]:
        """Remove a node and everything observed about it, in one transaction.

        Goes further than :meth:`delete`: per-node history (adverts, locations,
        telemetry, links on either side, path outcomes, resolved names) goes too,
        so the next advert from this key is treated as a new node. User-made
        configuration (bot lists, sensor push subscriptions, fleet, wardrive)
        is kept. Prefix-keyed tables are not touched: a prefix is shared by many
        nodes. With ``include_messages`` its DMs and its channel posts (by
        ``sender_key``) go as well, with their linked raw packets so historical
        decryption cannot bring them back. Returns rows removed per table.
        """
        async with db.tx() as conn:
            return await ContactRepository._purge_in_tx(
                conn, public_key.lower(), include_messages=include_messages
            )

    @staticmethod
    async def _purge_in_tx(conn, normalized: str, *, include_messages: bool) -> dict[str, int]:
        removed: dict[str, int] = {}
        async with conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'") as cursor:
            tables = {row[0] for row in await cursor.fetchall()}
        for table, column in _NODE_HISTORY_COLUMNS:
            if table not in tables:
                continue
            async with conn.execute(
                f"DELETE FROM {table} WHERE {column} = ?", (normalized,)
            ) as cursor:
                removed[table] = removed.get(table, 0) + cursor.rowcount
        if include_messages:
            where = "(type = 'PRIV' AND conversation_key = ?) OR sender_key = ?"
            params = (normalized, normalized)
            async with conn.execute(
                f"DELETE FROM raw_packets WHERE message_id IN (SELECT id FROM messages WHERE {where})",
                params,
            ) as cursor:
                removed["raw_packets"] = cursor.rowcount
            async with conn.execute(f"DELETE FROM messages WHERE {where}", params) as cursor:
                removed["messages"] = cursor.rowcount
        async with conn.execute(
            "DELETE FROM contacts WHERE public_key = ?", (normalized,)
        ) as cursor:
            removed["contacts"] = cursor.rowcount
        return removed

    @staticmethod
    async def purge_unused(public_key: str, *, unheard_before: int) -> bool:
        """Remove one contact from ``unused_contact_keys`` with its observed history.

        The contact row is checked again inside the transaction, so a contact
        that was heard, marked or written to in the meantime stays. Messages
        are never touched (a listed contact has none).
        """
        normalized = public_key.lower()
        async with db.tx() as conn:
            async with conn.execute(
                f"""
                SELECT 1 FROM contacts
                WHERE public_key = ?
                  AND {_CLEANUP_UNUSED_ROW_SQL}
                  AND MAX(COALESCE(last_seen, 0), COALESCE(last_advert, 0),
                          COALESCE(first_seen, 0)) < ?
                """,
                (normalized, unheard_before),
            ) as cursor:
                if await cursor.fetchone() is None:
                    return False
            await ContactRepository._purge_in_tx(conn, normalized, include_messages=False)
        return True

    @staticmethod
    async def update_last_contacted(public_key: str, timestamp: int | None = None) -> None:
        """Update the last_contacted timestamp for a contact.

        ``last_contacted`` tracks the most recent direct-conversation activity
        with this contact in either direction (incoming or outgoing DM). It is
        the field that powers "recent conversations" ordering on the frontend.

        It deliberately does not touch ``last_seen``: ``last_seen`` is reserved
        for actual RF reception from the contact, and outgoing sends are not
        evidence that we heard from them. RF observations from DM ingest update
        ``last_seen`` via :meth:`touch_last_seen` on incoming DMs only.
        """
        ts = timestamp if timestamp is not None else int(time.time())
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE contacts SET last_contacted = ? WHERE public_key = ?",
                (ts, public_key.lower()),
            ):
                pass

    @staticmethod
    async def touch_last_seen(public_key: str, timestamp: int) -> None:
        """Monotonically bump last_seen for a contact from an RF observation.

        Never moves last_seen backwards; a no-op if the contact row does not
        exist. Use this from packet-ingest paths that have attributed a packet
        to a specific contact pubkey (advert, incoming DM, decrypted PATH, etc.).
        """
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET last_seen = CASE
                    WHEN last_seen IS NULL THEN ?
                    WHEN ? > last_seen THEN ?
                    ELSE last_seen
                END
                WHERE public_key = ?
                """,
                (timestamp, timestamp, timestamp, public_key.lower()),
            ):
                pass

    @staticmethod
    async def update_last_read_at(
        public_key: str,
        timestamp: int | None = None,
        message_id: int | None = None,
    ) -> bool:
        """Update the timestamp and message-ID read cursor for a contact.

        The cursor is the newest message at or before the timestamp, so a
        message arriving later in that same second still counts as unread.

        When ``message_id`` is given, advance only through that exact message
        and never backwards. A delayed client can then acknowledge what was
        on screen without consuming newer arrivals.

        Returns True if a row was updated, False if contact not found
        (or the message is not part of this conversation).
        """
        async with db.tx() as conn:
            if message_id is not None:
                async with conn.execute(
                    "SELECT last_read_at, last_read_message_id FROM contacts WHERE public_key = ?",
                    (public_key.lower(),),
                ) as cursor:
                    current_row = await cursor.fetchone()
                if current_row is None:
                    return False

                async with conn.execute(
                    """
                    SELECT received_at, id
                    FROM messages
                    WHERE id = ? AND type = 'PRIV' AND conversation_key = ?
                    """,
                    (message_id, public_key.lower()),
                ) as cursor:
                    boundary = await cursor.fetchone()
                if boundary is None:
                    return False

                current = (
                    current_row["last_read_at"] or 0,
                    current_row["last_read_message_id"] or 0,
                )
                requested = (boundary["received_at"], boundary["id"])
                if requested > current:
                    await conn.execute(
                        """
                        UPDATE contacts
                        SET last_read_at = ?, last_read_message_id = ?
                        WHERE public_key = ?
                        """,
                        (*requested, public_key.lower()),
                    )
                return True

            ts = timestamp if timestamp is not None else int(time.time())
            async with conn.execute(
                """
                UPDATE contacts
                SET last_read_at = ?,
                    last_read_message_id = COALESCE((
                        SELECT MAX(m.id)
                        FROM messages m
                        WHERE m.type = 'PRIV'
                          AND m.conversation_key = contacts.public_key
                          AND m.received_at <= ?
                    ), 0)
                WHERE public_key = ?
                """,
                (ts, ts, public_key.lower()),
            ) as cursor:
                rowcount = cursor.rowcount
        return rowcount > 0

    @staticmethod
    async def update_flood_scope_override(
        public_key: str, flood_scope_override: str | None
    ) -> bool:
        """Set or clear a contact's flood-scope override."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE contacts SET flood_scope_override = ? WHERE public_key = ?",
                (flood_scope_override, public_key.lower()),
            ) as cursor:
                rowcount = cursor.rowcount
        return rowcount > 0

    @staticmethod
    async def promote_prefix_placeholders(full_key: str) -> list[str]:
        """Promote prefix-only placeholder contacts to a resolved full key.

        Returns the placeholder public keys that were merged into the full key.
        All operations for the promotion happen inside one ``db.tx()`` so
        partial promotions never leak to readers between steps.
        """

        async def migrate_child_rows(conn, old_key: str, new_key: str) -> None:
            async with conn.execute(
                """
                INSERT INTO contact_name_history (public_key, name, first_seen, last_seen)
                SELECT ?, name, first_seen, last_seen
                FROM contact_name_history
                WHERE public_key = ?
                ON CONFLICT(public_key, name) DO UPDATE SET
                    first_seen = MIN(contact_name_history.first_seen, excluded.first_seen),
                    last_seen = MAX(contact_name_history.last_seen, excluded.last_seen)
                """,
                (new_key, old_key),
            ):
                pass
            async with conn.execute(
                """
                INSERT INTO contact_advert_paths
                    (public_key, path_hex, path_len, first_seen, last_seen, heard_count)
                SELECT ?, path_hex, path_len, first_seen, last_seen, heard_count
                FROM contact_advert_paths
                WHERE public_key = ?
                ON CONFLICT(public_key, path_hex, path_len) DO UPDATE SET
                    first_seen = MIN(contact_advert_paths.first_seen, excluded.first_seen),
                    last_seen = MAX(contact_advert_paths.last_seen, excluded.last_seen),
                    heard_count = contact_advert_paths.heard_count + excluded.heard_count
                """,
                (new_key, old_key),
            ):
                pass
            async with conn.execute(
                "DELETE FROM contact_name_history WHERE public_key = ?",
                (old_key,),
            ):
                pass
            async with conn.execute(
                "DELETE FROM contact_advert_paths WHERE public_key = ?",
                (old_key,),
            ):
                pass

        normalized_full_key = full_key.lower()
        promoted_keys: list[str] = []
        async with db.tx() as conn:
            async with conn.execute(
                """
                SELECT public_key, last_seen, last_contacted, first_seen,
                       last_read_at, last_read_message_id
                FROM contacts
                WHERE length(public_key) < 64
                  AND ? LIKE public_key || '%'
                ORDER BY length(public_key) DESC, public_key
                """,
                (normalized_full_key,),
            ) as cursor:
                rows = list(await cursor.fetchall())
            if not rows:
                return []

            for row in rows:
                old_key = row["public_key"]
                if old_key == normalized_full_key:
                    continue

                async with conn.execute(
                    """
                    SELECT COUNT(*) AS match_count
                    FROM contacts
                    WHERE length(public_key) = 64
                      AND public_key LIKE ? || '%'
                    """,
                    (old_key,),
                ) as match_cursor:
                    match_row = await match_cursor.fetchone()
                match_count = match_row["match_count"] if match_row is not None else 0
                if match_count != 1:
                    logger.warning(
                        "Skipping prefix promotion for %s: %d full-key contacts match (expected 1)",
                        old_key,
                        match_count,
                    )
                    continue

                await migrate_child_rows(conn, old_key, normalized_full_key)

                # Merge timestamp metadata from the old prefix contact into the
                # full-key contact (which all callers guarantee already exists),
                # then delete the prefix placeholder.
                async with conn.execute(
                    """
                    UPDATE contacts
                    SET last_seen = CASE
                            WHEN contacts.last_seen IS NULL THEN ?
                            WHEN ? IS NULL THEN contacts.last_seen
                            WHEN ? > contacts.last_seen THEN ?
                            ELSE contacts.last_seen
                        END,
                        last_contacted = CASE
                            WHEN contacts.last_contacted IS NULL THEN ?
                            WHEN ? IS NULL THEN contacts.last_contacted
                            WHEN ? > contacts.last_contacted THEN ?
                            ELSE contacts.last_contacted
                        END,
                        first_seen = CASE
                            WHEN contacts.first_seen IS NULL THEN ?
                            WHEN ? IS NULL THEN contacts.first_seen
                            WHEN ? < contacts.first_seen THEN ?
                            ELSE contacts.first_seen
                        END,
                        last_read_message_id = CASE
                            WHEN contacts.last_read_at IS NULL THEN ?
                            WHEN ? IS NULL THEN contacts.last_read_message_id
                            WHEN ? > contacts.last_read_at THEN ?
                            WHEN ? = contacts.last_read_at
                                 AND COALESCE(?, 0) > COALESCE(contacts.last_read_message_id, 0)
                                THEN ?
                            ELSE contacts.last_read_message_id
                        END,
                        last_read_at = CASE
                            WHEN contacts.last_read_at IS NULL THEN ?
                            WHEN ? IS NULL THEN contacts.last_read_at
                            WHEN ? > contacts.last_read_at THEN ?
                            ELSE contacts.last_read_at
                        END
                    WHERE public_key = ?
                    """,
                    (
                        row["last_seen"],
                        row["last_seen"],
                        row["last_seen"],
                        row["last_seen"],
                        row["last_contacted"],
                        row["last_contacted"],
                        row["last_contacted"],
                        row["last_contacted"],
                        row["first_seen"],
                        row["first_seen"],
                        row["first_seen"],
                        row["first_seen"],
                        # The cursor follows whichever last_read_at wins. SQLite
                        # evaluates every SET expression against the row as it
                        # was, so the order of the two assignments is free.
                        row["last_read_message_id"],
                        row["last_read_at"],
                        row["last_read_at"],
                        row["last_read_message_id"],
                        row["last_read_at"],
                        row["last_read_message_id"],
                        row["last_read_message_id"],
                        row["last_read_at"],
                        row["last_read_at"],
                        row["last_read_at"],
                        row["last_read_at"],
                        normalized_full_key,
                    ),
                ):
                    pass
                async with conn.execute("DELETE FROM contacts WHERE public_key = ?", (old_key,)):
                    pass

                promoted_keys.append(old_key)

        return promoted_keys

    @staticmethod
    async def mark_all_read(timestamp: int) -> None:
        """Mark all contacts as read at the given timestamp."""
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET last_read_at = ?,
                    last_read_message_id = COALESCE((
                        SELECT MAX(m.id)
                        FROM messages m
                        WHERE m.type = 'PRIV'
                          AND m.conversation_key = contacts.public_key
                          AND m.received_at <= ?
                    ), 0)
                """,
                (timestamp, timestamp),
            ):
                pass

    @staticmethod
    async def get_by_pubkey_first_byte(
        hex_byte: str, limit: int = DM_CANDIDATE_LIMIT
    ) -> list[Contact]:
        """Full-key contacts whose public key starts with the given hex byte (2 chars).

        At most ``limit``: favourites first, then contacts a direct message was
        exchanged with, then the most recently heard. The rows come straight
        off an index, so the cost does not grow with the number of contacts.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT * FROM contacts WHERE {FIRST_BYTE_SQL} = ? "
                "AND length(public_key) = 64 "
                f"ORDER BY {_CANDIDATE_ORDER_SQL} LIMIT ?",
                (hex_byte.lower(), limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactRepository._row_to_contact(row) for row in rows]

    @staticmethod
    async def first_seen_since(since: int, limit: int = 100000) -> list[int]:
        """``first_seen`` of the full-key contacts first heard after ``since``."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT first_seen FROM contacts WHERE first_seen > ? "
                "AND length(public_key) = 64 LIMIT ?",
                (since, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [int(row["first_seen"]) for row in rows]

    # -- Advert clock (migration _198) -------------------------------------

    @staticmethod
    async def record_advert_taken(public_key: str, advert_timestamp: int) -> None:
        """Keep the clock of the advert that was just applied to this contact."""
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET advert_timestamp = ?, advert_stale_at = NULL,
                    advert_stale_timestamp = NULL, advert_stale_count = 0
                WHERE public_key = ?
                  AND (advert_timestamp IS NOT ? OR advert_stale_count != 0)
                """,
                (advert_timestamp, public_key.lower(), advert_timestamp),
            ):
                pass

    @staticmethod
    async def record_advert_left_out(public_key: str, *, at: int, advert_timestamp: int) -> None:
        """Note an advert that changed nothing because its clock was older."""
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET advert_stale_at = ?, advert_stale_timestamp = ?,
                    advert_stale_count = advert_stale_count + 1
                WHERE public_key = ?
                """,
                (at, advert_timestamp, public_key.lower()),
            ):
                pass

    @staticmethod
    async def clear_advert_clock(public_key: str) -> bool:
        """Forget the stored advert clock, so the next advert is taken whatever its time."""
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE contacts
                SET advert_timestamp = NULL, advert_stale_at = NULL,
                    advert_stale_timestamp = NULL, advert_stale_count = 0
                WHERE public_key = ?
                """,
                (public_key.lower(),),
            ) as cursor:
                return cursor.rowcount > 0

    # -- Cleanup of contacts nobody used (optional, off by default) ---------

    @staticmethod
    async def unused_contact_keys(
        *, unheard_before: int, after_key: str = "", limit: int = 200
    ) -> tuple[list[str], str | None]:
        """Keys the cleanup may remove, from the next ``limit`` unheard rows.

        Returns ``(keys, last_key_read)``; ``last_key_read`` is None once every
        row was looked at. A contact is only listed when all three hold:

        - nothing on its own row says someone used it (``_CLEANUP_UNUSED_ROW_SQL``:
          favourite, on the radio or pinned, a direct message, permissions, a
          routing override or kept route, a scope override, nickname, notes,
          owner, hand-set location, battery, power source or vessel type);
        - no row of ``_CLEANUP_REFERENCE_COLUMNS`` names it (messages, bot
          lists, watches, fleet, sensor push, wardrive, SNMP, saved radio
          settings, the outbox, fetched telemetry and settings history);
        - its key is not written in a settings document
          (``_CLEANUP_DOCUMENT_COLUMNS``).

        A contact that was never heard at all (no ``last_seen``, ``last_advert``
        or ``first_seen``) was added by hand and is never listed.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                f"""
                SELECT public_key FROM contacts
                WHERE public_key > ?
                  AND {_CLEANUP_UNUSED_ROW_SQL}
                  AND COALESCE(last_seen, last_advert, first_seen, 0) > 0
                  AND MAX(COALESCE(last_seen, 0), COALESCE(last_advert, 0),
                          COALESCE(first_seen, 0)) < ?
                ORDER BY public_key LIMIT ?
                """,
                (after_key, unheard_before, limit),
            ) as cursor:
                keys = [row["public_key"] for row in await cursor.fetchall()]
            if not keys:
                return [], None
            last_key = keys[-1]

            async with conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            ) as cursor:
                tables = {row[0] for row in await cursor.fetchall()}
            placeholders = ",".join("?" * len(keys))
            referenced: set[str] = set()
            for table, column in _CLEANUP_REFERENCE_COLUMNS:
                if table not in tables:
                    continue
                async with conn.execute(
                    f"SELECT DISTINCT {column} FROM {table} WHERE {column} IN ({placeholders})",
                    keys,
                ) as cursor:
                    referenced.update(row[0] for row in await cursor.fetchall())

            documents: list[str] = []
            for table, column in _CLEANUP_DOCUMENT_COLUMNS:
                if table not in tables:
                    continue
                async with conn.execute(f"SELECT {column} FROM {table}") as cursor:
                    for row in await cursor.fetchall():
                        documents.extend(str(value).lower() for value in row if value)
        text = "\n".join(documents)
        return (
            [key for key in keys if key not in referenced and key[:12] not in text],
            last_key,
        )


class ContactAdvertPathRepository:
    """Repository for recent unique advertisement paths per contact."""

    @staticmethod
    def _row_to_path(row) -> ContactAdvertPath:
        path = row["path_hex"] or ""
        path_len = row["path_len"]
        next_hop = first_hop_hex(path, path_len)
        return ContactAdvertPath(
            path=path,
            path_len=path_len,
            next_hop=next_hop,
            first_seen=row["first_seen"],
            last_seen=row["last_seen"],
            heard_count=row["heard_count"],
        )

    @staticmethod
    async def record_observation(
        public_key: str,
        path_hex: str,
        timestamp: int,
        max_paths: int = 10,
        hop_count: int | None = None,
        rssi: int | None = None,
        snr: float | None = None,
        is_new_packet: bool = True,
    ) -> None:
        """
        Upsert a unique advert path observation for a contact and prune to N most recent.

        ``best_rssi``/``best_snr`` retain the strongest signal ever observed on
        the path. On a repeat observation each is the NULL-safe maximum of the
        stored value and the new one, so a signal-less observation never wipes a
        previously recorded best.

        ``last_primary_seen`` records the last time this path was a *primary*
        arrival (``is_new_packet=True`` - the first-heard copy of a unique advert
        transmission). Relay copies (``is_new_packet=False``) still refresh
        ``last_seen`` but never advance ``last_primary_seen``, so mesh-health
        advert counts reflect unique transmissions, not relay copies.
        """
        if max_paths < 1:
            max_paths = 1

        normalized_key = public_key.lower()
        normalized_path = path_hex.lower()
        path_len = hop_count if hop_count is not None else len(normalized_path) // 2
        primary_seen = timestamp if is_new_packet else None

        async with db.tx() as conn:
            async with conn.execute(
                """
                INSERT INTO contact_advert_paths
                    (public_key, path_hex, path_len, first_seen, last_seen, last_primary_seen,
                     heard_count, best_rssi, best_snr)
                VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
                ON CONFLICT(public_key, path_hex, path_len) DO UPDATE SET
                    last_seen = MAX(contact_advert_paths.last_seen, excluded.last_seen),
                    last_primary_seen = MAX(
                        COALESCE(contact_advert_paths.last_primary_seen, 0),
                        COALESCE(excluded.last_primary_seen, 0)
                    ),
                    heard_count = contact_advert_paths.heard_count + 1,
                    best_rssi = MAX(
                        COALESCE(contact_advert_paths.best_rssi, excluded.best_rssi),
                        COALESCE(excluded.best_rssi, contact_advert_paths.best_rssi)
                    ),
                    best_snr = MAX(
                        COALESCE(contact_advert_paths.best_snr, excluded.best_snr),
                        COALESCE(excluded.best_snr, contact_advert_paths.best_snr)
                    )
                """,
                (
                    normalized_key,
                    normalized_path,
                    path_len,
                    timestamp,
                    timestamp,
                    primary_seen,
                    rssi,
                    snr,
                ),
            ):
                pass

            # Keep only the N most recent unique paths per contact.
            async with conn.execute(
                """
                DELETE FROM contact_advert_paths
                WHERE public_key = ?
                  AND id NOT IN (
                      SELECT id
                      FROM contact_advert_paths
                      WHERE public_key = ?
                      ORDER BY last_seen DESC, heard_count DESC, path_len ASC, path_hex ASC
                      LIMIT ?
                  )
                """,
                (normalized_key, normalized_key, max_paths),
            ):
                pass

    @staticmethod
    async def get_recent_for_contact(public_key: str, limit: int = 10) -> list[ContactAdvertPath]:
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT path_hex, path_len, first_seen, last_seen, heard_count
                FROM contact_advert_paths
                WHERE public_key = ?
                ORDER BY last_seen DESC, heard_count DESC, path_len ASC, path_hex ASC
                LIMIT ?
                """,
                (public_key.lower(), limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [ContactAdvertPathRepository._row_to_path(row) for row in rows]

    @staticmethod
    async def get_recent_for_all_contacts(
        limit_per_contact: int = 10,
    ) -> list[ContactAdvertPathSummary]:
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT public_key, path_hex, path_len, first_seen, last_seen, heard_count
                FROM (
                    SELECT *,
                           ROW_NUMBER() OVER (
                               PARTITION BY public_key
                               ORDER BY last_seen DESC, heard_count DESC, path_len ASC, path_hex ASC
                           ) AS rn
                    FROM contact_advert_paths
                )
                WHERE rn <= ?
                ORDER BY public_key ASC, last_seen DESC, heard_count DESC, path_len ASC, path_hex ASC
                """,
                (limit_per_contact,),
            ) as cursor:
                rows = await cursor.fetchall()

        grouped: dict[str, list[ContactAdvertPath]] = {}
        for row in rows:
            key = row["public_key"]
            paths = grouped.get(key)
            if paths is None:
                paths = []
                grouped[key] = paths
            paths.append(ContactAdvertPathRepository._row_to_path(row))

        return [
            ContactAdvertPathSummary(public_key=key, paths=paths) for key, paths in grouped.items()
        ]


class ContactNameHistoryRepository:
    """Repository for contact name change history."""

    @staticmethod
    async def record_name(public_key: str, name: str, timestamp: int) -> None:
        """Record a name observation. Upserts: updates last_seen if name already known."""
        async with db.tx() as conn:
            async with conn.execute(
                """
                INSERT INTO contact_name_history (public_key, name, first_seen, last_seen)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(public_key, name) DO UPDATE SET
                    last_seen = MAX(contact_name_history.last_seen, excluded.last_seen)
                """,
                (public_key.lower(), name, timestamp, timestamp),
            ):
                pass

    @staticmethod
    async def get_history(public_key: str) -> list[ContactNameHistory]:
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT name, first_seen, last_seen
                FROM contact_name_history
                WHERE public_key = ?
                ORDER BY last_seen DESC
                """,
                (public_key.lower(),),
            ) as cursor:
                rows = await cursor.fetchall()
        return [
            ContactNameHistory(
                name=row["name"], first_seen=row["first_seen"], last_seen=row["last_seen"]
            )
            for row in rows
        ]


LOCATION_DECIMALS = 4


def round_location(lat: float | None, lon: float | None) -> tuple[float, float] | None:
    """Round a position for history dedup; None for missing or the (0, 0) sentinel."""
    if lat is None or lon is None:
        return None
    if float(lat) == 0.0 and float(lon) == 0.0:
        return None
    return round(float(lat), LOCATION_DECIMALS), round(float(lon), LOCATION_DECIMALS)


class ContactLocationHistoryRepository:
    """Append-on-change contact position history (plan 14, mirrors name history)."""

    @staticmethod
    async def record_location(
        public_key: str, lat: float | None, lon: float | None, timestamp: int
    ) -> bool:
        """Record a position; returns True when a new distinct position was stored."""
        rounded = round_location(lat, lon)
        if rounded is None:
            return False
        r_lat, r_lon = rounded
        key = public_key.lower()
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT id FROM contact_location_history "
                "WHERE public_key = ? AND lat = ? AND lon = ?",
                (key, r_lat, r_lon),
            ) as cursor:
                existing = await cursor.fetchone()
            if existing is not None:
                async with conn.execute(
                    "UPDATE contact_location_history SET last_seen = MAX(last_seen, ?) "
                    "WHERE id = ?",
                    (timestamp, existing["id"]),
                ):
                    pass
                return False
            async with conn.execute(
                "INSERT INTO contact_location_history "
                "(public_key, lat, lon, first_seen, last_seen) VALUES (?, ?, ?, ?, ?)",
                (key, r_lat, r_lon, timestamp, timestamp),
            ):
                pass
        return True

    @staticmethod
    async def get_history(public_key: str) -> list[ContactLocationHistory]:
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT lat, lon, first_seen, last_seen
                FROM contact_location_history
                WHERE public_key = ?
                ORDER BY last_seen DESC, id DESC
                """,
                (public_key.lower(),),
            ) as cursor:
                rows = await cursor.fetchall()
        return [
            ContactLocationHistory(
                lat=row["lat"],
                lon=row["lon"],
                first_seen=row["first_seen"],
                last_seen=row["last_seen"],
            )
            for row in rows
        ]


class ContactPathOutcomeRepository:
    """Per-route direct-message outcomes for a contact (migration _115, plan 28 item 1.15)."""

    MAX_PATHS_PER_CONTACT = 100  # meshcore-open _maxHistoryEntries
    WEIGHT_STEP = 0.5
    WEIGHT_MAX = 5.0
    WEIGHT_FLOOR = 0.1

    @staticmethod
    def _row_to_outcome(row) -> ContactPathOutcome:
        path = row["path_hex"] or ""
        path_len = row["path_len"]
        return ContactPathOutcome(
            path=path,
            path_len=path_len,
            next_hop=first_hop_hex(path, path_len) if path_len > 0 else None,
            attempt_count=row["attempt_count"],
            success_count=row["success_count"],
            failure_count=row["failure_count"],
            route_weight=row["route_weight"],
            last_trip_ms=row["last_trip_ms"],
            best_trip_ms=row["best_trip_ms"],
            first_used=row["first_used"],
            last_used=row["last_used"],
            last_success=row["last_success"],
        )

    @classmethod
    async def record_attempt(cls, public_key: str, path_hex: str, path_len: int, ts: int) -> None:
        key, path = public_key.lower(), path_hex.lower()
        async with db.tx() as conn:
            async with conn.execute(
                """
                INSERT INTO contact_path_outcomes
                    (public_key, path_hex, path_len, attempt_count, first_used, last_used)
                VALUES (?, ?, ?, 1, ?, ?)
                ON CONFLICT(public_key, path_hex, path_len) DO UPDATE SET
                    attempt_count = contact_path_outcomes.attempt_count + 1,
                    last_used = MAX(contact_path_outcomes.last_used, excluded.last_used)
                """,
                (key, path, path_len, ts, ts),
            ):
                pass
            async with conn.execute(
                """
                DELETE FROM contact_path_outcomes
                WHERE public_key = ? AND id NOT IN (
                    SELECT id FROM contact_path_outcomes WHERE public_key = ?
                    ORDER BY last_used DESC, id DESC LIMIT ?
                )
                """,
                (key, key, cls.MAX_PATHS_PER_CONTACT),
            ):
                pass

    @classmethod
    async def record_success(
        cls, public_key: str, path_hex: str, path_len: int, ts: int, trip_ms: int
    ) -> None:
        key, path = public_key.lower(), path_hex.lower()
        async with db.tx() as conn:
            async with conn.execute(
                """
                INSERT INTO contact_path_outcomes
                    (public_key, path_hex, path_len, attempt_count, success_count, route_weight,
                     last_trip_ms, best_trip_ms, first_used, last_used, last_success)
                VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(public_key, path_hex, path_len) DO UPDATE SET
                    success_count = contact_path_outcomes.success_count + 1,
                    route_weight = MIN(?, contact_path_outcomes.route_weight + ?),
                    last_trip_ms = excluded.last_trip_ms,
                    best_trip_ms = MIN(
                        COALESCE(contact_path_outcomes.best_trip_ms, excluded.best_trip_ms),
                        excluded.best_trip_ms
                    ),
                    last_used = MAX(contact_path_outcomes.last_used, excluded.last_used),
                    last_success = excluded.last_success
                """,
                (
                    key,
                    path,
                    path_len,
                    min(cls.WEIGHT_MAX, 1.0 + cls.WEIGHT_STEP),
                    trip_ms,
                    trip_ms,
                    ts,
                    ts,
                    ts,
                    cls.WEIGHT_MAX,
                    cls.WEIGHT_STEP,
                ),
            ):
                pass

    @classmethod
    async def record_failure(cls, public_key: str, path_hex: str, path_len: int, ts: int) -> None:
        key, path = public_key.lower(), path_hex.lower()
        async with db.tx() as conn:
            async with conn.execute(
                """
                INSERT INTO contact_path_outcomes
                    (public_key, path_hex, path_len, attempt_count, failure_count, route_weight,
                     first_used, last_used)
                VALUES (?, ?, ?, 1, 1, ?, ?, ?)
                ON CONFLICT(public_key, path_hex, path_len) DO UPDATE SET
                    failure_count = contact_path_outcomes.failure_count + 1,
                    route_weight = MAX(?, contact_path_outcomes.route_weight - ?),
                    last_used = MAX(contact_path_outcomes.last_used, excluded.last_used)
                """,
                (
                    key,
                    path,
                    path_len,
                    max(cls.WEIGHT_FLOOR, 1.0 - cls.WEIGHT_STEP),
                    ts,
                    ts,
                    cls.WEIGHT_FLOOR,
                    cls.WEIGHT_STEP,
                ),
            ):
                pass

    @classmethod
    async def last_success_at(cls, public_key: str, path_hex: str, path_len: int) -> int | None:
        """When a direct message was last acknowledged over this route, if ever."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT last_success FROM contact_path_outcomes "
                "WHERE public_key = ? AND path_hex = ? AND path_len = ?",
                (public_key.lower(), (path_hex or "").lower(), path_len),
            ) as cursor:
                row = await cursor.fetchone()
        return int(row["last_success"]) if row and row["last_success"] is not None else None

    @classmethod
    async def get_for_contact(
        cls, public_key: str, limit: int | None = None
    ) -> list[ContactPathOutcome]:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM contact_path_outcomes WHERE public_key = ? "
                "ORDER BY last_used DESC, id DESC LIMIT ?",
                (public_key.lower(), limit or cls.MAX_PATHS_PER_CONTACT),
            ) as cursor:
                rows = await cursor.fetchall()
        return [cls._row_to_outcome(row) for row in rows]
