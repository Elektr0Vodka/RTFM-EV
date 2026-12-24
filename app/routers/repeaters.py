import asyncio
import logging
import re
import time
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.background_tasks import run_in_background
from app.meshcomod_contact import (
    MESHCOMOD_COMMAND_CONTACT_DETAIL,
    is_meshcomod_command_contact,
)
from app.models import (
    CONTACT_TYPE_CLIENT,
    CONTACT_TYPE_REPEATER,
    CONTACT_TYPE_SENSOR,
    AclEntry,
    CommandRequest,
    CommandResponse,
    Contact,
    DeviceConfigHistoryEntry,
    LppSensor,
    NeighborHistoryEntry,
    NeighborInfo,
    RepeaterAclResponse,
    RepeaterAdvertIntervalsResponse,
    RepeaterLoginRequest,
    RepeaterLoginResponse,
    RepeaterLppTelemetryResponse,
    RepeaterNeighborHistoryResponse,
    RepeaterNeighborsResponse,
    RepeaterNodeInfoResponse,
    RepeaterOwnerInfoResponse,
    RepeaterRadioSettingsResponse,
    RepeaterRegionEntry,
    RepeaterRegionsResponse,
    RepeaterSettingSetRequest,
    RepeaterSettingSetResponse,
    RepeaterSettingsReadRequest,
    RepeaterSettingsReadResponse,
    RepeaterSignalSample,
    RepeaterStatusResponse,
    SelfSignalSample,
    TelemetryHistoryEntry,
)
from app.repository import ContactRepository, RepeaterTelemetryRepository
from app.repository.declared_regions import DeclaredRegion, RepeaterDeclaredRegionsRepository
from app.repository.device_config_history import (
    DeviceConfigHistoryRepository,
    DeviceConfigKind,
)
from app.repository.link_signal import LinkSignalRepository
from app.routers.contacts import (
    _broadcast_contact_update,
    _ensure_on_radio,
    _record_and_forward_lpp_telemetry,
    _resolve_contact_or_404,
)
from app.routers.server_control import (
    CLI_CAPABLE_CONTACT_TYPES,
    batch_cli_fetch,
    fetch_repeater_owner_info_binary,
    prepare_authenticated_contact_connection,
    require_server_capable_contact,
    send_contact_cli_command,
)
from app.services import repeater_settings
from app.services.companion_cli import radio_cli_supported
from app.services.neighbour_fetch import fetch_neighbours
from app.services.radio_runtime import radio_runtime as radio_manager
from app.services.route_timeout import contact_timeout_seconds

logger = logging.getLogger(__name__)

# ACL permission level names
ACL_PERMISSION_NAMES = {
    0: "Guest",
    1: "Read-only",
    2: "Read-write",
    3: "Admin",
}
router = APIRouter(prefix="/contacts", tags=["repeaters"])
REPEATER_LOGIN_RESPONSE_TIMEOUT_SECONDS = 5.0


async def prepare_repeater_connection(mc, contact: Contact, password: str) -> RepeaterLoginResponse:
    return await prepare_authenticated_contact_connection(
        mc,
        contact,
        password,
        label="repeater",
        response_timeout=REPEATER_LOGIN_RESPONSE_TIMEOUT_SECONDS,
    )


_POWER_RE = re.compile(
    r"batt:(?P<batt_mv>\d+)\s*mV\s+usb:(?P<usb>\S+)\s+solar_chg:(?P<solar_chg>\S+)"
    r"\s+ext:(?P<ext>\S+)\s+charger:(?P<charger>\S+)"
)


def parse_power_reply(reply: str | None) -> dict[str, str] | None:
    """Parse the firmware 1.18 `power` reply (CommonCLI.cpp); None on older firmware."""
    if not reply:
        return None
    match = _POWER_RE.search(reply)
    return match.groupdict() if match else None


def _require_repeater_or_sensor(contact: Contact) -> None:
    """Raise 400 unless the contact is a repeater or a sensor node.

    Sensors (``simple_sensor``) answer login, telemetry and ACL requests, but
    not status, neighbours, regions or the repeater config batches.
    """
    if contact.type not in (CONTACT_TYPE_REPEATER, CONTACT_TYPE_SENSOR):
        raise HTTPException(
            status_code=400,
            detail=f"Contact is not a repeater or sensor (type={contact.type})",
        )


