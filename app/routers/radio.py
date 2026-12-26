import asyncio
import logging
import random
import time
from contextlib import suppress
from typing import Literal, TypeAlias

import httpx
from fastapi import APIRouter, HTTPException
from meshcore import EventType
from pydantic import BaseModel, Field

from app import radio_stamp
from app.contact_uri import ContactUriError, card_from_export_result, format_contact_uri
from app.event_handlers import track_pending_ack
from app.log_redaction import cli_command_label
from app.meshcomod_contact import MESHCOMOD_COMMAND_CONTACT_KEY
from app.models import (
    CONTACT_TYPE_CLIENT,
    CONTACT_TYPE_REPEATER,
    ChannelPutBackResult,
    Contact,
    ContactUpsert,
    ContactUriResponse,
    RadioContactOccupancy,
    RadioDiscoveryRequest,
    RadioDiscoveryResponse,
    RadioDiscoveryResult,
    RadioPresetsStore,
    RadioRegionDiscoveryRepeater,
    RadioRegionDiscoveryRequest,
    RadioRegionDiscoveryResponse,
    RadioScanList,
    RadioScanListRequest,
    RadioScanState,
    RadioStamp,
    RadioTraceHopRequest,
    RadioTraceNode,
    RadioTraceRequest,
    RadioTraceResponse,
    RepeaterRegionEntry,
    TempRadioStartRequest,
    TempRadioState,
)
from app.radio_sync import send_advertisement as do_send_advertisement
from app.radio_sync import sync_radio_time
from app.repository import AppSettingsRepository, ContactRepository
from app.repository.radio_scan_lists import RadioScanListsRepository
from app.repository.rx_bad_frames import RxBadFrameRepository
from app.routers.repeaters import request_anon_region_names, store_declared_regions
from app.routers.server_control import _monotonic
from app.services.companion_cli import (
    CompanionCliError,
    radio_cli_supported,
    routes_to_meshcomod_contact,
    run_local_cli,
    run_meshcomod_contact_command,
)
from app.services.contact_reconciliation import (
    promote_prefix_contacts_for_contact,
    reconcile_contact_messages,
)
from app.services.full_capture import enable_full_capture
from app.services.meshcomod import (
    apply_gps_update,
    apply_meshcomod_update,
    is_meshcomod,
    read_gps_settings,
    read_meshcomod_settings,
)
from app.services.message_send import send_direct_message_to_contact
from app.services.radio_commands import (
    KeystoreRefreshError,
    PathHashModeUnsupportedError,
    RadioCommandRejectedError,
    RadioRepeatFrequencyError,
    apply_radio_config_update,
    import_private_key_and_refresh_keystore,
)
from app.services.radio_presets import OFFICIAL_PRESETS_URL, fetch_official_presets
from app.services.radio_runtime import radio_runtime as radio_manager
from app.services.temp_radio import (
    TempRadioConflictError,
    TempRadioUnavailableError,
    TempRadioUnsupportedError,
    radio_change_ends_session,
    temp_radio,
)
from app.services.trace_records import store_completed_trace
from app.trace_scores import TraceHop
from app.websocket import broadcast_error, broadcast_event, broadcast_health

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/radio", tags=["radio"])

AdvertLocationSource = Literal["off", "current"]
RadioAdvertMode = Literal["flood", "zero_hop"]
DiscoveryNodeType: TypeAlias = Literal["repeater", "sensor"]
DISCOVERY_WINDOW_SECONDS = 8.0
_DISCOVERY_TARGET_BITS = {
    "repeaters": 1 << 2,
    "sensors": 1 << 4,
    "all": (1 << 2) | (1 << 4),
}
_DISCOVERY_NODE_TYPES: dict[int, DiscoveryNodeType] = {
    2: "repeater",
    4: "sensor",
}
TRACE_WAIT_TIMEOUT_SECONDS = 45.0
TRACE_DEFAULT_TIMEOUT_SECONDS = 15.0
TRACE_TIMEOUT_MIN_SECONDS = 5.0
TRACE_TIMEOUT_MAX_SECONDS = 30.0
TRACE_TIMEOUT_MARGIN = 1.2
TRACE_HASH_FLAGS = {1: 0, 2: 1, 4: 2}


async def _prepare_connected(*, broadcast_on_success: bool) -> bool:
    return await radio_manager.prepare_connected(broadcast_on_success=broadcast_on_success)


async def _reconnect_and_prepare(*, broadcast_on_success: bool) -> bool:
    return await radio_manager.reconnect_and_prepare(
        broadcast_on_success=broadcast_on_success,
    )


class RadioSettings(BaseModel):
    freq: float = Field(description="Frequency in MHz")
    bw: float = Field(description="Bandwidth in kHz")
    sf: int = Field(description="Spreading factor (7-12)")
    cr: int = Field(description="Coding rate (1-4)")


class RadioRepeatFreqRange(BaseModel):
    """A frequency range (kHz) the firmware allows for off-grid client repeat."""

    min_khz: int
    max_khz: int


class RadioConfigResponse(BaseModel):
    public_key: str = Field(description="Public key (64-char hex)")
    name: str
    lat: float
    lon: float
    tx_power: int = Field(description="Transmit power in dBm")
    max_tx_power: int = Field(description="Maximum transmit power in dBm")
    radio: RadioSettings
    path_hash_mode: int = Field(
        default=0, description="Path hash mode (0=1-byte, 1=2-byte, 2=3-byte)"
    )
    path_hash_mode_supported: bool = Field(
        default=False, description="Whether firmware supports path hash mode setting"
    )
    advert_location_source: AdvertLocationSource = Field(
        default="current",
        description="Whether adverts include the node's current location state",
    )
    multi_acks_enabled: bool = Field(
        default=False,
        description="Whether the radio sends an extra direct ACK transmission",
    )
    telemetry_mode_base: int = Field(
        default=0,
        description="Base telemetry sharing mode (0=deny, 1=per-contact, 2=allow-all)",
    )
    telemetry_mode_loc: int = Field(
        default=0,
        description="Location telemetry sharing mode (0=deny, 1=per-contact, 2=allow-all)",
    )
    telemetry_mode_env: int = Field(
        default=0,
        description="Environment sensor sharing mode (0=deny, 1=per-contact, 2=allow-all)",
    )
    client_repeat_enabled: bool | None = Field(
        default=None,
        description=(
            "Whether the radio's off-grid client-repeat mode is currently enabled. "
            "Read-only here; None means the connected firmware does not report "
            "support (fw ver < 9). RTFM-EV never enables this itself."
        ),
    )
    client_repeat_allowed_freqs: list[RadioRepeatFreqRange] | None = Field(
        default=None,
        description=(
            "Frequency ranges (kHz) the firmware allows for client repeat, queried "
            "once per connect. None if not queried or unsupported."
        ),
    )


