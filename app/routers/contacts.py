import asyncio
import logging
import random
import time
from contextlib import suppress
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query
from meshcore import EventType
from pydantic import BaseModel, Field

from app.background_tasks import run_in_background
from app.contact_uri import (
    ContactUriError,
    card_from_export_result,
    format_contact_uri,
    parse_contact_uri,
)
from app.meshcomod_contact import (
    MESHCOMOD_COMMAND_CONTACT_DETAIL,
    is_meshcomod_command_contact,
)
from app.models import (
    Contact,
    ContactActiveRoom,
    ContactAdvertPathSummary,
    ContactAnalytics,
    ContactAnnotationsUpdate,
    ContactBulkFailure,
    ContactBulkFavoriteRequest,
    ContactBulkRadioPolicyRequest,
    ContactBulkResult,
    ContactClockReading,
    ContactFloodScopeOverrideRequest,
    ContactKeepRouteRequest,
    ContactLocationHistory,
    ContactRadioPolicyRequest,
    ContactRadioProfile,
    ContactRadioProfileRequest,
    ContactRadioResidency,
    ContactRemoteCliRequest,
    ContactRouteSuggestions,
    ContactRoutingOverrideRequest,
    ContactTelemetryPermissionsRequest,
    ContactTelemetryResponse,
    ContactUpsert,
    ContactUriBatchRequest,
    ContactUriBatchResponse,
    ContactUriImportRequest,
    ContactUriResponse,
    CreateContactRequest,
    LatestTelemetryEntry,
    LppSensor,
    MarkUnreadRequest,
    NearestRepeater,
    PathDiscoveryResponse,
    PathDiscoveryRoute,
    RadioStamp,
    TelemetryHistoryEntry,
    TelemetrySource,
    TempRadioState,
    TraceResponse,
    apply_remote_cli,
    apply_telemetry_perms,
)
from app.packet_processor import start_historical_dm_decryption
from app.path_utils import parse_explicit_hop_route
from app.region_scope import parse_override_input
from app.repository import (
    AdvertEventRepository,
    AmbiguousPublicKeyPrefixError,
    AppSettingsRepository,
    ContactAdvertPathRepository,
    ContactNameHistoryRepository,
    ContactPathOutcomeRepository,
    ContactRepository,
    MessageRepository,
)
from app.repository.contact_radio_profiles import ContactRadioProfilesRepository
from app.repository.contact_radio_sightings import (
    ContactRadioSighting,
    ContactRadioSightingsRepository,
)
from app.repository.contacts import ContactLocationHistoryRepository
from app.services import kept_route
from app.services.analyzer_path_check import (
    AnalyzerCheckError,
    analyzer_base_url,
    validate_suggestions,
)
from app.services.analyzer_resolution import resolve_pubkey_name
from app.services.clock_drift import clock_reading
from app.services.contact_reconciliation import (
    promote_prefix_contacts_for_contact,
    record_contact_location,
    record_contact_name_and_reconcile,
)
from app.services.path_scoring import score_paths
from app.services.radio_runtime import radio_runtime as radio_manager
from app.services.read_state_events import broadcast_conversation_read_state
from app.services.route_suggestions import HeardPath, suggest_routes
from app.services.route_timeout import contact_timeout_seconds
from app.services.trace_records import store_completed_trace
from app.trace_scores import TraceHop

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/contacts", tags=["contacts"])


TRACE_HASH_BYTES = 4
TRACE_FLAGS_4BYTE = 2
# Companion protocol ERR_CODE_NOT_FOUND
RADIO_ERR_NOT_FOUND = 2


def _ambiguous_contact_detail(err: AmbiguousPublicKeyPrefixError) -> str:
    sample = ", ".join(key[:12] for key in err.matches[:2])
    return (
        f"Ambiguous contact key prefix '{err.prefix}'. "
        f"Use a full 64-character public key. Matching contacts: {sample}"
    )


async def _resolve_contact_or_404(
    public_key: str, not_found_detail: str = "Contact not found"
) -> Contact:
    try:
        contact = await ContactRepository.get_by_key_or_prefix(public_key)
    except AmbiguousPublicKeyPrefixError as err:
        raise HTTPException(status_code=409, detail=_ambiguous_contact_detail(err)) from err
    if not contact:
        raise HTTPException(status_code=404, detail=not_found_detail)
    return contact


def _reject_meshcomod_command_contact(contact: Contact) -> None:
    """Refuse mesh actions on meshcomod's command contact.

    It is not a node on the mesh: a trace, path discovery or telemetry request
    has nobody to reach, and writing its route or flags would store a copy of
    the fake contact in the radio's contact table.
    """
    if is_meshcomod_command_contact(contact.public_key):
        raise HTTPException(status_code=409, detail=MESHCOMOD_COMMAND_CONTACT_DETAIL)


async def _ensure_on_radio(mc, contact: Contact) -> None:
    """Add a contact to the radio for routing, raising 422 on failure."""
    add_result = await mc.commands.add_contact(contact.to_radio_dict())
    if add_result is not None and add_result.type == EventType.ERROR:
        raise HTTPException(
            status_code=422, detail=f"Failed to add contact to radio: {add_result.payload}"
        )


async def _best_effort_push_contact_to_radio(contact: Contact, operation_name: str) -> None:
    """Best-effort push the current effective route to the radio when connected."""
    if not radio_manager.is_connected:
        return

    try:
        async with radio_manager.radio_operation(operation_name) as mc:
            result = await mc.commands.add_contact(contact.to_radio_dict())
        if result is not None and result.type == EventType.ERROR:
            logger.warning(
                "Failed to push updated routing to radio for %s: %s",
                contact.public_key[:12],
                result.payload,
            )
    except Exception:
        logger.warning(
            "Failed to push updated routing to radio for %s",
            contact.public_key[:12],
            exc_info=True,
        )


async def _broadcast_contact_update(contact: Contact) -> None:
    from app.websocket import broadcast_event

    broadcast_event("contact", contact.model_dump())


async def _broadcast_contact_resolution(previous_public_keys: list[str], contact: Contact) -> None:
    from app.websocket import broadcast_event

    for old_key in previous_public_keys:
        broadcast_event(
            "contact_resolved",
            {
                "previous_public_key": old_key,
                "contact": contact.model_dump(),
            },
        )


def _path_hash_mode_from_hop_width(hop_width: object) -> int:
    if not isinstance(hop_width, int):
        return 0
    return max(0, min(hop_width - 1, 2))


async def _build_keyed_contact_analytics(contact: Contact) -> ContactAnalytics:
    name_history = await ContactNameHistoryRepository.get_history(contact.public_key)
    dm_count = await MessageRepository.count_dm_messages(contact.public_key)
    chan_count = await MessageRepository.count_channel_messages_by_sender(contact.public_key)
    active_rooms_raw = await MessageRepository.get_most_active_rooms(contact.public_key)
    advert_paths = await ContactAdvertPathRepository.get_recent_for_contact(
        contact.public_key,
        limit=(await AppSettingsRepository.get()).advert_paths_per_contact,
    )
    hourly_activity, weekly_activity = await MessageRepository.get_contact_activity_series(
        contact.public_key
    )
    path_scores = score_paths(
        await ContactPathOutcomeRepository.get_for_contact(contact.public_key)
    )

    most_active_rooms = [
        ContactActiveRoom(channel_key=key, channel_name=name, message_count=count)
        for key, name, count in active_rooms_raw
    ]

    advert_frequency: float | None = None
    if advert_paths:
        total_observations = sum(p.heard_count for p in advert_paths)
        earliest = min(p.first_seen for p in advert_paths)
        latest = max(p.last_seen for p in advert_paths)
        span_hours = (latest - earliest) / 3600.0
        if span_hours > 0:
            advert_frequency = round(total_observations / span_hours, 2)

    first_hop_stats: dict[str, dict] = {}
    for p in advert_paths:
        prefix = p.next_hop
        if prefix:
            if prefix not in first_hop_stats:
                first_hop_stats[prefix] = {
                    "heard_count": 0,
                    "path_len": p.path_len,
                    "last_seen": p.last_seen,
                }
            first_hop_stats[prefix]["heard_count"] += p.heard_count
            first_hop_stats[prefix]["last_seen"] = max(
                first_hop_stats[prefix]["last_seen"], p.last_seen
            )

    resolved_contacts = await ContactRepository.resolve_prefixes(list(first_hop_stats.keys()))

    nearest_repeaters: list[NearestRepeater] = []
    for prefix, stats in first_hop_stats.items():
        resolved = resolved_contacts.get(prefix)
        nearest_repeaters.append(
            NearestRepeater(
                public_key=resolved.public_key if resolved else prefix,
                name=resolved.name if resolved else None,
                path_len=stats["path_len"],
                last_seen=stats["last_seen"],
                heard_count=stats["heard_count"],
            )
        )

    nearest_repeaters.sort(key=lambda r: r.heard_count, reverse=True)

    clock: ContactClockReading | None = None
    latest_clock = await AdvertEventRepository.latest_clock_reading(contact.public_key)
    if latest_clock is not None:
        reading = clock_reading(*latest_clock)
        clock = ContactClockReading(
            offset_seconds=reading.offset_seconds,
            measured_at=reading.measured_at,
            state=reading.state,
        )

    return ContactAnalytics(
        lookup_type="contact",
        name=contact.name or contact.public_key[:12],
        contact=contact,
        name_history=name_history,
        dm_message_count=dm_count,
        channel_message_count=chan_count,
        includes_direct_messages=True,
        most_active_rooms=most_active_rooms,
        advert_paths=advert_paths,
        advert_frequency=advert_frequency,
        clock=clock,
        nearest_repeaters=nearest_repeaters,
        path_scores=path_scores,
        hourly_activity=hourly_activity,
        weekly_activity=weekly_activity,
    )