def _require_repeater(contact: Contact) -> None:
    """Raise 400 if contact is not a repeater."""
    if contact.type != CONTACT_TYPE_REPEATER:
        raise HTTPException(
            status_code=400,
            detail=f"Contact is not a repeater (type={contact.type}, expected {CONTACT_TYPE_REPEATER})",
        )


# ---------------------------------------------------------------------------
# Granular repeater endpoints - one attempt, no server-side retries.
# Frontend manages retry logic for better UX control.
# ---------------------------------------------------------------------------


@router.post("/{public_key}/repeater/login", response_model=RepeaterLoginResponse)
async def repeater_login(public_key: str, request: RepeaterLoginRequest) -> RepeaterLoginResponse:
    """Attempt repeater login and report whether auth was confirmed."""
    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater_or_sensor(contact)

    async with radio_manager.radio_operation(
        "repeater_login",
        pause_polling=True,
        suspend_auto_fetch=True,
    ) as mc:
        return await prepare_repeater_connection(mc, contact, request.password)


@router.post("/{public_key}/repeater/status", response_model=RepeaterStatusResponse)
async def repeater_status(public_key: str) -> RepeaterStatusResponse:
    """Fetch status telemetry from a repeater (single attempt; 10 s plus 5 s per known hop)."""
    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater(contact)

    lpp_raw = None
    async with radio_manager.radio_operation(
        "repeater_status", pause_polling=True, suspend_auto_fetch=True
    ) as mc:
        # Ensure contact is on radio for routing
        await _ensure_on_radio(mc, contact)

        status = await mc.commands.req_status_sync(
            contact.public_key,
            timeout=contact_timeout_seconds(contact, flood_timeout=10.0),
            min_timeout=5,
        )

        # Best-effort LPP sensor fetch while we still hold the lock
        if status is not None:
            try:
                lpp_raw = await mc.commands.req_telemetry_sync(
                    contact.public_key,
                    timeout=contact_timeout_seconds(contact, flood_timeout=10.0),
                    min_timeout=5,
                )
            except Exception as e:
                logger.debug("LPP sensor fetch failed for %s (non-fatal): %s", public_key[:12], e)

    if status is None:
        raise HTTPException(status_code=422, detail="No status response from repeater")

    response = RepeaterStatusResponse(
        battery_volts=status.get("bat", 0) / 1000.0,
        tx_queue_len=status.get("tx_queue_len", 0),
        noise_floor_dbm=status.get("noise_floor", 0),
        last_rssi_dbm=status.get("last_rssi", 0),
        last_snr_db=status.get("last_snr", 0.0),
        packets_received=status.get("nb_recv", 0),
        packets_sent=status.get("nb_sent", 0),
        airtime_seconds=status.get("airtime", 0),
        rx_airtime_seconds=status.get("rx_airtime", 0),
        uptime_seconds=status.get("uptime", 0),
        sent_flood=status.get("sent_flood", 0),
        sent_direct=status.get("sent_direct", 0),
        recv_flood=status.get("recv_flood", 0),
        recv_direct=status.get("recv_direct", 0),
        flood_dups=status.get("flood_dups", 0),
        direct_dups=status.get("direct_dups", 0),
        full_events=status.get("full_evts", 0),
        recv_errors=status.get("recv_errors"),
    )

    # Record to telemetry history as a JSON blob (best-effort)
    now = int(time.time())
    status_dict = response.model_dump(exclude={"telemetry_history"})

    # Attach scalar LPP sensors to the stored snapshot (same logic as auto-collect)
    if lpp_raw:
        lpp_sensors = []
        for entry in lpp_raw:
            value = entry.get("value", 0)
            if isinstance(value, dict):
                continue
            lpp_sensors.append(
                {
                    "channel": entry.get("channel", 0),
                    "type_name": str(entry.get("type", "unknown")),
                    "value": value,
                }
            )
        if lpp_sensors:
            status_dict["lpp_sensors"] = lpp_sensors

    try:
        await RepeaterTelemetryRepository.record(
            public_key=contact.public_key,
            timestamp=now,
            data=status_dict,
        )

        # Dispatch to fanout modules (e.g. HA MQTT discovery)
        from app.fanout.manager import fanout_manager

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
        logger.warning("Failed to record telemetry history: %s", e)

    # Fetch recent history and embed in response
    try:
        since = now - 30 * 86400  # last 30 days
        rows = await RepeaterTelemetryRepository.get_history(contact.public_key, since)
        response.telemetry_history = [TelemetryHistoryEntry(**row) for row in rows]
    except Exception as e:
        logger.warning("Failed to fetch telemetry history: %s", e)

    return response