class RadioConfigUpdate(BaseModel):
    end_temp_session: bool = Field(
        default=False,
        description=(
            "End a running temporary radio session without restoring: the radio "
            "settings sent here (or the current ones) become the new normal"
        ),
    )
    name: str | None = None
    lat: float | None = None
    lon: float | None = None
    tx_power: int | None = Field(default=None, description="Transmit power in dBm")
    radio: RadioSettings | None = None
    path_hash_mode: int | None = Field(
        default=None,
        ge=0,
        le=2,
        description="Path hash mode (0=1-byte, 1=2-byte, 2=3-byte)",
    )
    advert_location_source: AdvertLocationSource | None = Field(
        default=None,
        description="Whether adverts include the node's current location state",
    )
    multi_acks_enabled: bool | None = Field(
        default=None,
        description="Whether the radio sends an extra direct ACK transmission",
    )
    telemetry_mode_base: int | None = Field(
        default=None, ge=0, le=2, description="Base telemetry sharing mode"
    )
    telemetry_mode_loc: int | None = Field(
        default=None, ge=0, le=2, description="Location telemetry sharing mode"
    )
    telemetry_mode_env: int | None = Field(
        default=None, ge=0, le=2, description="Environment sensor sharing mode"
    )


class MeshcomodConfigResponse(BaseModel):
    cad_supported: bool = False
    cad_enabled: bool | None = None
    gps_supported: bool = False
    gps_enabled: bool | None = None
    gps_interval: int | None = None
    full_capture_supported: bool = False
    full_capture_flags: int = Field(
        default=0, description="Full capture: 1 over-long, 2 damaged, 4 drop counts"
    )
    rx_ring_drops: int = Field(default=0, description="Frames lost to a full queue since connect")


class MeshcomodConfigUpdate(BaseModel):
    cad_enabled: bool | None = None
    gps_enabled: bool | None = None
    gps_interval: int | None = Field(default=None, ge=0, le=86400)
    full_capture_flags: int | None = Field(default=None, ge=0, le=7)


class GpsConfigResponse(BaseModel):
    gps_supported: bool = False
    gps_enabled: bool | None = None
    gps_interval: int | None = None


class DefaultFloodScopeResponse(BaseModel):
    """The radio's own configured default flood scope (companion ``CMD_GET_DEFAULT_FLOOD_SCOPE`` 64)."""

    supported: bool = True
    scope_name: str | None = None
    scope_key: str | None = None


class GpsConfigUpdate(BaseModel):
    gps_enabled: bool | None = None
    gps_interval: int | None = Field(default=None, ge=0, le=86400)


class PrivateKeyUpdate(BaseModel):
    private_key: str = Field(description="Private key as hex string")


class RadioCliRequest(BaseModel):
    """A command for the radio's own command line (companion firmware 1.18+)."""

    command: str = Field(
        min_length=2,
        max_length=160,
        description=(
            "Command exactly as typed, e.g. 'get tz.offset'. "
            "The firmware needs at least 2 characters."
        ),
    )


class RadioCliResponse(BaseModel):
    command: str
    reply: str


class RadioAdvertiseRequest(BaseModel):
    mode: RadioAdvertMode = Field(
        default="flood",
        description="Advertisement mode: flood through repeaters or zero-hop local only",
    )


def _better_signal(first: float | None, second: float | None) -> float | None:
    if first is None:
        return second
    if second is None:
        return first
    return second if second > first else first


def _coerce_float(value: object) -> float | None:
    if isinstance(value, (int, float)):
        return float(value)
    return None


def _coerce_int(value: object) -> int | None:
    if isinstance(value, int):
        return value
    return None


def _merge_discovery_result(
    existing: RadioDiscoveryResult | None, event_payload: dict[str, object]
) -> RadioDiscoveryResult | None:
    public_key = event_payload.get("pubkey")
    node_type_code = event_payload.get("node_type")
    if not isinstance(public_key, str) or not public_key:
        return existing
    if not isinstance(node_type_code, int):
        return existing

    node_type = _DISCOVERY_NODE_TYPES.get(node_type_code)
    if node_type is None:
        return existing

    if existing is None:
        return RadioDiscoveryResult(
            public_key=public_key,
            node_type=node_type,
            heard_count=1,
            local_snr=_coerce_float(event_payload.get("SNR")),
            local_rssi=_coerce_int(event_payload.get("RSSI")),
            remote_snr=_coerce_float(event_payload.get("SNR_in")),
        )

    existing.heard_count += 1
    existing.local_snr = _better_signal(existing.local_snr, _coerce_float(event_payload.get("SNR")))
    current_rssi = _coerce_int(event_payload.get("RSSI"))
    if existing.local_rssi is None or (
        current_rssi is not None and current_rssi > existing.local_rssi
    ):
        existing.local_rssi = current_rssi
    existing.remote_snr = _better_signal(
        existing.remote_snr,
        _coerce_float(event_payload.get("SNR_in")),
    )
    return existing


