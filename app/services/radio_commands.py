import logging
from collections.abc import Awaitable, Callable
from typing import Any

from meshcore import EventType

from app.services.rx_frequency import ask_after_app_start

logger = logging.getLogger(__name__)


class RadioCommandServiceError(RuntimeError):
    """Base error for reusable radio command workflows."""


class PathHashModeUnsupportedError(RadioCommandServiceError):
    """Raised when firmware does not support path hash mode updates."""


class RadioCommandRejectedError(RadioCommandServiceError):
    """Raised when the radio reports an error for a command."""


class KeystoreRefreshError(RadioCommandServiceError):
    """Raised when server-side keystore refresh fails after import."""


class RadioRepeatFrequencyError(RadioCommandServiceError):
    """Raised when a radio update would leave client repeat on an unsupported freq."""


def _freq_allowed_for_repeat(freq_mhz: float, allowed_freqs: list[dict] | None) -> bool:
    """Return whether ``freq_mhz`` falls inside a known client-repeat frequency range.

    ``allowed_freqs`` holds ``{"min": ..., "max": ...}`` entries in kHz, as
    returned by ``get_allowed_repeat_freq()``. Returns False when the list is
    missing or empty (unknown), so callers should only treat that as "blocked"
    when they actually need the guarantee.
    """
    if not allowed_freqs:
        return False
    freq_khz = round(float(freq_mhz) * 1000)
    for entry in allowed_freqs:
        try:
            lower = int(entry.get("min", 0))
            upper = int(entry.get("max", 0))
        except (TypeError, ValueError, AttributeError):
            continue
        if lower <= freq_khz <= upper:
            return True
    return False


async def _query_client_repeat(mc, firmware_ver_code: int | None) -> bool | None:
    """Re-query device info to read back the persisted client-repeat state.

    Returns None when the firmware does not report it (fw ver < 9) or the
    query fails; callers treat None as "unknown/unsupported", never as False.
    """
    if firmware_ver_code is None or firmware_ver_code < 9:
        return None
    try:
        result = await mc.commands.send_device_query()
    except Exception as exc:
        logger.debug("Failed to re-query device info for client repeat: %s", exc)
        return None
    payload = result.payload if result is not None and isinstance(result.payload, dict) else {}
    repeat = payload.get("repeat")
    return repeat if isinstance(repeat, bool) else None


async def refresh_self_info(mc) -> None:
    """Read the radio's settings again before changing one of the shared ones.

    Advert location, multi ACKs, the three telemetry modes and manual add travel in
    one frame (CMD_SET_OTHER_PARAMS). meshcore >= 2.3.20 fills in the settings we do
    not change from the copy it holds, so a change another app made on the same
    radio would be put back to the old value.
    """
    result = await mc.commands.send_appstart()
    if result is None or result.type == EventType.ERROR:
        raise RadioCommandRejectedError("Failed to read the radio's current settings")
    await ask_after_app_start(mc)