@router.get(
    "/{public_key}/repeater/telemetry-history",
    response_model=list[TelemetryHistoryEntry],
)
async def repeater_telemetry_history(public_key: str) -> list[TelemetryHistoryEntry]:
    """Return stored telemetry history for a repeater (read-only, no radio access)."""
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater(contact)

    since = int(time.time()) - 30 * 86400
    rows = await RepeaterTelemetryRepository.get_history(contact.public_key, since)
    return [TelemetryHistoryEntry(**row) for row in rows]


@router.get(
    "/{public_key}/repeater/config-history",
    response_model=list[DeviceConfigHistoryEntry],
)
async def repeater_config_history(
    public_key: str, kind: DeviceConfigKind | None = None
) -> list[DeviceConfigHistoryEntry]:
    """Stored pane snapshots for a repeater, newest first (plan 14; read-only)."""
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater(contact)
    rows = await DeviceConfigHistoryRepository.get_history(contact.public_key, kind)
    return [DeviceConfigHistoryEntry(**row) for row in rows]


@router.post("/{public_key}/repeater/lpp-telemetry", response_model=RepeaterLppTelemetryResponse)
async def repeater_lpp_telemetry(public_key: str) -> RepeaterLppTelemetryResponse:
    """Fetch CayenneLPP sensor telemetry from a repeater (single attempt; 10 s plus 5 s per known hop)."""
    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater_or_sensor(contact)

    async with radio_manager.radio_operation(
        "repeater_lpp_telemetry", pause_polling=True, suspend_auto_fetch=True
    ) as mc:
        await _ensure_on_radio(mc, contact)

        telemetry = await mc.commands.req_telemetry_sync(
            contact.public_key,
            timeout=contact_timeout_seconds(contact, flood_timeout=10.0),
            min_timeout=5,
        )

    if telemetry is None:
        raise HTTPException(status_code=422, detail="No telemetry response from repeater")

    sensors: list[LppSensor] = []
    for entry in telemetry:
        channel = entry.get("channel", 0)
        type_name = str(entry.get("type", "unknown"))
        value = entry.get("value", 0)
        sensors.append(LppSensor(channel=channel, type_name=type_name, value=value))

    # Persist + forward the received telemetry (telemetry only; no messages),
    # so on-receipt readings reach the map overlay and MQTT like the other paths.
    await _record_and_forward_lpp_telemetry(contact, sensors)

    return RepeaterLppTelemetryResponse(sensors=sensors)


@router.post("/{public_key}/repeater/neighbors", response_model=RepeaterNeighborsResponse)
async def repeater_neighbors(public_key: str) -> RepeaterNeighborsResponse:
    """Fetch neighbors from a repeater (single attempt; 10 s plus 5 s per known hop)."""
    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater(contact)

    async with radio_manager.radio_operation(
        "repeater_neighbors", pause_polling=True, suspend_auto_fetch=True
    ) as mc:
        # Ensure contact is on radio for routing
        await _ensure_on_radio(mc, contact)

        neighbors_data = await fetch_neighbours(
            mc,
            contact.public_key,
            timeout=contact_timeout_seconds(contact, flood_timeout=10.0),
            min_timeout=5,
        )

    neighbors: list[NeighborInfo] = []
    if neighbors_data and "neighbours" in neighbors_data:
        for n in neighbors_data["neighbours"]:
            pubkey_prefix = n.get("pubkey", "")
            resolved_contact = await ContactRepository.get_by_key_prefix(pubkey_prefix)
            neighbors.append(
                NeighborInfo(
                    pubkey_prefix=pubkey_prefix,
                    name=resolved_contact.name if resolved_contact else None,
                    snr=n.get("snr", 0.0),
                    last_heard_seconds=n.get("secs_ago", 0),
                )
            )

    reported_count = neighbors_data.get("neighbours_count") if neighbors_data else None

    # Best-effort: persist a signal snapshot for history (X2b). Never fail the
    # response on a persistence error.
    if neighbors_data and neighbors_data.get("neighbours"):
        try:
            await LinkSignalRepository.record_repeater_samples(
                contact.public_key,
                neighbors_data["neighbours"],
                observed_at=int(time.time()),
            )
        except Exception as exc:  # noqa: BLE001 - best-effort telemetry
            logger.warning("Failed to persist neighbor signal snapshot: %s", exc)

    # Forward R's neighbor table to the observer feed, attributed to R (plan
    # [24]). Best-effort: never fail the response on a fanout error.
    if neighbors:
        from app.fanout.manager import fanout_manager

        run_in_background(
            fanout_manager.broadcast_neighbor(
                {
                    "public_key": contact.public_key,
                    "name": contact.name or contact.public_key[:12],
                    "timestamp": int(time.time()),
                    "reported_count": reported_count,
                    "neighbors": [n.model_dump() for n in neighbors],
                }
            )
        )

    return RepeaterNeighborsResponse(neighbors=neighbors, reported_count=reported_count)