async def _build_name_only_contact_analytics(name: str) -> ContactAnalytics:
    chan_count = await MessageRepository.count_channel_messages_by_sender_name(name)
    name_first_seen_at = await MessageRepository.get_first_channel_message_by_sender_name(name)
    active_rooms_raw = await MessageRepository.get_most_active_rooms_by_sender_name(name)
    hourly_activity, weekly_activity = await MessageRepository.get_sender_name_activity_series(name)

    most_active_rooms = [
        ContactActiveRoom(channel_key=key, channel_name=room_name, message_count=count)
        for key, room_name, count in active_rooms_raw
    ]

    return ContactAnalytics(
        lookup_type="name",
        name=name,
        name_first_seen_at=name_first_seen_at,
        channel_message_count=chan_count,
        includes_direct_messages=False,
        most_active_rooms=most_active_rooms,
        hourly_activity=hourly_activity,
        weekly_activity=weekly_activity,
    )


class ResolveNameResponse(BaseModel):
    """Outcome of an analyzer name resolution for one contact (plan 16 case (a))."""

    status: str = Field(
        description="'resolved' | 'already_named' | 'not_found' | 'no_sources'",
    )
    name: str | None = None
    source: str | None = Field(
        default=None, description="'external_map' or the analyzer site that answered"
    )
    cached: bool = False


class ResolveNamesBulkResponse(BaseModel):
    checked: int
    resolved: int
    not_found: int
    no_sources: bool = Field(
        description=(
            "True when at least one contact had nowhere to be asked (not in the synced "
            "directory and no analyzer site has name resolution enabled)"
        )
    )


async def _resolve_and_apply_name(contact: Contact, *, force: bool) -> ResolveNameResponse:
    """Resolve a name for an unnamed full-key contact and apply it if found."""
    if contact.name and contact.name.strip():
        return ResolveNameResponse(status="already_named", name=contact.name)
    if len(contact.public_key) != 64:
        return ResolveNameResponse(status="no_sources")
    result = await resolve_pubkey_name(contact.public_key, force=force)
    if result is None:
        return ResolveNameResponse(status="no_sources")
    if not result.name:
        return ResolveNameResponse(status="not_found", source=result.source, cached=result.cached)
    if await ContactRepository.set_name_if_empty(contact.public_key, result.name):
        await record_contact_name_and_reconcile(
            public_key=contact.public_key,
            contact_name=result.name,
            timestamp=int(time.time()),
        )
        updated = await ContactRepository.get_by_key(contact.public_key)
        if updated is not None:
            await _broadcast_contact_update(updated)
        logger.info(
            "Resolved name %r for %s from %s", result.name, contact.public_key[:12], result.source
        )
    return ResolveNameResponse(
        status="resolved", name=result.name, source=result.source, cached=result.cached
    )


@router.post("/resolve-names", response_model=ResolveNamesBulkResponse)
async def resolve_contact_names(
    limit: int = Query(default=100, ge=1, le=500),
) -> ResolveNamesBulkResponse:
    """Resolve names for unnamed full-key contacts (plan 16 case (a)), newest first.

    Sources per contact: the synced analyzer directory, then the cache, then
    the analyzer sites that opted in to name resolution. Names are applied only
    to contacts that have none.
    """
    checked = resolved = not_found = 0
    no_sources = False
    for key in await ContactRepository.unnamed_full_keys(limit):
        contact = await ContactRepository.get_by_key(key)
        if contact is None:
            continue
        checked += 1
        outcome = await _resolve_and_apply_name(contact, force=False)
        if outcome.status == "resolved":
            resolved += 1
        elif outcome.status == "not_found":
            not_found += 1
        elif outcome.status == "no_sources":
            no_sources = True
    return ResolveNamesBulkResponse(
        checked=checked, resolved=resolved, not_found=not_found, no_sources=no_sources
    )