async def _persist_new_discovery_contacts(results: list[RadioDiscoveryResult]) -> None:
    now = int(time.time())
    for result in results:
        existing = await ContactRepository.get_by_key(result.public_key)
        if existing is not None:
            continue

        contact = ContactUpsert(
            public_key=result.public_key,
            type=2 if result.node_type == "repeater" else 4,
            last_seen=now,
            first_seen=now,
            on_radio=False,
        )
        await ContactRepository.upsert(contact)
        promoted_keys = await promote_prefix_contacts_for_contact(
            public_key=result.public_key,
            log=logger,
        )
        await reconcile_contact_messages(
            public_key=result.public_key,
            contact_name=result.name,
            log=logger,
        )
        created = await ContactRepository.get_by_key(result.public_key)
        if created is not None:
            broadcast_event("contact", created.model_dump())
            for old_key in promoted_keys:
                broadcast_event(
                    "contact_resolved",
                    {"previous_public_key": old_key, "contact": created.model_dump()},
                )


async def _attach_known_names(results: list[RadioDiscoveryResult]) -> None:
    """Resolve known contact names for discovery results from the DB."""
    for result in results:
        contact = await ContactRepository.get_by_key(result.public_key)
        if contact is not None and contact.name:
            result.name = contact.name


def _trace_hash_for_key(public_key: str, hop_hash_bytes: int) -> str:
    return public_key[: hop_hash_bytes * 2].lower()


def _trace_timeout_seconds(send_result: object) -> float:
    payload = getattr(send_result, "payload", None) or {}
    suggested_timeout = payload.get("suggested_timeout")
    try:
        if suggested_timeout is None:
            raise TypeError
        timeout_seconds = float(suggested_timeout) / 1000.0 * TRACE_TIMEOUT_MARGIN
    except (TypeError, ValueError):
        timeout_seconds = TRACE_DEFAULT_TIMEOUT_SECONDS
    return max(TRACE_TIMEOUT_MIN_SECONDS, min(TRACE_TIMEOUT_MAX_SECONDS, timeout_seconds))


async def _resolve_trace_hops(
    hops: list[RadioTraceHopRequest], hop_hash_bytes: int
) -> tuple[list[RadioTraceNode], list[str]]:
    trace_nodes: list[RadioTraceNode] = []
    requested_hashes: list[str] = []
    expected_hex_len = hop_hash_bytes * 2

    for hop in hops:
        public_key = hop.public_key.strip().lower() if isinstance(hop.public_key, str) else None
        hop_hex = hop.hop_hex.strip().lower() if isinstance(hop.hop_hex, str) else None
        if bool(public_key) == bool(hop_hex):
            raise HTTPException(
                status_code=400,
                detail="Each trace hop must provide exactly one of public_key or hop_hex",
            )

        if public_key:
            if len(public_key) != 64:
                raise HTTPException(
                    status_code=400,
                    detail="Trace repeater keys must be full 64-character public keys",
                )
            try:
                bytes.fromhex(public_key)
            except ValueError as exc:
                raise HTTPException(
                    status_code=400,
                    detail="Trace repeater keys must be valid hex public keys",
                ) from exc

            contact = await ContactRepository.get_by_key(public_key)
            if contact is None:
                raise HTTPException(
                    status_code=404, detail=f"Trace repeater not found: {public_key}"
                )
            if contact.type != CONTACT_TYPE_REPEATER:
                raise HTTPException(
                    status_code=400,
                    detail=f"Trace node is not a repeater: {public_key[:12]}",
                )
            requested_hashes.append(_trace_hash_for_key(contact.public_key, hop_hash_bytes))
            trace_nodes.append(
                RadioTraceNode(
                    role="repeater",
                    public_key=contact.public_key,
                    name=contact.name,
                    observed_hash=None,
                    snr=None,
                )
            )
            continue

        assert hop_hex is not None
        if len(hop_hex) != expected_hex_len:
            raise HTTPException(
                status_code=400,
                detail=f"Custom trace hops must be exactly {expected_hex_len} hex characters",
            )
        try:
            bytes.fromhex(hop_hex)
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail="Custom trace hops must be valid hex",
            ) from exc
        requested_hashes.append(hop_hex)
        trace_nodes.append(
            RadioTraceNode(
                role="custom",
                public_key=None,
                name=None,
                observed_hash=hop_hex,
                snr=None,
            )
        )

    return trace_nodes, requested_hashes


@router.get("/config", response_model=RadioConfigResponse)
async def get_radio_config() -> RadioConfigResponse:
    """Get the current radio configuration."""
    mc = radio_manager.require_connected()

    info = mc.self_info
    if not info:
        raise HTTPException(status_code=423, detail="Radio info not available")

    adv_loc_policy = info.get("adv_loc_policy", 1)
    advert_location_source: AdvertLocationSource = "off" if adv_loc_policy == 0 else "current"

    allowed_freqs = radio_manager.allowed_repeat_freqs
    client_repeat_allowed_freqs = (
        [
            RadioRepeatFreqRange(min_khz=int(item.get("min", 0)), max_khz=int(item.get("max", 0)))
            for item in allowed_freqs
        ]
        if allowed_freqs is not None
        else None
    )

    return RadioConfigResponse(
        public_key=info.get("public_key", ""),
        name=info.get("name", ""),
        lat=info.get("adv_lat", 0.0),
        lon=info.get("adv_lon", 0.0),
        tx_power=info.get("tx_power", 0),
        max_tx_power=info.get("max_tx_power", 0),
        radio=RadioSettings(
            freq=info.get("radio_freq", 0.0),
            bw=info.get("radio_bw", 0.0),
            sf=info.get("radio_sf", 0),
            cr=info.get("radio_cr", 0),
        ),
        path_hash_mode=radio_manager.path_hash_mode,
        path_hash_mode_supported=radio_manager.path_hash_mode_supported,
        advert_location_source=advert_location_source,
        multi_acks_enabled=bool(info.get("multi_acks", 0)),
        telemetry_mode_base=info.get("telemetry_mode_base", 0),
        telemetry_mode_loc=info.get("telemetry_mode_loc", 0),
        telemetry_mode_env=info.get("telemetry_mode_env", 0),
        client_repeat_enabled=radio_manager.client_repeat,
        client_repeat_allowed_freqs=client_repeat_allowed_freqs,
    )