@router.get(
    "/{public_key}/repeater/neighbors/history",
    response_model=RepeaterNeighborHistoryResponse,
)
async def repeater_neighbor_history(
    public_key: str, since_hours: int = 720
) -> RepeaterNeighborHistoryResponse:
    """Per-neighbor signal history for a repeater (DB read; no radio needed)."""
    contact = await _resolve_contact_or_404(public_key)
    since_hours = max(1, min(since_hours, 720))
    since = int(time.time()) - since_hours * 3600

    rep_rows = await LinkSignalRepository.get_repeater_history(contact.public_key, since)

    # Group repeater samples by neighbour prefix, preserving first-seen order.
    grouped: dict[str, list[RepeaterSignalSample]] = {}
    for r in rep_rows:
        grouped.setdefault(r["subject_pubkey"], []).append(
            RepeaterSignalSample(observed_at=r["observed_at"], snr=r["snr"], secs_ago=r["secs_ago"])
        )

    prefixes = list(grouped.keys())
    self_rows = await LinkSignalRepository.get_traffic_history_for_subjects(prefixes, since)

    neighbors: list[NeighborHistoryEntry] = []
    for prefix, rep_samples in grouped.items():
        self_samples = [
            SelfSignalSample(observed_at=s["observed_at"], snr=s["snr"], rssi=s["rssi"])
            for s in self_rows
            if s["subject_pubkey"].startswith(prefix)
        ]
        neighbors.append(
            NeighborHistoryEntry(
                neighbor_pubkey=prefix,
                repeater_samples=rep_samples,
                self_samples=self_samples,
            )
        )

    return RepeaterNeighborHistoryResponse(neighbors=neighbors)


@router.post("/{public_key}/repeater/acl", response_model=RepeaterAclResponse)
async def repeater_acl(public_key: str) -> RepeaterAclResponse:
    """Fetch ACL from a repeater (single attempt; 10 s plus 5 s per known hop)."""
    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater_or_sensor(contact)

    async with radio_manager.radio_operation(
        "repeater_acl", pause_polling=True, suspend_auto_fetch=True
    ) as mc:
        # Ensure contact is on radio for routing
        await _ensure_on_radio(mc, contact)

        acl_data = await mc.commands.req_acl_sync(
            contact.public_key,
            timeout=contact_timeout_seconds(contact, flood_timeout=10.0),
            min_timeout=5,
        )

    acl_entries: list[AclEntry] = []
    if acl_data and isinstance(acl_data, list):
        for entry in acl_data:
            pubkey_prefix = entry.get("key", "")
            perm = entry.get("perm", 0)
            resolved_contact = await ContactRepository.get_by_key_prefix(pubkey_prefix)
            acl_entries.append(
                AclEntry(
                    pubkey_prefix=pubkey_prefix,
                    name=resolved_contact.name if resolved_contact else None,
                    permission=perm,
                    permission_name=ACL_PERMISSION_NAMES.get(perm, f"Unknown({perm})"),
                )
            )

    return RepeaterAclResponse(acl=acl_entries)


async def _batch_cli_fetch(
    contact: Contact,
    operation_name: str,
    commands: list[tuple[str, str]],
) -> dict[str, str | None]:
    return await batch_cli_fetch(contact, operation_name, commands)