async def apply_radio_config_update(
    mc,
    update,
    *,
    path_hash_mode_supported: bool,
    set_path_hash_mode: Callable[[int], None],
    sync_radio_time_fn: Callable[[Any], Awaitable[Any]],
    firmware_ver_code: int | None = None,
    client_repeat: bool | None = None,
    allowed_repeat_freqs: list[dict] | None = None,
    set_client_repeat: Callable[[bool | None], None] | None = None,
    repeat_override: bool | None = None,
) -> None:
    """Apply a validated radio-config update to the connected radio.

    ``repeat_override`` sends that client-repeat value with the radio params
    instead of the current one (temporary radio settings turn repeat off).
    """
    if any(
        value is not None
        for value in (
            update.advert_location_source,
            update.multi_acks_enabled,
            update.telemetry_mode_base,
            update.telemetry_mode_loc,
            update.telemetry_mode_env,
        )
    ):
        await refresh_self_info(mc)

    if update.advert_location_source is not None:
        advert_loc_policy = 0 if update.advert_location_source == "off" else 1
        logger.info(
            "Setting advert location policy to %s",
            update.advert_location_source,
        )
        result = await mc.commands.set_advert_loc_policy(advert_loc_policy)
        if result is not None and result.type == EventType.ERROR:
            raise RadioCommandRejectedError(
                f"Failed to set advert location policy: {result.payload}"
            )

    if update.multi_acks_enabled is not None:
        multi_acks = 1 if update.multi_acks_enabled else 0
        logger.info("Setting multi ACKs to %d", multi_acks)
        result = await mc.commands.set_multi_acks(multi_acks)
        if result is not None and result.type == EventType.ERROR:
            raise RadioCommandRejectedError(f"Failed to set multi ACKs: {result.payload}")

    if update.telemetry_mode_base is not None:
        logger.info("Setting telemetry_mode_base to %d", update.telemetry_mode_base)
        result = await mc.commands.set_telemetry_mode_base(update.telemetry_mode_base)
        if result is not None and result.type == EventType.ERROR:
            raise RadioCommandRejectedError(
                f"Failed to set telemetry mode (base): {result.payload}"
            )

    if update.telemetry_mode_loc is not None:
        logger.info("Setting telemetry_mode_loc to %d", update.telemetry_mode_loc)
        result = await mc.commands.set_telemetry_mode_loc(update.telemetry_mode_loc)
        if result is not None and result.type == EventType.ERROR:
            raise RadioCommandRejectedError(
                f"Failed to set telemetry mode (location): {result.payload}"
            )

    if update.telemetry_mode_env is not None:
        logger.info("Setting telemetry_mode_env to %d", update.telemetry_mode_env)
        result = await mc.commands.set_telemetry_mode_env(update.telemetry_mode_env)
        if result is not None and result.type == EventType.ERROR:
            raise RadioCommandRejectedError(
                f"Failed to set telemetry mode (environment): {result.payload}"
            )

    if update.name is not None:
        logger.info("Setting radio name to %s", update.name)
        await mc.commands.set_name(update.name)

    if update.lat is not None or update.lon is not None:
        current_info = mc.self_info
        lat = update.lat if update.lat is not None else current_info.get("adv_lat", 0.0)
        lon = update.lon if update.lon is not None else current_info.get("adv_lon", 0.0)
        logger.info("Setting radio coordinates")
        await mc.commands.set_coords(lat=lat, lon=lon)

    if update.tx_power is not None:
        logger.info("Setting TX power to %d dBm", update.tx_power)
        await mc.commands.set_tx_power(val=update.tx_power)

    if update.radio is not None:
        supports_repeat = firmware_ver_code is not None and firmware_ver_code >= 9
        repeat_kwargs: dict[str, int] = {}
        if supports_repeat:
            current_repeat = bool(client_repeat) if repeat_override is None else repeat_override
            # Only block pre-emptively when we actually have a queried allow-list
            # to check against; otherwise let the firmware's own validation run
            # (surfaced as RadioCommandRejectedError below) rather than guessing.
            if (
                current_repeat
                and allowed_repeat_freqs
                and not _freq_allowed_for_repeat(update.radio.freq, allowed_repeat_freqs)
            ):
                raise RadioRepeatFrequencyError(
                    "Client repeat is currently on and "
                    f"{update.radio.freq:.3f} MHz is not an allowed repeat frequency. "
                    "Disable client repeat before changing to this frequency, or pick "
                    "a frequency the firmware allows for repeat."
                )
            # Firmware treats a missing repeat byte as 0 and persists that, so we
            # must always send the current on-device value explicitly (fw >= 9).
            repeat_kwargs["repeat"] = 1 if current_repeat else 0

        logger.info(
            "Setting radio params: freq=%f MHz, bw=%f kHz, sf=%d, cr=%d%s",
            update.radio.freq,
            update.radio.bw,
            update.radio.sf,
            update.radio.cr,
            f", repeat={repeat_kwargs['repeat']}" if repeat_kwargs else "",
        )
        result = await mc.commands.set_radio(
            freq=update.radio.freq,
            bw=update.radio.bw,
            sf=update.radio.sf,
            cr=update.radio.cr,
            **repeat_kwargs,
        )
        if result is not None and result.type == EventType.ERROR:
            raise RadioCommandRejectedError(f"Failed to set radio params: {result.payload}")

        if supports_repeat and set_client_repeat is not None:
            refreshed_repeat = await _query_client_repeat(mc, firmware_ver_code)
            set_client_repeat(refreshed_repeat)

    if update.path_hash_mode is not None:
        if not path_hash_mode_supported:
            raise PathHashModeUnsupportedError("Firmware does not support path hash mode setting")

        logger.info("Setting path hash mode to %d", update.path_hash_mode)
        result = await mc.commands.set_path_hash_mode(update.path_hash_mode)
        if result is not None and result.type == EventType.ERROR:
            raise RadioCommandRejectedError(f"Failed to set path hash mode: {result.payload}")
        set_path_hash_mode(update.path_hash_mode)

    await sync_radio_time_fn(mc)

    # Commands like set_name() write to flash but don't update cached self_info.
    # send_appstart() forces a fresh SELF_INFO so the response reflects changes.
    await mc.commands.send_appstart()
    await ask_after_app_start(mc)


async def import_private_key_and_refresh_keystore(
    mc,
    key_bytes: bytes,
    *,
    export_and_store_private_key_fn: Callable[[Any], Awaitable[bool]],
) -> None:
    """Import a private key and refresh the in-memory keystore immediately."""
    result = await mc.commands.import_private_key(key_bytes)
    if result.type == EventType.ERROR:
        raise RadioCommandRejectedError(f"Failed to import private key: {result.payload}")

    keystore_refreshed = await export_and_store_private_key_fn(mc)
    if not keystore_refreshed:
        logger.warning("Keystore refresh failed after import, retrying once")
        keystore_refreshed = await export_and_store_private_key_fn(mc)

    if not keystore_refreshed:
        raise KeystoreRefreshError(
            "Private key imported on radio, but server-side keystore refresh failed. "
            "Reconnect to apply the new key for DM decryption."
        )