@router.get("", response_model=list[Contact])
async def list_contacts(
    limit: int = Query(default=100, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> list[Contact]:
    """List contacts from the database."""
    return await ContactRepository.get_all(limit=limit, offset=offset)


@router.get("/repeaters/advert-paths", response_model=list[ContactAdvertPathSummary])
async def list_repeater_advert_paths(
    limit_per_repeater: int = Query(default=10, ge=1, le=50),
) -> list[ContactAdvertPathSummary]:
    """List recent unique advert paths for all repeaters.

    Note: This endpoint now returns paths for all contacts (table was renamed).
    The route is kept for backward compatibility.
    """
    return await ContactAdvertPathRepository.get_recent_for_all_contacts(
        limit_per_contact=limit_per_repeater
    )


@router.get("/analytics", response_model=ContactAnalytics)
async def get_contact_analytics(
    public_key: str | None = Query(default=None),
    name: str | None = Query(default=None, min_length=1, max_length=200),
) -> ContactAnalytics:
    """Get unified contact analytics for either a keyed contact or a sender name."""
    if bool(public_key) == bool(name):
        raise HTTPException(status_code=400, detail="Specify exactly one of public_key or name")

    if public_key:
        contact = await _resolve_contact_or_404(public_key)
        return await _build_keyed_contact_analytics(contact)

    assert name is not None
    normalized_name = name.strip()
    if not normalized_name:
        raise HTTPException(status_code=400, detail="name is required")
    return await _build_name_only_contact_analytics(normalized_name)


@router.get("/radio-sightings")
async def list_radio_sightings() -> dict[str, list[ContactRadioSighting]]:
    """Every LoRa settings set each contact was heard on (migration _160), by public key."""
    return await ContactRadioSightingsRepository.get_all()


@router.get("/radio-profiles")
async def list_radio_profiles() -> dict[str, ContactRadioProfile]:
    """Saved per-contact radio settings (spec 4.6), by public key."""
    return await ContactRadioProfilesRepository.get_all()


@router.get("/{public_key}/radio-profile", response_model=ContactRadioProfile)
async def get_radio_profile(public_key: str) -> ContactRadioProfile:
    profile = await ContactRadioProfilesRepository.get(public_key)
    if profile is None:
        raise HTTPException(status_code=404, detail="No saved radio settings for this contact")
    return profile


@router.put("/{public_key}/radio-profile", response_model=ContactRadioProfile)
async def put_radio_profile(
    public_key: str, request: ContactRadioProfileRequest
) -> ContactRadioProfile:
    """Save radio settings for a contact; ``auto_switch`` switches before each DM."""
    from app.services.temp_radio import normalize_session_region

    profile = await ContactRadioProfilesRepository.upsert(
        public_key,
        radio=RadioStamp(**request.radio.model_dump()),
        region=normalize_session_region(request.region),
        duration_secs=request.duration_secs,
        auto_switch=request.auto_switch,
    )
    from app.websocket import broadcast_event

    broadcast_event(
        "contact_radio_profile",
        {"public_key": profile.public_key, "profile": profile.model_dump()},
    )
    return profile


@router.delete("/{public_key}/radio-profile")
async def delete_radio_profile(public_key: str) -> dict:
    from app.websocket import broadcast_event

    deleted = await ContactRadioProfilesRepository.delete(public_key)
    broadcast_event("contact_radio_profile", {"public_key": public_key.lower(), "profile": None})
    return {"deleted": deleted}


@router.post("/{public_key}/radio-profile/switch", response_model=TempRadioState)
async def switch_to_radio_profile(public_key: str) -> TempRadioState:
    """Switch the companion to this contact's saved settings (a temporary session)."""
    from app.services.radio_commands import RadioCommandRejectedError, RadioRepeatFrequencyError
    from app.services.temp_radio import (
        TempRadioUnavailableError,
        TempRadioUnsupportedError,
        start_for_contact,
    )

    try:
        return await start_for_contact(public_key)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except TempRadioUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (RadioRepeatFrequencyError, TempRadioUnsupportedError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except RadioCommandRejectedError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/radio-residency", response_model=list[ContactRadioResidency])
async def list_radio_residency() -> list[ContactRadioResidency]:
    """List the contacts currently selected to occupy the radio, with reasons.

    Derived on demand from the same selection logic the sync uses, so it cannot
    drift from what a sync would actually load. Read-only; no stored flag.
    """
    from app.radio_sync import get_radio_residency

    return [
        ContactRadioResidency(public_key=contact.public_key, reason=reason)
        for contact, reason in await get_radio_residency()
    ]


@router.post("", response_model=Contact)
async def create_contact(
    request: CreateContactRequest, background_tasks: BackgroundTasks
) -> Contact:
    """Create a new contact in the database.

    If the contact already exists, updates the name and the manual location
    (each only if provided).
    If try_historical is True, attempts to decrypt historical DM packets.
    """
    # Validate hex format
    try:
        bytes.fromhex(request.public_key)
    except ValueError as e:
        raise HTTPException(status_code=400, detail="Invalid public key: must be valid hex") from e

    # Check if contact already exists
    existing = await ContactRepository.get_by_key(request.public_key)
    if existing:
        # Update name if provided and record name history
        if request.name:
            await ContactRepository.upsert(existing.to_upsert(name=request.name))
            refreshed = await ContactRepository.get_by_key(request.public_key)
            if refreshed is not None:
                existing = refreshed
            await record_contact_name_and_reconcile(
                public_key=request.public_key,
                contact_name=request.name,
                timestamp=int(time.time()),
                log=logger,
            )

        if request.manual_lat is not None:
            await ContactRepository.set_annotations(
                request.public_key,
                {"manual_lat": request.manual_lat, "manual_lon": request.manual_lon},
            )
            existing = await ContactRepository.get_by_key(request.public_key) or existing

        promoted_keys = await promote_prefix_contacts_for_contact(
            public_key=request.public_key,
            log=logger,
        )
        if promoted_keys:
            refreshed = await ContactRepository.get_by_key(request.public_key)
            if refreshed is not None:
                existing = refreshed
                await _broadcast_contact_resolution(promoted_keys, existing)

        # Trigger historical decryption if requested (even for existing contacts)
        if request.try_historical:
            await start_historical_dm_decryption(
                background_tasks, request.public_key, request.name or existing.name
            )

        await _broadcast_contact_update(existing)
        return existing

    # Create new contact
    lower_key = request.public_key.lower()
    contact_upsert = ContactUpsert(
        public_key=lower_key,
        name=request.name,
        type=request.type,
        on_radio=False,
        manual_lat=request.manual_lat,
        manual_lon=request.manual_lon,
    )
    await ContactRepository.upsert(contact_upsert)
    stored = await finish_new_contact(lower_key)

    # Trigger historical decryption if requested
    if request.try_historical:
        await start_historical_dm_decryption(background_tasks, lower_key, request.name)
    return stored


async def finish_new_contact(lower_key: str) -> Contact:
    """What follows once a contact made by hand is stored: join it with its prefix
    contacts, note its name, and tell the browsers and integrations."""
    logger.info("Created contact %s", lower_key[:12])
    created = await ContactRepository.get_by_key(lower_key)
    promoted_keys = await promote_prefix_contacts_for_contact(
        public_key=lower_key,
        log=logger,
    )

    await record_contact_name_and_reconcile(
        public_key=lower_key,
        contact_name=created.name if created else None,
        timestamp=int(time.time()),
        log=logger,
    )

    stored = await ContactRepository.get_by_key(lower_key)
    if stored is None:
        raise HTTPException(status_code=500, detail="Contact was created but could not be reloaded")
    await _broadcast_contact_update(stored)
    await _broadcast_contact_resolution(promoted_keys, stored)
    return stored


@router.post("/import-uri", response_model=Contact)
async def import_contact_uri(request: ContactUriImportRequest) -> Contact:
    """Import a contact from a meshcore:// link (CMD_IMPORT_CONTACT).

    The link is validated (hex, ADVERT packet, Ed25519 signature) before the
    radio sees it. The firmware loops the advert back as if it had been heard
    and ignores the forwarding decision, so nothing is transmitted. A new
    contact is also stored in the app; an existing one is left as it is.
    """
    try:
        card = parse_contact_uri(request.uri)
    except ContactUriError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    radio_manager.require_connected()
    async with radio_manager.radio_operation("import_contact_uri") as mc:
        result = await mc.commands.import_contact(card.raw)
    if result is None or result.type == EventType.ERROR:
        detail = result.payload if result is not None else "no response"
        raise HTTPException(status_code=422, detail=f"Radio rejected the contact: {detail}")

    public_key = card.public_key
    promoted_keys: list[str] = []
    existing = await ContactRepository.get_by_key(public_key)
    if existing is None:
        # Not heard on RF, so no last_advert/last_seen: the card only seeds the contact.
        await ContactRepository.upsert(
            ContactUpsert(
                public_key=public_key,
                name=card.advert.name,
                type=card.advert.device_role,
                lat=card.advert.lat,
                lon=card.advert.lon,
            )
        )
        logger.info("Imported contact %s from link", public_key[:12])
        promoted_keys = await promote_prefix_contacts_for_contact(
            public_key=public_key,
            log=logger,
        )
        await record_contact_name_and_reconcile(
            public_key=public_key,
            contact_name=card.advert.name,
            timestamp=int(time.time()),
            log=logger,
        )
        await record_contact_location(
            public_key=public_key,
            lat=card.advert.lat,
            lon=card.advert.lon,
            timestamp=int(time.time()),
        )

    stored = await ContactRepository.get_by_key(public_key)
    if stored is None:
        raise HTTPException(status_code=500, detail="Contact was imported but could not be loaded")
    await _broadcast_contact_update(stored)
    if promoted_keys:
        await _broadcast_contact_resolution(promoted_keys, stored)
    return stored


@router.get("/{public_key}/contact-uri", response_model=ContactUriResponse)
async def get_contact_uri(public_key: str) -> ContactUriResponse:
    """Return a contact's meshcore:// link (CMD_EXPORT_CONTACT with its key).

    The radio returns the last advert it stored for that contact, so this only
    works for contacts the radio has heard or imported. Nothing is transmitted.
    """
    contact = await _resolve_contact_or_404(public_key)
    radio_manager.require_connected()
    async with radio_manager.radio_operation("export_contact_uri") as mc:
        result = await mc.commands.export_contact(contact.public_key)
    if result is None or result.type == EventType.ERROR:
        raise HTTPException(
            status_code=404,
            detail="The radio has no stored advert for this contact",
        )
    try:
        card = card_from_export_result(result)
    except ContactUriError as exc:
        raise HTTPException(status_code=502, detail=f"Radio export failed: {exc}") from exc
    if card.public_key != contact.public_key.lower():
        raise HTTPException(status_code=502, detail="Radio returned another node's advert")
    return ContactUriResponse(uri=format_contact_uri(card.raw), public_key=card.public_key)


@router.post("/{public_key}/mark-read")
async def mark_contact_read(public_key: str, message_id: int | None = None) -> dict:
    """Mark a contact conversation as read.

    Without ``message_id`` everything received so far counts as read. With it,
    the read state advances through that message only (never backwards).
    """
    contact = await _resolve_contact_or_404(public_key)

    updated = await ContactRepository.update_last_read_at(contact.public_key, message_id=message_id)
    if not updated:
        if message_id is not None:
            raise HTTPException(status_code=400, detail="Invalid message read boundary")
        raise HTTPException(status_code=500, detail="Failed to update read state")

    await broadcast_conversation_read_state("contact", contact.public_key)
    return {"status": "ok", "public_key": contact.public_key}


@router.post("/{public_key}/mark-unread")
async def mark_contact_unread(public_key: str, body: MarkUnreadRequest) -> dict:
    """Mark a contact conversation as unread from a given message onward.

    Sets last_read_at to just before the message's received_at, so that
    message and every incoming message after it count as unread again.
    """
    contact = await _resolve_contact_or_404(public_key)

    message = await MessageRepository.get_by_id(body.message_id)
    if (
        not message
        or message.type != "PRIV"
        or message.conversation_key.lower() != contact.public_key.lower()
    ):
        raise HTTPException(status_code=404, detail="Message not found in this conversation")
    if message.outgoing:
        raise HTTPException(status_code=400, detail="Cannot mark an outgoing message as unread")

    timestamp = message.received_at - 1
    updated = await ContactRepository.update_last_read_at(contact.public_key, timestamp)
    if not updated:
        raise HTTPException(status_code=500, detail="Failed to update read state")

    await broadcast_conversation_read_state("contact", contact.public_key)

    return {
        "status": "ok",
        "public_key": contact.public_key,
        "message_id": message.id,
        "last_read_at": timestamp,
    }


DeleteScope = Literal["contact", "all"]


class BulkDeleteRequest(BaseModel):
    public_keys: list[str] = Field(description="Public keys to delete")
    scope: DeleteScope = Field(
        default="contact",
        description="'contact' removes the contact row only; 'all' also removes its history",
    )
    messages: bool = Field(
        default=False, description="Also delete its DMs and channel posts (needs scope 'all')"
    )


def _check_delete_options(scope: DeleteScope, messages: bool) -> None:
    if messages and scope != "all":
        raise HTTPException(status_code=422, detail="messages=true needs scope=all")


async def _delete_contact_rows(public_key: str, scope: DeleteScope, messages: bool) -> None:
    """Remove a contact from the database and tell the clients."""
    from app.websocket import broadcast_event

    if scope == "all":
        await ContactRepository.purge(public_key, include_messages=messages)
    else:
        await ContactRepository.delete(public_key)
    payload: dict = {"public_key": public_key}
    if messages:
        payload["messages_deleted"] = True
    broadcast_event("contact_deleted", payload)


def _radio_contact_removal_error(result) -> str | None:
    """Return why the radio did not remove a contact, or None when it did."""
    if result is None:
        return "No response from radio"
    if result.type == EventType.ERROR:
        return f"Radio rejected removal: {result.payload}"
    return None


# Reported to the client when a removal raised. The exception text itself goes
# to the log only: it can carry local details such as a device path.
_RADIO_REMOVAL_FAILED = "Radio removal failed"


@router.post("/bulk-delete")
async def bulk_delete_contacts(request: BulkDeleteRequest) -> dict:
    """Delete multiple contacts from the database (and radio if present)."""
    _check_delete_options(request.scope, request.messages)
    normalized_keys = list(dict.fromkeys(key.lower() for key in request.public_keys))

    # Resolve all contacts first
    contacts_to_delete: list[Contact] = []
    for key in normalized_keys:
        contact = await ContactRepository.get_by_key(key)
        if contact:
            contacts_to_delete.append(contact)

    radio_deleted = 0
    radio_failures: list[dict[str, str]] = []
    radio_processed: set[str] = set()

    # Remove from radio in a single locked operation (blocks until radio is free)
    if radio_manager.is_connected and contacts_to_delete:
        try:
            async with radio_manager.radio_operation("bulk_delete_contacts_from_radio") as mc:
                for contact in contacts_to_delete:
                    try:
                        radio_contact = mc.get_contact_by_key_prefix(contact.public_key[:12])
                        if not radio_contact:
                            continue
                        result = await mc.commands.remove_contact(radio_contact)
                        error = _radio_contact_removal_error(result)
                        if error:
                            radio_failures.append(
                                {"public_key": contact.public_key, "error": error}
                            )
                        else:
                            radio_deleted += 1
                    except Exception as exc:
                        logger.warning(
                            "Radio removal failed for contact %s: %s",
                            contact.public_key[:12],
                            exc,
                        )
                        radio_failures.append(
                            {"public_key": contact.public_key, "error": _RADIO_REMOVAL_FAILED}
                        )
                    finally:
                        radio_processed.add(contact.public_key)
        except Exception as e:
            logger.warning("Radio removal during bulk delete failed: %s", e)
            for contact in contacts_to_delete:
                if contact.public_key not in radio_processed:
                    radio_failures.append(
                        {"public_key": contact.public_key, "error": _RADIO_REMOVAL_FAILED}
                    )

    # Delete from database and broadcast events
    deleted = 0
    for contact in contacts_to_delete:
        await _delete_contact_rows(contact.public_key, request.scope, request.messages)
        deleted += 1

    logger.info("Bulk deleted %d/%d unique contacts", deleted, len(normalized_keys))
    return {
        "deleted": deleted,
        "radio_deleted": radio_deleted,
        "radio_failed": len(radio_failures),
        "radio_failures": radio_failures,
        "scope": request.scope,
        "messages_deleted": request.messages,
    }


_CONTACT_NOT_FOUND = "Contact not found"


async def _load_favorites_to_radio(public_keys: list[str]) -> None:
    """Load newly favorited contacts onto the radio, one at a time.

    A local radio-list change (add contact), the same one the single favorite
    toggle makes. Nothing is transmitted.
    """
    from app.radio_sync import ensure_contact_on_radio

    for key in public_keys:
        try:
            await ensure_contact_on_radio(key, force=True)
        except Exception as exc:
            logger.warning("Loading favorite %s onto the radio failed: %s", key[:12], exc)


@router.post("/bulk-favorite", response_model=ContactBulkResult)
async def bulk_set_favorite(request: ContactBulkFavoriteRequest) -> ContactBulkResult:
    """Set (not toggle) the favorite flag on many contacts.

    Database first. Like ``POST /settings/favorites/toggle``, contacts that
    become favorites are then loaded onto the radio in the background;
    clearing the flag never removes a contact from the radio. No WebSocket
    event per contact: the caller refetches the list (the single toggle sends
    none either).
    """
    result = ContactBulkResult()
    newly_favorited: list[str] = []
    for key in dict.fromkeys(k.lower() for k in request.public_keys):
        contact = await ContactRepository.get_by_key(key)
        if contact is None:
            result.failed.append(ContactBulkFailure(public_key=key, error=_CONTACT_NOT_FOUND))
            continue
        if contact.favorite != request.favorite:
            await ContactRepository.set_favorite(key, request.favorite)
            if request.favorite:
                newly_favorited.append(key)
        result.updated.append(key)
    if newly_favorited:
        run_in_background(_load_favorites_to_radio(newly_favorited))
    from app.services.spam_guard import spam_guard

    await spam_guard.contact_marked()
    logger.info(
        "Bulk favorite=%s: %d updated, %d failed",
        request.favorite,
        len(result.updated),
        len(result.failed),
    )
    return result


@router.post("/bulk-radio-policy", response_model=ContactBulkResult)
async def bulk_set_radio_policy(request: ContactBulkRadioPolicyRequest) -> ContactBulkResult:
    """Set the radio residency policy on many contacts.

    Persistence only, like ``POST /{public_key}/radio-policy``: the radio-sync
    selection applies it on its own schedule. No WebSocket event per contact;
    the caller refetches the list.
    """
    result = ContactBulkResult()
    for key in dict.fromkeys(k.lower() for k in request.public_keys):
        contact = await ContactRepository.get_by_key(key)
        if contact is None:
            result.failed.append(ContactBulkFailure(public_key=key, error=_CONTACT_NOT_FOUND))
            continue
        if contact.radio_policy != request.policy:
            await ContactRepository.set_radio_policy(key, request.policy)
        result.updated.append(key)
    logger.info(
        "Bulk radio policy %s: %d updated, %d failed",
        request.policy,
        len(result.updated),
        len(result.failed),
    )
    return result


@router.post("/bulk-contact-uris", response_model=ContactUriBatchResponse)
async def get_bulk_contact_uris(request: ContactUriBatchRequest) -> ContactUriBatchResponse:
    """Build meshcore:// links for several contacts from stored raw adverts.

    Unlike ``GET /{public_key}/contact-uri``, this never talks to the radio: it
    looks up the most recently retained advert transmission per key
    (``advert_events`` joined to ``raw_packets``) and validates it the same way
    an imported link is validated (hex, ADVERT packet, Ed25519 signature). A
    key is left out of the response when no raw advert is stored for it (never
    heard, or pruned by retention) rather than causing an error, so callers
    (for example a GPX export of many nodes at once) can simply omit the link
    for those.
    """
    raw_by_key = await AdvertEventRepository.latest_raw_adverts(request.public_keys)
    links: dict[str, str] = {}
    for key, raw in raw_by_key.items():
        try:
            card = parse_contact_uri(format_contact_uri(raw))
        except ContactUriError:
            continue
        if card.public_key != key:
            continue
        links[key] = format_contact_uri(card.raw)
    return ContactUriBatchResponse(links=links)


@router.delete("/{public_key}")
async def delete_contact(
    public_key: str,
    # Annotated defaults (not ``= Query(...)``): the companion bridge calls this
    # function directly and must get the plain defaults.
    scope: Annotated[
        DeleteScope,
        Query(description="'contact' removes the contact row only; 'all' also removes its history"),
    ] = "contact",
    messages: Annotated[
        bool, Query(description="Also delete its DMs and channel posts (needs scope 'all')")
    ] = False,
) -> dict:
    """Delete a contact from the database (and radio if present)."""
    _check_delete_options(scope, messages)
    contact = await _resolve_contact_or_404(public_key)

    # None = the radio was not asked (disconnected, or the contact is not on it).
    radio_deleted: bool | None = None
    radio_error: str | None = None

    # Remove from radio if connected and contact is on radio
    if radio_manager.is_connected:
        async with radio_manager.radio_operation("delete_contact_from_radio") as mc:
            radio_contact = mc.get_contact_by_key_prefix(contact.public_key[:12])
            if radio_contact:
                logger.info(
                    "Removing contact %s from radio before deletion", contact.public_key[:12]
                )
                result = await mc.commands.remove_contact(radio_contact)
                radio_error = _radio_contact_removal_error(result)
                radio_deleted = radio_error is None
                if radio_error:
                    logger.warning(
                        "Radio did not remove contact %s: %s",
                        contact.public_key[:12],
                        radio_error,
                    )

    # Delete from database
    await _delete_contact_rows(contact.public_key, scope, messages)
    logger.info("Deleted contact %s (scope=%s)", contact.public_key[:12], scope)

    return {
        "status": "partial" if radio_error else "ok",
        "database_deleted": True,
        "radio_deleted": radio_deleted,
        "radio_error": radio_error,
        "scope": scope,
        "messages_deleted": messages,
    }


@router.post("/{public_key}/trace", response_model=TraceResponse)
async def request_trace(public_key: str) -> TraceResponse:
    """Send a single-hop trace to a contact and wait for the result.

    The trace path contains the contact's 4-byte pubkey hash as the sole hop
    (no intermediate repeaters). This uses TRACE's dedicated width flags rather
    than the radio's normal path_hash_mode setting.
    """
    radio_manager.require_connected()

    contact = await _resolve_contact_or_404(public_key)
    _reject_meshcomod_command_contact(contact)

    tag = random.randint(1, 0xFFFFFFFF)
    # Use a 4-byte contact hash for low-collision direct trace targeting.
    contact_hash = contact.public_key[: TRACE_HASH_BYTES * 2]

    # Trace does not need auto-fetch suspension: response arrives as TRACE_DATA
    # from the reader loop, not via get_msg().
    async with radio_manager.radio_operation("request_trace", pause_polling=True) as mc:
        # Ensure contact is on radio so the trace can reach them
        await _ensure_on_radio(mc, contact)

        logger.info(
            "Sending trace to %s (tag=%d, hash=%s)", contact.public_key[:12], tag, contact_hash
        )
        result = await mc.commands.send_trace(
            path=contact_hash,
            tag=tag,
            flags=TRACE_FLAGS_4BYTE,
        )

        if result.type == EventType.ERROR:
            raise HTTPException(status_code=422, detail=f"Failed to send trace: {result.payload}")

        # Wait for the matching TRACE_DATA event
        event = await mc.wait_for_event(
            EventType.TRACE_DATA,
            attribute_filters={"tag": tag},
            timeout=15,
        )
        self_info = mc.self_info

    if event is None:
        raise HTTPException(status_code=422, detail="No trace response heard")

    trace = event.payload
    path = trace.get("path", [])
    path_len = trace.get("path_len", 0)

    # remote_snr: first entry in path (what the target heard us at)
    remote_snr = path[0]["snr"] if path else None
    # local_snr: last entry in path (what we heard them at on the bounce-back)
    local_snr = path[-1]["snr"] if path else None

    logger.info(
        "Trace result for %s: path_len=%d, remote_snr=%s, local_snr=%s",
        contact.public_key[:12],
        path_len,
        remote_snr,
        local_snr,
    )

    # One entry per hop plus the bounce back to this radio.
    if len(path) >= 2:
        await store_completed_trace(
            "direct",
            self_info,
            TRACE_HASH_BYTES,
            [
                TraceHop(
                    public_key=contact.public_key,
                    hash=contact_hash,
                    name=contact.name,
                    snr=remote_snr,
                )
            ],
            local_snr,
        )

    return TraceResponse(remote_snr=remote_snr, local_snr=local_snr, path_len=path_len)


@router.post("/{public_key}/path-discovery", response_model=PathDiscoveryResponse)
async def request_path_discovery(public_key: str) -> PathDiscoveryResponse:
    """Discover the current forward and return paths to a known contact."""
    radio_manager.require_connected()

    contact = await _resolve_contact_or_404(public_key)
    _reject_meshcomod_command_contact(contact)
    pubkey_prefix = contact.public_key[:12]

    async with radio_manager.radio_operation("request_path_discovery", pause_polling=True) as mc:
        await _ensure_on_radio(mc, contact)

        response_task = asyncio.create_task(
            mc.wait_for_event(
                EventType.PATH_RESPONSE,
                attribute_filters={"pubkey_pre": pubkey_prefix},
                timeout=contact_timeout_seconds(contact, flood_timeout=15.0),
            )
        )
        try:
            result = await mc.commands.send_path_discovery(contact.public_key)
            if result.type == EventType.ERROR:
                raise HTTPException(
                    status_code=422,
                    detail=f"Failed to send path discovery: {result.payload}",
                )

            event = await response_task
        finally:
            if not response_task.done():
                response_task.cancel()
            with suppress(asyncio.CancelledError):
                await response_task

        if event is None:
            raise HTTPException(status_code=422, detail="No path discovery response heard")

        payload = event.payload
        forward_path = str(payload.get("out_path") or "")
        forward_len = int(payload.get("out_path_len") or 0)
        forward_mode = _path_hash_mode_from_hop_width(payload.get("out_path_hash_len"))
        return_path = str(payload.get("in_path") or "")
        return_len = int(payload.get("in_path_len") or 0)
        return_mode = _path_hash_mode_from_hop_width(payload.get("in_path_hash_len"))

        await ContactRepository.update_direct_path(
            contact.public_key,
            forward_path,
            forward_len,
            forward_mode,
            source="discovery",
        )
        refreshed_contact = await _resolve_contact_or_404(contact.public_key)

        try:
            sync_result = await mc.commands.add_contact(refreshed_contact.to_radio_dict())
            if sync_result is not None and sync_result.type == EventType.ERROR:
                logger.warning(
                    "Failed to sync discovered path back to radio for %s: %s",
                    refreshed_contact.public_key[:12],
                    sync_result.payload,
                )
        except Exception:
            logger.warning(
                "Failed to sync discovered path back to radio for %s",
                refreshed_contact.public_key[:12],
                exc_info=True,
            )

    await _broadcast_contact_update(refreshed_contact)

    return PathDiscoveryResponse(
        contact=refreshed_contact,
        forward_path=PathDiscoveryRoute(
            path=forward_path,
            path_len=forward_len,
            path_hash_mode=forward_mode,
        ),
        return_path=PathDiscoveryRoute(
            path=return_path,
            path_len=return_len,
            path_hash_mode=return_mode,
        ),
    )


@router.post("/{public_key}/flood-scope-override", response_model=Contact)
async def set_contact_flood_scope_override(
    public_key: str, request: ContactFloodScopeOverrideRequest
) -> Contact:
    """Set or clear a per-contact flood-scope override for direct messages."""
    contact = await _resolve_contact_or_404(public_key)

    override = parse_override_input(request.flood_scope_override)
    updated = await ContactRepository.update_flood_scope_override(contact.public_key, override)
    if not updated:
        raise HTTPException(status_code=500, detail="Failed to update flood-scope override")

    refreshed = await ContactRepository.get_by_key(contact.public_key)
    if refreshed is None:
        raise HTTPException(status_code=500, detail="Contact disappeared after update")

    await _broadcast_contact_update(refreshed)
    return refreshed


@router.post("/{public_key}/routing-override")
async def set_contact_routing_override(
    public_key: str, request: ContactRoutingOverrideRequest
) -> dict:
    """Set, force, or clear an explicit routing override for a contact."""
    contact = await _resolve_contact_or_404(public_key)
    _reject_meshcomod_command_contact(contact)

    route_text = request.route.strip()
    if route_text == "":
        await ContactRepository.clear_routing_override(contact.public_key)
        logger.info(
            "Cleared routing override for %s",
            contact.public_key[:12],
        )
    elif route_text == "-1":
        await ContactRepository.set_routing_override(contact.public_key, "", -1, -1)
        logger.info("Set forced flood routing override for %s", contact.public_key[:12])
    elif route_text == "0":
        await ContactRepository.set_routing_override(contact.public_key, "", 0, 0)
        logger.info("Set forced direct routing override for %s", contact.public_key[:12])
    else:
        try:
            path_hex, path_len, hash_mode = parse_explicit_hop_route(route_text)
        except ValueError as err:
            raise HTTPException(status_code=400, detail=str(err)) from err

        await ContactRepository.set_routing_override(
            contact.public_key,
            path_hex,
            path_len,
            hash_mode,
        )
        logger.info(
            "Set explicit routing override for %s: %d hop(s), %d-byte IDs",
            contact.public_key[:12],
            path_len,
            hash_mode + 1,
        )

    updated_contact = await ContactRepository.get_by_key(contact.public_key)
    if updated_contact:
        await _best_effort_push_contact_to_radio(updated_contact, "set_routing_override_on_radio")
        await _broadcast_contact_update(updated_contact)

    return {"status": "ok", "public_key": contact.public_key}


@router.post("/{public_key}/keep-route", response_model=Contact)
async def set_contact_keep_route(public_key: str, request: ContactKeepRouteRequest) -> Contact:
    """Keep the routing override: write it back when the radio replaced it."""
    contact = await _resolve_contact_or_404(public_key)
    _reject_meshcomod_command_contact(contact)
    if request.keep and not contact.has_route_override():
        raise HTTPException(status_code=409, detail="Set a routing override first")

    await ContactRepository.set_route_keep(contact.public_key, request.keep)
    if request.keep:
        kept_route.request_check(contact.public_key)

    updated = await _resolve_contact_or_404(contact.public_key)
    await _broadcast_contact_update(updated)
    return updated


@router.post("/{public_key}/advert-clock/reset", response_model=Contact)
async def reset_contact_advert_clock(public_key: str) -> Contact:
    """Forget the time of the newest advert taken from this contact.

    An advert only counts when its own time is newer than the last one taken.
    A node whose clock was set back is therefore left out until its clock
    passes the stored time. After this call the next advert is taken whatever
    its time. Changes the app's database only; nothing is sent.
    """
    contact = await _resolve_contact_or_404(public_key)
    await ContactRepository.clear_advert_clock(contact.public_key)
    logger.info("Reset the advert clock for %s", contact.public_key[:12])
    updated = await _resolve_contact_or_404(contact.public_key)
    await _broadcast_contact_update(updated)
    return updated


@router.post("/{public_key}/forget-route", response_model=Contact)
async def forget_contact_route(public_key: str) -> Contact:
    """Clear the route on the radio and in the app, so the next send floods once.

    Needs the radio: a route left on it would be read back into the app at the
    next contact sync.
    """
    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _reject_meshcomod_command_contact(contact)

    async with radio_manager.radio_operation("forget_contact_route") as mc:
        result = await mc.commands.reset_path(contact.public_key)
        if result is None:
            raise HTTPException(status_code=504, detail="No response from the radio")
        # Not in the radio's contact table: it has no route to clear.
        if (
            result.type == EventType.ERROR
            and (result.payload or {}).get("error_code") != RADIO_ERR_NOT_FOUND
        ):
            raise HTTPException(
                status_code=422, detail=f"Failed to reset the route: {result.payload}"
            )
        await ContactRepository.forget_route(contact.public_key)
    logger.info("Forgot the route for %s", contact.public_key[:12])

    updated = await _resolve_contact_or_404(contact.public_key)
    await _broadcast_contact_update(updated)
    return updated


@router.get("/{public_key}/route-suggestions", response_model=ContactRouteSuggestions)
async def get_contact_route_suggestions(
    public_key: str,
    validate: bool = Query(
        default=False,
        description="Also check the routes against the analyzer (sends the key and hops to it)",
    ),
) -> ContactRouteSuggestions:
    """Routes for direct messages to a contact, from paths it was heard on (suggest only)."""
    contact = await _resolve_contact_or_404(public_key)
    settings = await AppSettingsRepository.get()

    advert_paths = await ContactAdvertPathRepository.get_recent_for_contact(
        contact.public_key, limit=settings.advert_paths_per_contact
    )
    heard = [
        HeardPath(p.path, p.path_len, p.last_seen, p.heard_count, "advert") for p in advert_paths
    ]
    for dm_path in await MessageRepository.get_incoming_dm_paths(contact.public_key):
        # A direct-routed DM also arrives with an empty path, so 0 hops proves nothing.
        if dm_path.path_len:
            heard.append(HeardPath(dm_path.path, dm_path.path_len, dm_path.received_at, 1, "dm"))

    suggestions = suggest_routes(
        heard,
        await ContactPathOutcomeRepository.get_for_contact(contact.public_key),
        contact.effective_route,
    )
    result = ContactRouteSuggestions(
        public_key=contact.public_key,
        suggestions=suggestions,
        analyzer_url=analyzer_base_url(settings.analyzer_url),
    )
    if validate and suggestions:
        try:
            verdicts = await validate_suggestions(
                result.analyzer_url, contact.public_key, suggestions
            )
        except AnalyzerCheckError as err:
            result.validation_error = str(err)
        else:
            for suggestion, verdict in zip(suggestions, verdicts, strict=True):
                suggestion.validation = verdict
            result.validated = True
    return result


@router.get("/{public_key}/location-history", response_model=list[ContactLocationHistory])
async def contact_location_history(public_key: str) -> list[ContactLocationHistory]:
    """Positions this contact has advertised, newest first (plan 14; read-only)."""
    contact = await _resolve_contact_or_404(public_key)
    return await ContactLocationHistoryRepository.get_history(contact.public_key)


@router.post("/{public_key}/resolve-name", response_model=ResolveNameResponse)
async def resolve_contact_name(
    public_key: str, force: bool = Query(default=False)
) -> ResolveNameResponse:
    """Resolve and apply a name for one unnamed full-key contact (plan 16 case (a)).

    ``force`` re-asks the opted-in analyzer sites even when a fresh cached
    answer exists.
    """
    contact = await _resolve_contact_or_404(public_key)
    return await _resolve_and_apply_name(contact, force=force)


def _own_radio_public_key() -> str | None:
    """The connected radio's own public key (lowercase hex), or None when unknown."""
    try:
        info = getattr(radio_manager.meshcore, "self_info", None)
    except Exception:
        return None
    if not isinstance(info, dict):
        return None
    key = info.get("public_key")
    return str(key).lower() if isinstance(key, str) and key else None


@router.post("/{public_key}/annotations")
async def set_contact_annotations(public_key: str, request: ContactAnnotationsUpdate) -> dict:
    """Update user-editable annotations (local nickname, notes, owner info, owner
    pubkey, manual GPS, battery chemistry override, power source override, vessel
    type).

    Only fields explicitly present in the request body are changed; a field sent
    as ``null`` clears it. ``owner_key`` must reference an existing contact or be
    the connected radio's own public key (the sidebar "Owned" section lists the
    contacts owned by this radio).
    Clearing ``battery_chemistry`` (null) reverts the node to the global default
    in Settings.
    Clearing ``power_source`` (null) reverts the node to auto-detection from its
    name.
    ``vessel_type`` is never detected (TEAM beacons carry none); it only picks
    the icon of this contact's beacons on the map.
    """
    contact = await _resolve_contact_or_404(public_key)

    provided = request.model_dump(include=request.model_fields_set)

    if "nickname" in provided:
        # Blank clears it, so the advertised name shows again.
        provided["nickname"] = (provided["nickname"] or "").strip() or None

    if "owner_key" in provided:
        raw = provided["owner_key"]
        owner_key = (raw or "").strip().lower()
        if owner_key == "":
            provided["owner_key"] = None
        else:
            if len(owner_key) != 64 or not all(c in "0123456789abcdef" for c in owner_key):
                raise HTTPException(status_code=422, detail="owner_key must be 64-char hex")
            if (
                owner_key != _own_radio_public_key()
                and await ContactRepository.get_by_key(owner_key) is None
            ):
                raise HTTPException(
                    status_code=422,
                    detail="owner_key is not a known contact or this radio's key",
                )
            provided["owner_key"] = owner_key

    await ContactRepository.set_annotations(contact.public_key, provided)

    updated = await ContactRepository.get_by_key(contact.public_key)
    if updated:
        await _broadcast_contact_update(updated)

    return {"status": "ok", "public_key": contact.public_key}


@router.post("/{public_key}/radio-policy")
async def set_contact_radio_policy(public_key: str, request: ContactRadioPolicyRequest) -> dict:
    """Set a contact's radio residency policy (auto / pinned / excluded).

    Persistence only: the policy is honoured by the radio-sync selection, which
    reconciles on its own schedule. This endpoint does not force an immediate
    radio load or offload.
    """
    contact = await _resolve_contact_or_404(public_key)

    await ContactRepository.set_radio_policy(contact.public_key, request.policy)
    logger.info(
        "Set radio policy for %s: %s",
        contact.public_key[:12],
        request.policy,
    )

    updated_contact = await ContactRepository.get_by_key(contact.public_key)
    if updated_contact:
        await _broadcast_contact_update(updated_contact)

    return {
        "status": "ok",
        "public_key": contact.public_key,
        "radio_policy": request.policy,
    }


@router.post("/{public_key}/telemetry-permissions")
async def set_contact_telemetry_permissions(
    public_key: str, request: ContactTelemetryPermissionsRequest
) -> dict:
    """Set which telemetry this radio shares with a contact.

    The app value is authoritative: it is stored, pushed now when the contact
    is loaded on the radio, applied whenever the contact is loaded later, and
    re-applied when a radio contact snapshot shows different bits. A contact
    that is not on the radio is not added just for this.
    """
    contact = await _resolve_contact_or_404(public_key)
    _reject_meshcomod_command_contact(contact)
    perms = request.to_perms()
    await ContactRepository.set_telemetry_perms(contact.public_key, perms)

    applied_to_radio = False
    if radio_manager.is_connected:
        try:
            async with radio_manager.radio_operation("set_contact_telemetry_permissions") as mc:
                radio_contact = mc.get_contact_by_key_prefix(contact.public_key[:12])
                if radio_contact:
                    # Build on the radio's own flags so its favourite bit is untouched.
                    flags = apply_telemetry_perms(int(radio_contact.get("flags") or 0), perms)
                    result = await mc.commands.change_contact_flags(radio_contact, flags)
                    applied_to_radio = result is not None and result.type != EventType.ERROR
                    if applied_to_radio:
                        await ContactRepository.set_flags(contact.public_key, flags)
                    if not applied_to_radio:
                        logger.warning(
                            "Radio rejected telemetry permissions for %s: %s",
                            contact.public_key[:12],
                            result.payload if result is not None else None,
                        )
        except Exception:
            logger.warning(
                "Failed to push telemetry permissions to radio for %s",
                contact.public_key[:12],
                exc_info=True,
            )

    logger.info(
        "Set telemetry permissions for %s: 0x%02x (on radio now: %s)",
        contact.public_key[:12],
        perms,
        applied_to_radio,
    )
    updated = await ContactRepository.get_by_key(contact.public_key)
    if updated:
        await _broadcast_contact_update(updated)

    return {
        "status": "ok",
        "public_key": contact.public_key,
        "telemetry_perms": perms,
        "applied_to_radio": applied_to_radio,
    }


@router.post("/{public_key}/remote-cli")
async def set_contact_remote_cli(public_key: str, request: ContactRemoteCliRequest) -> dict:
    """Allow or forbid a contact to run commands on our radio (firmware 1.18+).

    Stored and pushed like the telemetry permissions: applied now when the
    contact is on the radio, and re-applied whenever a radio snapshot differs.
    """
    contact = await _resolve_contact_or_404(public_key)
    _reject_meshcomod_command_contact(contact)
    await ContactRepository.set_remote_cli(contact.public_key, request.enabled)

    applied_to_radio = False
    if radio_manager.is_connected:
        try:
            async with radio_manager.radio_operation("set_contact_remote_cli") as mc:
                radio_contact = mc.get_contact_by_key_prefix(contact.public_key[:12])
                if radio_contact:
                    flags = apply_remote_cli(int(radio_contact.get("flags") or 0), request.enabled)
                    result = await mc.commands.change_contact_flags(radio_contact, flags)
                    applied_to_radio = result is not None and result.type != EventType.ERROR
                    if applied_to_radio:
                        await ContactRepository.set_flags(contact.public_key, flags)
        except Exception:
            logger.warning(
                "Failed to push Remote CLI permission to radio for %s",
                contact.public_key[:12],
                exc_info=True,
            )

    logger.info(
        "Set Remote CLI permission for %s: %s (on radio now: %s)",
        contact.public_key[:12],
        request.enabled,
        applied_to_radio,
    )
    updated = await ContactRepository.get_by_key(contact.public_key)
    if updated:
        await _broadcast_contact_update(updated)
    return {
        "status": "ok",
        "public_key": contact.public_key,
        "remote_cli": request.enabled,
        "applied_to_radio": applied_to_radio,
    }


# ---------------------------------------------------------------------------
# On-demand contact telemetry (CayenneLPP)
# ---------------------------------------------------------------------------


@router.post("/{public_key}/telemetry", response_model=ContactTelemetryResponse)
async def request_contact_telemetry(public_key: str) -> ContactTelemetryResponse:
    """Fetch CayenneLPP telemetry from any contact (single attempt; 10 s plus 5 s per known hop).

    Persists the result in contact_telemetry_history and returns the latest
    sensor readings along with recent telemetry history.
    """
    from app.repository.contact_telemetry import ContactTelemetryRepository

    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _reject_meshcomod_command_contact(contact)

    async with radio_manager.radio_operation(
        "contact_telemetry", pause_polling=True, suspend_auto_fetch=True
    ) as mc:
        await _ensure_on_radio(mc, contact)
        telemetry = await mc.commands.req_telemetry_sync(
            contact.public_key,
            timeout=contact_timeout_seconds(contact, flood_timeout=10.0),
            min_timeout=5,
        )

    if telemetry is None:
        raise HTTPException(status_code=504, detail="No telemetry response from contact")

    sensors: list[LppSensor] = []
    for entry in telemetry:
        channel = entry.get("channel", 0)
        type_name = str(entry.get("type", "unknown"))
        value = entry.get("value", 0)
        sensors.append(LppSensor(channel=channel, type_name=type_name, value=value))

    fetched_at = int(time.time())

    # Persist snapshot
    data = {"lpp_sensors": [s.model_dump() for s in sensors]}
    await ContactTelemetryRepository.record(
        public_key=contact.public_key,
        timestamp=fetched_at,
        data=data,
    )

    # Dispatch to fanout modules (e.g. HA MQTT)
    from app.fanout.manager import fanout_manager

    run_in_background(
        fanout_manager.broadcast_telemetry(
            {
                "public_key": contact.public_key,
                "name": contact.name or contact.public_key[:12],
                "timestamp": fetched_at,
                **data,
            }
        )
    )

    # Fetch recent history (30 days)
    since = fetched_at - 30 * 86400
    rows = await ContactTelemetryRepository.get_history(contact.public_key, since)
    history = [TelemetryHistoryEntry(**row) for row in rows]

    return ContactTelemetryResponse(
        sensors=sensors,
        fetched_at=fetched_at,
        telemetry_history=history,
    )


async def _record_and_forward_lpp_telemetry(contact: Contact, sensors: list[LppSensor]) -> None:
    """Persist CayenneLPP sensors to contact telemetry history and forward them to
    fanout (e.g. MQTT). Telemetry only, never messages. Best-effort: never raises.

    Used by the room and repeater LPP-telemetry endpoints so telemetry received
    on those paths reaches the map overlay and MQTT like the tracked-interval and
    contact-telemetry paths already do.
    """
    from app.fanout.manager import fanout_manager
    from app.repository.contact_telemetry import ContactTelemetryRepository

    if not sensors:
        return
    fetched_at = int(time.time())
    data = {"lpp_sensors": [s.model_dump() for s in sensors]}
    try:
        await ContactTelemetryRepository.record(
            public_key=contact.public_key,
            timestamp=fetched_at,
            data=data,
        )
        run_in_background(
            fanout_manager.broadcast_telemetry(
                {
                    "public_key": contact.public_key,
                    "name": contact.name or contact.public_key[:12],
                    "timestamp": fetched_at,
                    **data,
                }
            )
        )
    except Exception as e:
        logger.warning("Failed to record/forward LPP telemetry: %s", e)


async def _record_and_forward_status_telemetry(contact: Contact, response) -> None:
    """Persist a repeater/room status snapshot to telemetry history and forward it
    to fanout (e.g. MQTT). Telemetry only, never messages. Best-effort: never raises.
    """
    from app.fanout.manager import fanout_manager
    from app.repository.repeater_telemetry import RepeaterTelemetryRepository

    now = int(time.time())
    status_dict = response.model_dump(exclude={"telemetry_history"})
    try:
        await RepeaterTelemetryRepository.record(
            public_key=contact.public_key,
            timestamp=now,
            data=status_dict,
        )
        run_in_background(
            fanout_manager.broadcast_telemetry(
                {
                    "public_key": contact.public_key,
                    "name": contact.name or contact.public_key[:12],
                    "timestamp": now,
                    **status_dict,
                }
            )
        )
    except Exception as e:
        logger.warning("Failed to record/forward status telemetry: %s", e)


def _extract_temperature(data: dict) -> float | None:
    """First scalar 'temperature' reading from a stored telemetry data blob's LPP sensors."""
    for entry in data.get("lpp_sensors") or []:
        if entry.get("type_name") == "temperature":
            value = entry.get("value")
            if isinstance(value, (int, float)):
                return float(value)
    return None


def _extract_voltage(data: dict) -> float | None:
    """First scalar 'voltage' reading from a stored telemetry data blob's LPP sensors.

    Contacts report battery voltage as an LPP 'voltage' sensor rather than the
    top-level 'battery_volts' field that repeaters use, so the map overlay's
    battery reading needs this fallback to surface known contact battery levels.
    """
    for entry in data.get("lpp_sensors") or []:
        if entry.get("type_name") == "voltage":
            value = entry.get("value")
            if isinstance(value, (int, float)):
                return float(value)
    return None


def _latest_battery_volts(data: dict) -> float | None:
    """Battery voltage from the top-level field, falling back to an LPP 'voltage' sensor."""
    value = data.get("battery_volts")
    if isinstance(value, (int, float)):
        return float(value)
    return _extract_voltage(data)


# (timestamp, value, source) of one candidate reading in get_latest_telemetry.
_TelemetryReading = tuple[int, float, TelemetrySource]


@router.get("/telemetry/latest", response_model=dict[str, LatestTelemetryEntry])
async def get_latest_telemetry() -> dict[str, LatestTelemetryEntry]:
    """Latest stored telemetry per node (read-only): battery + temperature at a glance.

    Merges the repeater and contact history tables and, for nodes marked
    ``use_as_telemetry``, their newest SNMP poll. Each field comes from the
    newest reading that has it, so a fresh SNMP battery does not hide an older
    LPP outside temperature. Used by the map telemetry overlay, the node popup
    and Fleet health.
    """
    from app.repository.contact_snmp import SnmpHistoryRepository
    from app.repository.contact_telemetry import ContactTelemetryRepository
    from app.repository.repeater_telemetry import RepeaterTelemetryRepository
    from app.services.snmp_telemetry import (
        SNMP_SOURCE,
        snmp_battery_volts,
        snmp_mcu_temperature,
    )

    rep = await RepeaterTelemetryRepository.get_latest_all()
    rep_battery = await RepeaterTelemetryRepository.get_latest_battery_all()
    rep_lpp = await RepeaterTelemetryRepository.get_latest_lpp_all()
    con = await ContactTelemetryRepository.get_latest_all()
    snmp = await SnmpHistoryRepository.get_latest_marked_all()

    battery: dict[str, list[_TelemetryReading]] = {}
    temperature: dict[str, list[_TelemetryReading]] = {}
    chip: dict[str, _TelemetryReading] = {}
    # Newest row per key regardless of fields, for a node that has rows but no values.
    newest_row: dict[str, tuple[int, TelemetrySource]] = {}

    def _add(
        bucket: dict[str, list[_TelemetryReading]], pk: str, reading: _TelemetryReading
    ) -> None:
        bucket.setdefault(pk, []).append(reading)

    def _note_row(pk: str, ts: int, source: TelemetrySource) -> None:
        if pk not in newest_row or ts > newest_row[pk][0]:
            newest_row[pk] = (ts, source)

    for pk, row in rep.items():
        source: TelemetrySource = "snmp" if row["data"].get("source") == SNMP_SOURCE else "repeater"
        _note_row(pk, row["timestamp"], source)
        volts = _latest_battery_volts(row["data"])
        if volts is not None:
            _add(battery, pk, (row["timestamp"], volts, source))
    # The newest row may carry no battery (an SNMP row from older firmware);
    # the newest row that does still counts.
    for pk, row in rep_battery.items():
        volts = _latest_battery_volts(row["data"])
        if volts is not None:
            source = "snmp" if row["data"].get("source") == SNMP_SOURCE else "repeater"
            _add(battery, pk, (row["timestamp"], volts, source))
    for pk, row in rep_lpp.items():
        temp = _extract_temperature(row["data"])
        if temp is not None:
            _add(temperature, pk, (row["timestamp"], temp, "repeater"))
    for pk, row in con.items():
        _note_row(pk, row["timestamp"], "contact")
        volts = _latest_battery_volts(row["data"])
        if volts is not None:
            _add(battery, pk, (row["timestamp"], volts, "contact"))
        temp = _extract_temperature(row["data"])
        if temp is not None:
            _add(temperature, pk, (row["timestamp"], temp, "contact"))
    for pk, row in snmp.items():
        volts = snmp_battery_volts(row["values"])
        if volts is not None:
            _add(battery, pk, (row["timestamp"], volts, "snmp"))
        mcu = snmp_mcu_temperature(row["values"])
        if mcu is not None:
            chip[pk] = (row["timestamp"], mcu, "snmp")

    out: dict[str, LatestTelemetryEntry] = {}
    for pk in set(battery) | set(temperature) | set(chip) | set(newest_row):
        best_battery = max(battery[pk], key=lambda r: r[0]) if pk in battery else None
        best_temp = max(temperature[pk], key=lambda r: r[0]) if pk in temperature else None
        best_chip = chip.get(pk)
        lead = best_battery or best_temp or best_chip
        timestamp, source = (lead[0], lead[2]) if lead else newest_row[pk]
        out[pk] = LatestTelemetryEntry(
            timestamp=timestamp,
            source=source,
            battery_volts=best_battery[1] if best_battery else None,
            temperature=best_temp[1] if best_temp else None,
            temperature_at=best_temp[0] if best_temp else None,
            mcu_temperature=best_chip[1] if best_chip else None,
            mcu_temperature_at=best_chip[0] if best_chip else None,
        )
    return out


@router.get("/{public_key}/telemetry-history", response_model=list[TelemetryHistoryEntry])
async def get_contact_telemetry_history(public_key: str) -> list[TelemetryHistoryEntry]:
    """Get stored telemetry history for a contact (read-only, no radio access)."""
    from app.repository.contact_telemetry import ContactTelemetryRepository

    contact = await _resolve_contact_or_404(public_key)
    since = int(time.time()) - 30 * 86400
    rows = await ContactTelemetryRepository.get_history(contact.public_key, since)
    return [TelemetryHistoryEntry(**row) for row in rows]