async def _record_config_snapshot(
    contact: Contact,
    kind: DeviceConfigKind,
    response: BaseModel | dict,
    *,
    exclude: set[str] | None = None,
) -> None:
    """Store the pane response in ``device_config_history`` (plan 14). Never raises.

    Only stored when it differs from the latest snapshot of that kind, so
    ``exclude`` drops fields that change on every fetch (the repeater clock,
    the local owner-info bookkeeping) and would otherwise defeat the dedup.
    A response with every stored field empty means the repeater did not answer
    (CLI timeout), not a config change, so it is not stored.
    """
    data = (
        response
        if isinstance(response, dict)
        else response.model_dump(mode="json", exclude=exclude)
    )
    if all(value is None for value in data.values()):
        return
    try:
        await DeviceConfigHistoryRepository.record(
            contact.public_key,
            kind,
            int(time.time()),
            data,
        )
    except Exception:
        logger.warning(
            "Failed to record %s snapshot for %s", kind, contact.public_key[:12], exc_info=True
        )


@router.post("/{public_key}/repeater/node-info", response_model=RepeaterNodeInfoResponse)
async def repeater_node_info(public_key: str) -> RepeaterNodeInfoResponse:
    """Fetch repeater identity/location info via a small CLI batch."""
    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater(contact)

    results = await _batch_cli_fetch(
        contact,
        "repeater_node_info",
        [
            ("get name", "name"),
            ("get lat", "lat"),
            ("get lon", "lon"),
            ("clock", "clock_utc"),
            ("power", "power"),
        ],
    )
    response = RepeaterNodeInfoResponse(
        **results, power_info=parse_power_reply(results.get("power"))
    )
    # Clock and power are live state, not configuration.
    await _record_config_snapshot(
        contact, "node_info", response, exclude={"clock_utc", "power", "power_info"}
    )
    return response


@router.post("/{public_key}/repeater/radio-settings", response_model=RepeaterRadioSettingsResponse)
async def repeater_radio_settings(public_key: str) -> RepeaterRadioSettingsResponse:
    """Fetch radio settings from a repeater via radio/config CLI commands."""
    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater(contact)

    results = await _batch_cli_fetch(
        contact,
        "repeater_radio_settings",
        [
            ("ver", "firmware_version"),
            ("get radio", "radio"),
            ("get tx", "tx_power"),
            ("get af", "airtime_factor"),
            ("get dutycycle", "duty_cycle_limit"),
            ("get repeat", "repeat_enabled"),
            ("get flood.max", "flood_max"),
        ],
    )
    # `get dutycycle` only exists on firmware >= 1.15. Older nodes fall through to
    # the generic unknown-config handler and reply "??: dutycycle" (or an ERROR
    # string), which extract_response_text passes back verbatim. Drop those so the
    # field reads as unsupported rather than surfacing the sentinel to the UI.
    dc = results.get("duty_cycle_limit")
    if dc is not None:
        dc = dc.strip()
        if dc.startswith("??") or dc.lower().startswith("error"):
            results["duty_cycle_limit"] = None
    response = RepeaterRadioSettingsResponse(**results)
    await _record_config_snapshot(contact, "radio_settings", response)
    return response


@router.post("/{public_key}/repeater/settings/read", response_model=RepeaterSettingsReadResponse)
async def repeater_settings_read(
    public_key: str, request: RepeaterSettingsReadRequest
) -> RepeaterSettingsReadResponse:
    """Read allow-listed editor settings via ``get <verb>`` (admin login needed).

    Only allow-listed keys are read. With no key list, observer-only keys are
    skipped (``repeater_settings.default_read_keys``); they are read only when
    named. Error sentinels (unknown config on older firmware, unsupported
    hardware) come back as None.
    """
    keys = (
        request.settings if request.settings is not None else repeater_settings.default_read_keys()
    )
    try:
        specs = [(key, repeater_settings.get_spec(key)) for key in keys]
    except repeater_settings.SettingValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater(contact)

    results = await _batch_cli_fetch(
        contact,
        "repeater_settings_read",
        [(f"get {spec.verb}", key) for key, spec in specs],
    )
    values = {
        key: (None if repeater_settings.is_error_reply(text) else text)
        for key, text in results.items()
    }
    return RepeaterSettingsReadResponse(values=values)