@router.get("/contact-occupancy", response_model=RadioContactOccupancy)
async def get_radio_contact_occupancy() -> RadioContactOccupancy:
    """Return the radio contact capacity and the app-managed working-set size.

    Derived on demand from the sync-selection logic; does not query the radio,
    so it works whether or not the radio is connected.
    """
    from app.radio_sync import get_contact_occupancy

    return RadioContactOccupancy(**await get_contact_occupancy())


@router.get("/presets", response_model=RadioPresetsStore)
async def get_radio_presets() -> RadioPresetsStore:
    """Return the last synced official preset list.

    When nothing has been synced yet, returns an empty store with
    ``synced_at=None`` - the frontend reads that as "use the built-in list".
    """
    store = await AppSettingsRepository.get_radio_presets()
    if store is None:
        return RadioPresetsStore(source_url=OFFICIAL_PRESETS_URL)
    return store


@router.post("/presets/sync", response_model=RadioPresetsStore)
async def sync_radio_presets() -> RadioPresetsStore:
    """Fetch presets from the official MeshCore API and persist them (replace).

    On any upstream/parse failure, or when the upstream yields no usable
    entries, responds 502 and leaves the previously persisted list untouched.
    """
    try:
        entries, info_message = await fetch_official_presets()
    except httpx.HTTPError as exc:
        logger.warning("Radio preset sync failed: %s", exc)
        raise HTTPException(
            status_code=502, detail="Could not reach the official presets API"
        ) from exc

    if not entries:
        raise HTTPException(
            status_code=502, detail="The official presets API returned no usable presets"
        )

    store = RadioPresetsStore(
        entries=entries,
        info_message=info_message,
        synced_at=int(time.time()),
        source_url=OFFICIAL_PRESETS_URL,
    )
    return await AppSettingsRepository.set_radio_presets(store)


@router.delete("/presets", response_model=RadioPresetsStore)
async def reset_radio_presets() -> RadioPresetsStore:
    """Clear the synced preset list, reverting the dropdown to the built-in set."""
    await AppSettingsRepository.clear_radio_presets()
    return RadioPresetsStore(source_url=OFFICIAL_PRESETS_URL)


@router.get("/temp", response_model=TempRadioState)
async def get_temp_radio() -> TempRadioState:
    """The temporary radio settings session (inactive when there is none)."""
    return await temp_radio.get_state()