@router.post("/{public_key}/repeater/settings/set", response_model=RepeaterSettingSetResponse)
async def repeater_settings_set(
    public_key: str, request: RepeaterSettingSetRequest
) -> RepeaterSettingSetResponse:
    """Send ONE allow-listed ``set`` over RF, then read it back with ``get``.

    The setting and value are validated against the allow-list before anything
    touches the radio; an invalid request is rejected with 400 and nothing is
    sent. The read-back always runs (even when the set reply was an error or
    was missed) so the caller sees the value the repeater actually holds.
    """
    try:
        spec, value, command = repeater_settings.build_set_command(request.setting, request.value)
    except repeater_settings.SettingValidationError as exc:
        raise HTTPException(
            status_code=400, detail=f"Invalid setting '{request.setting}': {exc}"
        ) from exc

    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater(contact)

    results = await _batch_cli_fetch(
        contact,
        "repeater_settings_set",
        [(command, "set_reply"), (f"get {spec.verb}", "readback")],
    )
    set_reply = results.get("set_reply")
    readback = results.get("readback")
    status = repeater_settings.classify_result(spec, value, set_reply, readback)
    logger.info(
        "Repeater %s setting %s: %s",
        contact.public_key[:12],
        spec.verb,
        status,
    )
    return RepeaterSettingSetResponse(
        setting=request.setting,
        value=value,
        set_reply=set_reply,
        readback=readback,
        status=status,
        reboot_required=spec.reboot_required,
    )


@router.post(
    "/{public_key}/repeater/advert-intervals", response_model=RepeaterAdvertIntervalsResponse
)
async def repeater_advert_intervals(public_key: str) -> RepeaterAdvertIntervalsResponse:
    """Fetch advertisement intervals from a repeater via CLI commands."""
    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater(contact)

    results = await _batch_cli_fetch(
        contact,
        "repeater_advert_intervals",
        [
            ("get advert.interval", "advert_interval"),
            ("get flood.advert.interval", "flood_advert_interval"),
        ],
    )
    response = RepeaterAdvertIntervalsResponse(**results)
    await _record_config_snapshot(contact, "advert_intervals", response)
    return response


@router.post("/{public_key}/repeater/owner-info", response_model=RepeaterOwnerInfoResponse)
async def repeater_owner_info(public_key: str) -> RepeaterOwnerInfoResponse:
    """Fetch owner info, firmware, and guest password from a repeater.

    Owner info + firmware + name come from the guest-accessible binary request
    (REQ_TYPE_GET_OWNER_INFO / 0x07), which the firmware serves to any logged-in
    client. The guest password is admin-only and still comes from the CLI, so a
    guest sees it blank. See issue #306.
    """
    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater(contact)

    owner = await fetch_repeater_owner_info_binary(contact) or {}

    # Guest password is admin-only; still fetched via CLI (guests get None).
    cli = await _batch_cli_fetch(
        contact,
        "repeater_owner_info",
        [("get guest.password", "guest_password")],
    )

    # Auto-fill the contact's stored owner_info when it is still empty. An existing
    # user-set value is never overwritten; the client prompts to override instead.
    fetched_owner_info = owner.get("owner_info")
    owner_info_updated = False
    if fetched_owner_info:
        owner_info_updated = await ContactRepository.set_owner_info_if_empty(
            contact.public_key, fetched_owner_info
        )

    refreshed = await ContactRepository.get_by_key(contact.public_key)
    stored_owner_info = refreshed.owner_info if refreshed else None
    if owner_info_updated and refreshed:
        await _broadcast_contact_update(refreshed)

    response = RepeaterOwnerInfoResponse(
        owner_info=fetched_owner_info,
        firmware_version=owner.get("firmware_version"),
        name=owner.get("name"),
        guest_password=cli.get("guest_password"),
        stored_owner_info=stored_owner_info,
        owner_info_updated=owner_info_updated,
    )
    await _record_config_snapshot(
        contact,
        "owner_info",
        response,
        exclude={"stored_owner_info", "owner_info_updated", "guest_password"},
    )
    return response


# The firmware's `region` dump is written into a fixed ~160-char buffer
# (CommonCLI::handleRegionCmd -> RegionMap::exportTo(reply, 160)), so large
# region sets get truncated. Flag when the reply lands close to that ceiling.
_REGION_DUMP_CAP = 160


def _is_region_name(name: str) -> bool:
    """Return True if ``name`` is a valid region name (or the wildcard ``*``).

    Mirrors firmware ``RegionMap::is_name_char``: ``-``, ``$``, ``#``, digits, or
    any byte ``>= 'A'``. Crucially this excludes spaces, so a firmware that does
    not support regions (older than v1.10) and replies to `region` with
    ``"Unknown command"`` is rejected here rather than mis-parsed as a region -
    which lets the endpoint fall back to the anon path or an empty result.
    """
    if name == "*":
        return True
    if not name:
        return False
    return all(c in "-$#0123456789" or ord(c) >= 0x41 for c in name)


def _parse_region_dump(text: str) -> tuple[list[RepeaterRegionEntry], bool]:
    """Parse the repeater `region` CLI dump into a structured hierarchy.

    Firmware emits an indented tree (``RegionMap::printChildRegions``), one entry
    per line: ``{depth spaces}{name}{^ if home}{ F if flood-allowed}``. The root
    is the wildcard ``*``. Absence of the trailing `` F`` means flood is denied.

    Lines that are not valid region names are dropped, so an unsupported-command
    reply parses to no entries. Returns the parsed entries and a best-effort
    ``truncated`` flag (the dump is capped at ~160 chars, and a complete dump
    ends every line with a newline).
    """
    truncated = len(text) >= _REGION_DUMP_CAP - 2 or (
        text.strip() != "" and not text.endswith("\n")
    )
    entries: list[RepeaterRegionEntry] = []
    for line in text.split("\n"):
        if line.strip() == "":
            continue
        depth = len(line) - len(line.lstrip(" "))
        content = line.strip()
        flood_allowed = content.endswith(" F")
        if flood_allowed:
            content = content[:-2].rstrip()
        is_home = content.endswith("^")
        if is_home:
            content = content[:-1]
        name = content.strip()
        if not _is_region_name(name):
            continue
        entries.append(
            RepeaterRegionEntry(
                name=name, depth=depth, flood_allowed=flood_allowed, is_home=is_home
            )
        )
    return entries, truncated


def _parse_anon_region_names(names: str) -> list[RepeaterRegionEntry]:
    """Parse the anon regions request's comma-separated flood-allowed names.

    ``req_regions_sync`` returns the firmware's ``exportNamesTo(REGION_DENY_FLOOD)``
    output: a flat, comma-separated list of the region names where flood is
    *allowed* (``*`` is the wildcard). There is no hierarchy or blocked-region
    information in this guest-accessible view, so every entry is depth 0 and
    flood-allowed.
    """
    entries: list[RepeaterRegionEntry] = []
    for raw_name in names.split(","):
        name = raw_name.strip().strip("\x00")
        if not name:
            continue
        entries.append(RepeaterRegionEntry(name=name, depth=0, flood_allowed=True, is_home=False))
    return entries


async def request_anon_region_names(mc, contact: Contact) -> list[str] | None:
    """Send the guest anon regions request over an already-open radio session.

    Ensures the contact is on the radio, settles, then requests its
    flood-allowed region names. Returns the parsed names (wildcard ``*``
    included), or ``None`` if the repeater did not answer (older firmware, out
    of range, add failure). The caller must already hold ``radio_operation``.
    This is the shared per-repeater primitive behind both the single-repeater
    guest fallback and the radio-wide region discovery sweep.
    """
    try:
        await _ensure_on_radio(mc, contact)
        await asyncio.sleep(1.0)  # settle after add_contact
        names = await mc.commands.req_regions_sync(
            contact.public_key,
            timeout=contact_timeout_seconds(contact, flood_timeout=10.0),
            min_timeout=5,
        )
    except Exception as exc:
        logger.debug("anon regions request failed for %s: %s", contact.public_key[:12], exc)
        return None
    if not names:
        return None
    return [entry.name for entry in _parse_anon_region_names(names)]


async def _fetch_anon_flood_allowed_regions(contact: Contact) -> list[RepeaterRegionEntry] | None:
    """Guest-accessible fallback: fetch flood-allowed region names via anon request.

    Returns ``None`` when the repeater does not answer (older firmware, out of
    range) so the caller can leave the pane empty.
    """
    async with radio_manager.radio_operation(
        "repeater_regions_anon", pause_polling=True, suspend_auto_fetch=True
    ) as mc:
        names = await request_anon_region_names(mc, contact)

    if names is None:
        return None
    return [
        RepeaterRegionEntry(name=name, depth=0, flood_allowed=True, is_home=False) for name in names
    ]