@router.post("/temp", response_model=TempRadioState)
async def start_temp_radio(request: TempRadioStartRequest) -> TempRadioState:
    """Put the companion on other radio settings for a while (spec 2026-10-22).

    RTFM restores the normal settings when the time is up. Starting again while
    a session runs keeps the original normal settings.
    """
    from app.services.radio_scan import radio_scan

    await radio_scan.stop_for_other_switch()
    try:
        return await temp_radio.start(request)
    except TempRadioUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (TempRadioConflictError, TempRadioUnsupportedError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except RadioRepeatFrequencyError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except RadioCommandRejectedError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/temp/restore", response_model=TempRadioState)
async def restore_temp_radio() -> TempRadioState:
    """End the session now and put the normal settings back."""
    from app.services.radio_scan import radio_scan

    await radio_scan.stop_for_other_switch(restore=False)
    try:
        return await temp_radio.restore()
    except RadioCommandRejectedError as exc:
        raise HTTPException(
            status_code=422,
            detail=f"{exc}. The restore stays pending and is retried.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Restore pending, retried on the next connect: {exc}",
        ) from exc


@router.get("/scan-lists", response_model=list[RadioScanList])
async def list_scan_lists() -> list[RadioScanList]:
    """Saved scan lists (spec 4.7)."""
    return await RadioScanListsRepository.list_all()


@router.post("/scan-lists", response_model=RadioScanList)
async def create_scan_list(request: RadioScanListRequest) -> RadioScanList:
    return await RadioScanListsRepository.create(request)


@router.put("/scan-lists/{list_id}", response_model=RadioScanList)
async def update_scan_list(list_id: int, request: RadioScanListRequest) -> RadioScanList:
    updated = await RadioScanListsRepository.update(list_id, request)
    if updated is None:
        raise HTTPException(status_code=404, detail="Scan list not found")
    return updated


@router.delete("/scan-lists/{list_id}")
async def delete_scan_list(list_id: int) -> dict:
    return {"deleted": await RadioScanListsRepository.delete(list_id)}


@router.get("/scan", response_model=RadioScanState)
async def get_scan_state() -> RadioScanState:
    from app.services.radio_scan import radio_scan

    return radio_scan.state()


@router.post("/scan-lists/{list_id}/run", response_model=RadioScanState)
async def run_scan_list(list_id: int) -> RadioScanState:
    """Start cycling the companion through a saved list; replaces a running scan."""
    from app.services.radio_scan import radio_scan

    scan_list = await RadioScanListsRepository.get(list_id)
    if scan_list is None:
        raise HTTPException(status_code=404, detail="Scan list not found")
    radio_manager.require_connected()
    if not temp_radio.supported():
        raise HTTPException(
            status_code=409,
            detail="OpenHop nodes keep their own radio settings; scan lists are off",
        )
    return await radio_scan.start_task(scan_list)


@router.post("/scan/stop", response_model=RadioScanState)
async def stop_scan() -> RadioScanState:
    """Stop the running scan and put the normal settings back."""
    from app.services.radio_scan import radio_scan

    return await radio_scan.stop(restore=True)


@router.patch("/config", response_model=RadioConfigResponse)
async def update_radio_config(update: RadioConfigUpdate) -> RadioConfigResponse:
    """Update radio configuration. Only provided fields will be updated.

    A changed frequency/bandwidth/SF/CR during a temporary session makes those
    the new normal settings: the session ends without restoring.
    """
    radio_manager.require_connected()
    new_radio = (
        RadioStamp(
            freq=update.radio.freq, bw=update.radio.bw, sf=update.radio.sf, cr=update.radio.cr
        )
        if update.radio is not None
        else None
    )
    ends_session = radio_change_ends_session(
        temp_radio,
        new_radio,
        current=radio_stamp.current_radio_stamp(),
        explicit=update.end_temp_session,
    )
    # The session sent repeat=0 with its settings; a new normal keeps the
    # client-repeat value the user had before the session.
    session_state = temp_radio.state()
    repeat_kwargs = (
        {"repeat_override": session_state.original_repeat}
        if ends_session and session_state.original_repeat is not None
        else {}
    )

    async with radio_manager.radio_operation("update_radio_config") as mc:
        try:
            await apply_radio_config_update(
                mc,
                update,
                path_hash_mode_supported=radio_manager.path_hash_mode_supported,
                set_path_hash_mode=lambda mode: setattr(radio_manager, "path_hash_mode", mode),
                sync_radio_time_fn=sync_radio_time,
                firmware_ver_code=radio_manager.firmware_ver_code,
                client_repeat=radio_manager.client_repeat,
                allowed_repeat_freqs=radio_manager.allowed_repeat_freqs,
                set_client_repeat=lambda value: setattr(radio_manager, "client_repeat", value),
                **repeat_kwargs,
            )
        except PathHashModeUnsupportedError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except RadioRepeatFrequencyError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except RadioCommandRejectedError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    if ends_session:
        from app.services.radio_scan import radio_scan

        await radio_scan.stop_for_other_switch(restore=False)
        await temp_radio.end_as_new_normal()

    return await get_radio_config()


@router.get("/gps", response_model=GpsConfigResponse)
async def get_gps_config() -> GpsConfigResponse:
    """Read GPS custom-var state from the connected radio.

    Not gated on meshcomod: the `gps` custom var is part of the stock MeshCore
    companion firmware protocol, so any radio that reports it can use this.
    """
    radio_manager.require_connected()
    async with radio_manager.radio_operation("get_gps_config") as mc:
        data = await read_gps_settings(mc)
    return GpsConfigResponse(**data)


@router.get("/default-flood-scope", response_model=DefaultFloodScopeResponse)
async def get_default_flood_scope() -> DefaultFloodScopeResponse:
    """Read the radio's configured default flood scope.

    This is the firmware setting (``CMD_GET_DEFAULT_FLOOD_SCOPE`` 64, the
    region a stock client or the CLI configured on the node), not the per-send
    scope override RTFM-EV applies from its own "Flood Scope / Region" setting
    (``CMD_SET_FLOOD_SCOPE``). The firmware answers with the 31-byte name and
    the 16-byte key, or a bare response code when no default is set; firmware
    without the command answers ERROR, reported as ``supported=false``.
    Local radio command; nothing is transmitted.
    """
    radio_manager.require_connected()
    async with radio_manager.radio_operation("get_default_flood_scope") as mc:
        event = await mc.commands.get_default_flood_scope()
    if event is None or event.type == EventType.ERROR:
        return DefaultFloodScopeResponse(supported=False)
    payload = event.payload or {}
    name = str(payload.get("scope_name") or "").strip() or None
    key = payload.get("scope_key") or None
    return DefaultFloodScopeResponse(supported=True, scope_name=name, scope_key=key)


@router.patch("/gps", response_model=GpsConfigResponse)
async def update_gps_config(update: GpsConfigUpdate) -> GpsConfigResponse:
    """Update GPS custom-var state. Only provided fields are applied."""
    radio_manager.require_connected()
    async with radio_manager.radio_operation("update_gps_config") as mc:
        try:
            await apply_gps_update(
                mc,
                gps_enabled=update.gps_enabled,
                gps_interval=update.gps_interval,
            )
        except RadioCommandRejectedError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    return await get_gps_config()


def _require_meshcomod() -> None:
    if not is_meshcomod(radio_manager.firmware_ver_code, radio_manager.firmware_version):
        raise HTTPException(
            status_code=404, detail="Connected radio is not meshcomod DMC/DMC-EV firmware"
        )


@router.get("/meshcomod", response_model=MeshcomodConfigResponse)
async def get_meshcomod_config() -> MeshcomodConfigResponse:
    """Read meshcomod-specific settings (CAD, GPS) from the connected radio."""
    radio_manager.require_connected()
    _require_meshcomod()
    async with radio_manager.radio_operation("get_meshcomod_config") as mc:
        data = await read_meshcomod_settings(mc)
    return MeshcomodConfigResponse(
        **data,
        full_capture_supported=radio_manager.full_capture_supported_flags != 0,
        full_capture_flags=await RxBadFrameRepository.get_flags(),
        rx_ring_drops=radio_manager.rx_ring_drops,
    )


@router.patch("/meshcomod", response_model=MeshcomodConfigResponse)
async def update_meshcomod_config(update: MeshcomodConfigUpdate) -> MeshcomodConfigResponse:
    """Update meshcomod-specific settings. Only provided fields are applied."""
    radio_manager.require_connected()
    _require_meshcomod()
    if update.full_capture_flags is not None and not radio_manager.full_capture_supported_flags:
        raise HTTPException(status_code=422, detail="This firmware does not support Full capture")
    async with radio_manager.radio_operation("update_meshcomod_config") as mc:
        if update.full_capture_flags is not None:
            await RxBadFrameRepository.set_flags(update.full_capture_flags)
            if await enable_full_capture(mc, update.full_capture_flags) is None:
                raise HTTPException(status_code=422, detail="The radio refused Full capture")
        try:
            await apply_meshcomod_update(
                mc,
                cad_enabled=update.cad_enabled,
                gps_enabled=update.gps_enabled,
                gps_interval=update.gps_interval,
            )
        except RadioCommandRejectedError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    return await get_meshcomod_config()


async def _run_meshcomod_contact_cli(command: str) -> str:
    """Send a meshcomod-only command as a DM to its command contact, like the chat does.

    The command and the replies are stored in the Meshcomod conversation. The DM
    send takes the radio lock only for the send itself; the replies are collected
    while the normal message fetch pulls them.
    """
    contact = await ContactRepository.get_by_key(MESHCOMOD_COMMAND_CONTACT_KEY) or Contact(
        public_key=MESHCOMOD_COMMAND_CONTACT_KEY, name="Meshcomod", type=CONTACT_TYPE_CLIENT
    )

    async def send() -> None:
        await send_direct_message_to_contact(
            contact=contact,
            text=command,
            radio_manager=radio_manager,
            broadcast_fn=broadcast_event,
            track_pending_ack_fn=track_pending_ack,
            now_fn=time.time,
            error_broadcast_fn=broadcast_error,
        )

    return await run_meshcomod_contact_command(radio_manager.meshcore, command, send)


@router.post("/cli", response_model=RadioCliResponse)
async def run_radio_cli(request: RadioCliRequest) -> RadioCliResponse:
    """Run a command on the connected radio's own command line. Never transmits.

    On meshcomod, its own commands (wifi, tcp, ble, ota, status, ...) go to its
    command contact instead, which the 1.18 command line does not reach.
    """
    radio_manager.require_connected()
    if not radio_cli_supported():
        raise HTTPException(
            status_code=409,
            detail=(
                "The radio's firmware has no command line (needs MeshCore companion 1.18 or newer)"
            ),
        )
    if routes_to_meshcomod_contact(
        request.command, radio_manager.firmware_ver_code, radio_manager.firmware_version
    ):
        reply = await _run_meshcomod_contact_cli(request.command)
    else:
        async with radio_manager.radio_operation("radio_cli") as mc:
            try:
                reply = await run_local_cli(mc, request.command)
            except CompanionCliError as exc:
                raise HTTPException(status_code=502, detail=str(exc)) from exc
    logger.info(
        "Radio CLI %s -> %d characters",
        cli_command_label(request.command),
        len(reply),
    )
    return RadioCliResponse(command=request.command, reply=reply)


@router.get("/private-key")
async def get_private_key() -> dict:
    """Return the in-memory private key (exported from radio on startup).

    Gated behind MESHCORE_ENABLE_LOCAL_PRIVATE_KEY_EXPORT=true.
    """
    from app.config import settings
    from app.keystore import get_private_key as ks_get

    if not settings.enable_local_private_key_export:
        raise HTTPException(
            status_code=403,
            detail="Private key export is disabled (set MESHCORE_ENABLE_LOCAL_PRIVATE_KEY_EXPORT=true)",
        )

    key = ks_get()
    if key is None:
        raise HTTPException(
            status_code=404,
            detail="Private key not available (not exported from radio)",
        )
    return {"private_key": key.hex()}


@router.put("/private-key")
async def set_private_key(update: PrivateKeyUpdate) -> dict:
    """Set the radio's private key. This is write-only."""
    radio_manager.require_connected()

    try:
        key_bytes = bytes.fromhex(update.private_key)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid hex string for private key") from None

    logger.info("Importing private key")
    async with radio_manager.radio_operation("import_private_key") as mc:
        from app.keystore import export_and_store_private_key

        try:
            await import_private_key_and_refresh_keystore(
                mc,
                key_bytes,
                export_and_store_private_key_fn=export_and_store_private_key,
            )
        except (RadioCommandRejectedError, KeystoreRefreshError) as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    return {"status": "ok"}


@router.get("/contact-uri", response_model=ContactUriResponse)
async def get_own_contact_uri() -> ContactUriResponse:
    """Return this node's meshcore:// contact link (CMD_EXPORT_CONTACT with no key).

    A local radio command: the radio builds and signs its own advert and hands
    it back over the serial link. Nothing is transmitted.
    """
    radio_manager.require_connected()
    async with radio_manager.radio_operation("export_own_contact_uri") as mc:
        result = await mc.commands.export_contact()
    try:
        card = card_from_export_result(result)
    except ContactUriError as exc:
        raise HTTPException(status_code=502, detail=f"Radio export failed: {exc}") from exc
    return ContactUriResponse(uri=format_contact_uri(card.raw), public_key=card.public_key)


@router.post("/advertise")
async def send_advertisement(request: RadioAdvertiseRequest | None = None) -> dict:
    """Send an advertisement to announce presence on the mesh.

    Manual advertisement requests always send immediately. Flood adverts update
    the shared flood-advert timing state used by periodic/startup advertising;
    zero-hop adverts currently do not.

    Returns:
        status: "ok" if sent successfully
    """
    radio_manager.require_connected()
    mode: RadioAdvertMode = request.mode if request is not None else "flood"

    logger.info("Sending %s advertisement", mode.replace("_", "-"))
    async with radio_manager.radio_operation("manual_advertisement") as mc:
        success = await do_send_advertisement(mc, force=True, mode=mode)

    if not success:
        raise HTTPException(status_code=422, detail=f"Failed to send {mode} advertisement")

    return {"status": "ok"}


@router.post("/discover", response_model=RadioDiscoveryResponse)
async def discover_mesh(request: RadioDiscoveryRequest) -> RadioDiscoveryResponse:
    """Run a short node-discovery sweep from the local radio."""
    radio_manager.require_connected()

    target_bits = _DISCOVERY_TARGET_BITS[request.target]
    tag = random.randint(1, 0xFFFFFFFF)
    tag_hex = tag.to_bytes(4, "little", signed=False).hex()
    events: asyncio.Queue = asyncio.Queue()

    async with radio_manager.radio_operation(
        "discover_mesh",
        pause_polling=True,
        suspend_auto_fetch=True,
    ) as mc:
        subscription = mc.subscribe(
            EventType.DISCOVER_RESPONSE,
            lambda event: events.put_nowait(event),
            {"tag": tag_hex},
        )
        try:
            send_result = await mc.commands.send_node_discover_req(
                target_bits,
                prefix_only=False,
                tag=tag,
            )
            if send_result is None or send_result.type == EventType.ERROR:
                raise HTTPException(status_code=422, detail="Failed to start mesh discovery")

            deadline = _monotonic() + DISCOVERY_WINDOW_SECONDS
            results_by_key: dict[str, RadioDiscoveryResult] = {}

            while True:
                remaining = deadline - _monotonic()
                if remaining <= 0:
                    break
                try:
                    event = await asyncio.wait_for(events.get(), timeout=remaining)
                except TimeoutError:
                    break

                merged = _merge_discovery_result(
                    results_by_key.get(event.payload.get("pubkey")),
                    event.payload,
                )
                if merged is not None:
                    results_by_key[merged.public_key] = merged
        finally:
            subscription.unsubscribe()

    results = sorted(
        results_by_key.values(),
        key=lambda item: (
            item.node_type,
            -(item.local_snr if item.local_snr is not None else -999.0),
            item.public_key,
        ),
    )
    await _persist_new_discovery_contacts(results)
    await _attach_known_names(results)
    return RadioDiscoveryResponse(
        target=request.target,
        duration_seconds=DISCOVERY_WINDOW_SECONDS,
        results=results,
    )


def _dedupe_region_names(names: list[str]) -> list[str]:
    """Dedupe region names case-insensitively, preserving first-seen order.

    Drops the wildcard ``*`` (means "allows unscoped flood", not a nameable
    region) and blanks so the result is safe to merge into ``known_regions``.
    """
    out: list[str] = []
    seen: set[str] = set()
    for raw in names:
        name = (raw or "").strip()
        if not name or name == "*" or name.lower() in seen:
            continue
        seen.add(name.lower())
        out.append(name)
    return out


async def _resolve_region_discovery_targets(request: RadioRegionDiscoveryRequest) -> list[Contact]:
    """Resolve the repeater contacts to sweep for regions.

    Explicit ``public_keys`` win (filtered to known repeaters); otherwise fall
    back to the most recently seen repeater contacts. Capped at
    ``max_repeaters`` either way.
    """
    if request.public_keys:
        targets: list[Contact] = []
        seen: set[str] = set()
        for raw in request.public_keys:
            key = (raw or "").strip().lower()
            if not key or key in seen:
                continue
            seen.add(key)
            contact = await ContactRepository.get_by_key(key)
            if contact is None or contact.type != CONTACT_TYPE_REPEATER:
                continue
            targets.append(contact)
            if len(targets) >= request.max_repeaters:
                break
        return targets
    return await ContactRepository.get_repeaters_by_recent(limit=request.max_repeaters)


@router.post("/discover-regions", response_model=RadioRegionDiscoveryResponse)
async def discover_regions(
    request: RadioRegionDiscoveryRequest,
) -> RadioRegionDiscoveryResponse:
    """Sweep nearby repeaters for their flood-allowed region names.

    Sends the guest-accessible anon regions request to each target repeater and
    aggregates the flood-allowed names into a deduplicated union that the
    operator can merge into ``known_regions``. The request is direct-routed, so
    only repeaters in range answer; unreachable ones are reported as
    ``answered=false``. This is the radio-wide companion to the per-repeater
    admin regions pane (issue #309).
    """
    radio_manager.require_connected()

    targets = await _resolve_region_discovery_targets(request)
    if not targets:
        return RadioRegionDiscoveryResponse(
            repeaters_queried=0, repeaters_answered=0, regions=[], results=[]
        )

    results: list[RadioRegionDiscoveryRepeater] = []
    answers: list[tuple[Contact, list[str]]] = []
    # One radio_operation for the whole sweep: keeps polling paused once and
    # runs the per-repeater anon requests serially behind the single radio lock.
    async with radio_manager.radio_operation(
        "discover_regions", pause_polling=True, suspend_auto_fetch=True
    ) as mc:
        for contact in targets:
            names = await request_anon_region_names(mc, contact)
            if names:
                answers.append((contact, names))
            results.append(
                RadioRegionDiscoveryRepeater(
                    public_key=contact.public_key,
                    name=contact.name,
                    answered=names is not None,
                    regions=_dedupe_region_names(names or []),
                )
            )

    # Keep each answer for the Scope audit (plan 37). The flat anon list holds
    # only flood-allowed names, the wildcard included.
    for contact, names in answers:
        await store_declared_regions(
            contact.public_key,
            "anon",
            [
                RepeaterRegionEntry(name=name, depth=0, flood_allowed=True, is_home=False)
                for name in names
            ],
        )

    union = _dedupe_region_names([name for result in results for name in result.regions])
    return RadioRegionDiscoveryResponse(
        repeaters_queried=len(targets),
        repeaters_answered=sum(1 for result in results if result.answered),
        regions=union,
        results=results,
    )


@router.post("/trace", response_model=RadioTraceResponse)
async def trace_path(request: RadioTraceRequest) -> RadioTraceResponse:
    """Send a multi-hop trace loop through known repeaters and back to the local radio."""
    radio_manager.require_connected()
    trace_nodes, requested_hashes = await _resolve_trace_hops(request.hops, request.hop_hash_bytes)

    tag = random.randint(1, 0xFFFFFFFF)
    trace_flags = TRACE_HASH_FLAGS[request.hop_hash_bytes]

    async with radio_manager.radio_operation("radio_trace", pause_polling=True) as mc:
        local_public_key = str((mc.self_info or {}).get("public_key") or "").lower()
        if len(local_public_key) != 64:
            raise HTTPException(status_code=423, detail="Local radio public key is unavailable")
        local_name = (mc.self_info or {}).get("name")
        self_info = mc.self_info

        response_task = asyncio.create_task(
            mc.wait_for_event(
                EventType.TRACE_DATA,
                attribute_filters={"tag": tag},
                timeout=TRACE_WAIT_TIMEOUT_SECONDS,
            )
        )
        try:
            send_result = await mc.commands.send_trace(
                path=",".join(requested_hashes),
                tag=tag,
                flags=trace_flags,
            )
            if send_result is None or send_result.type == EventType.ERROR:
                raise HTTPException(status_code=422, detail="Failed to send trace")

            timeout_seconds = _trace_timeout_seconds(send_result)
            try:
                event = await asyncio.wait_for(response_task, timeout=timeout_seconds)
            except TimeoutError as exc:
                raise HTTPException(status_code=422, detail="No trace response heard") from exc
        finally:
            if not response_task.done():
                response_task.cancel()
            with suppress(asyncio.CancelledError):
                await response_task

    if event is None:
        raise HTTPException(status_code=422, detail="No trace response heard")

    payload = event.payload if isinstance(event.payload, dict) else {}
    path_len = payload.get("path_len")
    if not isinstance(path_len, int):
        raise HTTPException(status_code=422, detail="Trace response was malformed")

    raw_path = payload.get("path")
    path_nodes = raw_path if isinstance(raw_path, list) else []
    final_local_node = (
        path_nodes[-1]
        if path_nodes
        and isinstance(path_nodes[-1], dict)
        and not isinstance(path_nodes[-1].get("hash"), str)
        else None
    )
    hashed_nodes = path_nodes[:-1] if final_local_node is not None else path_nodes

    if len(hashed_nodes) < len(trace_nodes):
        raise HTTPException(status_code=422, detail="Trace response was incomplete")

    nodes: list[RadioTraceNode] = []
    for index, trace_node in enumerate(trace_nodes):
        observed = hashed_nodes[index] if index < len(hashed_nodes) else {}
        observed_hash = observed.get("hash") if isinstance(observed, dict) else None
        observed_snr = observed.get("snr") if isinstance(observed, dict) else None
        nodes.append(
            RadioTraceNode(
                role=trace_node.role,
                public_key=trace_node.public_key,
                name=trace_node.name,
                observed_hash=(
                    observed_hash if isinstance(observed_hash, str) else trace_node.observed_hash
                ),
                snr=float(observed_snr) if isinstance(observed_snr, (int, float)) else None,
            )
        )

    terminal_snr_value = final_local_node.get("snr") if isinstance(final_local_node, dict) else None
    nodes.append(
        RadioTraceNode(
            role="local",
            public_key=local_public_key,
            name=local_name if isinstance(local_name, str) and local_name else None,
            observed_hash=None,
            snr=float(terminal_snr_value) if isinstance(terminal_snr_value, (int, float)) else None,
        )
    )

    await store_completed_trace(
        "path",
        self_info,
        request.hop_hash_bytes,
        [
            TraceHop(
                public_key=node.public_key,
                hash=requested_hash,
                name=node.name,
                snr=node.snr,
            )
            for node, requested_hash in zip(nodes[:-1], requested_hashes, strict=True)
        ],
        terminal_snr_value,
    )

    return RadioTraceResponse(
        path_len=path_len,
        timeout_seconds=timeout_seconds,
        nodes=nodes,
    )


async def _attempt_reconnect() -> dict:
    """Shared reconnection logic for reboot and reconnect endpoints."""
    radio_manager.resume_connection()

    if radio_manager.is_reconnecting:
        return {
            "status": "pending",
            "message": "Reconnection already in progress",
            "connected": False,
        }

    try:
        success = await _reconnect_and_prepare(broadcast_on_success=True)
    except Exception as e:
        logger.exception("Post-connect setup failed after reconnect")
        raise HTTPException(
            status_code=423,
            detail=f"Radio connected but setup failed: {e}",
        ) from e

    if not success:
        raise HTTPException(
            status_code=423, detail="Failed to reconnect. Check radio connection and power."
        )

    return {"status": "ok", "message": "Reconnected successfully", "connected": True}


@router.post("/disconnect")
async def disconnect_radio() -> dict:
    """Disconnect from the radio and pause automatic reconnect attempts."""
    logger.info("Manual radio disconnect requested")
    put_back = await radio_manager.pause_connection()
    broadcast_health(False, radio_manager.connection_info)
    return {
        "status": "ok",
        "message": "Disconnected. Automatic reconnect is paused.",
        "connected": False,
        "paused": True,
        # Null with "put channels back" off, or when the link was already gone.
        "channels_put_back": (
            put_back.model_dump() if isinstance(put_back, ChannelPutBackResult) else None
        ),
    }


@router.post("/reboot")
async def reboot_radio() -> dict:
    """Reboot the radio, or reconnect if not currently connected.

    If connected: sends reboot command, connection will temporarily drop and auto-reconnect.
    If not connected: attempts to reconnect (same as /reconnect endpoint).
    """
    if radio_manager.is_connected:
        logger.info("Rebooting radio")
        async with radio_manager.radio_operation("reboot_radio") as mc:
            await mc.commands.reboot()
        return {
            "status": "ok",
            "message": "Reboot command sent. Radio will reconnect automatically.",
        }

    logger.info("Radio not connected, attempting reconnect")
    return await _attempt_reconnect()


@router.post("/reconnect")
async def reconnect_radio() -> dict:
    """Attempt to reconnect to the radio.

    This will try to re-establish connection to the radio, with auto-detection
    if no specific port is configured. Useful when the radio has been disconnected
    or power-cycled.
    """
    if radio_manager.is_connected:
        if radio_manager.is_setup_complete:
            return {"status": "ok", "message": "Already connected", "connected": True}

        logger.info("Radio connected but setup incomplete, retrying setup")
        try:
            if not await _prepare_connected(broadcast_on_success=True):
                raise HTTPException(status_code=423, detail="Radio connection is paused")
            return {"status": "ok", "message": "Setup completed", "connected": True}
        except HTTPException:
            raise
        except Exception as e:
            logger.exception("Post-connect setup failed")
            raise HTTPException(
                status_code=423,
                detail=f"Radio connected but setup failed: {e}",
            ) from e

    logger.info("Manual reconnect requested")
    return await _attempt_reconnect()