@router.post("/{public_key}/repeater/regions", response_model=RepeaterRegionsResponse)
async def repeater_regions(public_key: str) -> RepeaterRegionsResponse:
    """Fetch the repeater's region hierarchy and flood permissions.

    Primary path is the admin CLI `region` dump (full hierarchy + allowed/blocked
    + home; may be truncated by the firmware's ~160-char cap). When the CLI
    returns nothing - e.g. guest access, which cannot run CLI commands - it falls
    back to the guest-accessible anon regions request, which only yields a flat
    list of flood-allowed region names. See issue #309.
    """
    radio_manager.require_connected()
    contact = await _resolve_contact_or_404(public_key)
    _require_repeater(contact)

    results = await _batch_cli_fetch(contact, "repeater_regions", [("region", "regions")])
    raw = results.get("regions")
    entries, truncated = _parse_region_dump(raw or "")
    # The CLI dump always includes the wildcard root, so a non-empty result means
    # the CLI answered. Empty means no CLI reply (guest / timeout) -> try anon.
    if entries:
        response = RepeaterRegionsResponse(
            regions=entries, raw=raw, truncated=truncated, source="cli"
        )
    else:
        anon_entries = await _fetch_anon_flood_allowed_regions(contact)
        if anon_entries is not None:
            response = RepeaterRegionsResponse(
                regions=anon_entries, raw=raw, truncated=False, source="anon"
            )
        else:
            # Nothing usable from either path (unsupported firmware, guest with no
            # anon support, or out of range) -> empty, not a truncated dump.
            response = RepeaterRegionsResponse(regions=[], raw=raw, truncated=False, source="cli")

    # Forward R's region hierarchy to the observer feed, attributed to R (plan
    # [24]). Best-effort: never fail the response on a fanout error.
    if response.regions:
        from app.fanout.manager import fanout_manager

        run_in_background(
            fanout_manager.broadcast_region(
                {
                    "public_key": contact.public_key,
                    "name": contact.name or contact.public_key[:12],
                    "timestamp": int(time.time()),
                    "regions": [r.model_dump() for r in response.regions],
                    "truncated": response.truncated,
                    "source": response.source,
                }
            )
        )

    if response.regions:
        await _record_config_snapshot(contact, "regions", response, exclude={"raw"})
        await store_declared_regions(
            contact.public_key,
            response.source or "cli",
            response.regions,
            truncated=response.truncated,
        )
    return response


async def store_declared_regions(
    public_key: str,
    source: Literal["cli", "anon"],
    regions: list[RepeaterRegionEntry],
    *,
    truncated: bool = False,
) -> None:
    """Keep a region answer the user asked for, for the Scope audit (plan 37, mig _180).

    Called only where an answer already arrived; it never asks a repeater for
    anything. Never raises.
    """
    await RepeaterDeclaredRegionsRepository.upsert(
        public_key,
        source,
        [
            DeclaredRegion(
                name=r.name, depth=r.depth, flood_allowed=r.flood_allowed, is_home=r.is_home
            )
            for r in regions
        ],
        truncated,
        int(time.time()),
    )


def _region_dump_from_cli_reply(command: str, reply: str) -> tuple[list[RepeaterRegionEntry], bool]:
    """The parsed dump when a console command was a bare ``region``, else no entries.

    Only a reply that holds the wildcard root ``*`` counts: the firmware's dump
    always starts with it, so a timeout note or an error line is not taken
    for a region list.
    """
    if command.strip() != "region":
        return [], False
    entries, truncated = _parse_region_dump(reply or "")
    if not any(entry.name == "*" for entry in entries):
        return [], False
    return entries, truncated


@router.post("/{public_key}/command", response_model=CommandResponse)
async def send_repeater_command(public_key: str, request: CommandRequest) -> CommandResponse:
    """Send a CLI command to a repeater, room server, sensor or (1.18+) companion."""
    radio_manager.require_connected()

    contact = await _resolve_contact_or_404(public_key)
    require_server_capable_contact(contact, allowed_types=CLI_CAPABLE_CONTACT_TYPES)
    if is_meshcomod_command_contact(contact.public_key):
        raise HTTPException(status_code=409, detail=MESHCOMOD_COMMAND_CONTACT_DETAIL)
    if contact.type == CONTACT_TYPE_CLIENT and not radio_cli_supported():
        raise HTTPException(
            status_code=409,
            detail=(
                "Sending commands to a companion needs MeshCore companion "
                "firmware 1.18 or newer on your radio"
            ),
        )
    response = await send_contact_cli_command(
        contact,
        request.command,
        operation_name="send_repeater_command",
    )
    if contact.type == CONTACT_TYPE_REPEATER:
        entries, truncated = _region_dump_from_cli_reply(request.command, response.response)
        if entries:
            await store_declared_regions(contact.public_key, "cli", entries, truncated=truncated)
    return response
