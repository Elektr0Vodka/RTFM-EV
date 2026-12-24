"""The short diagnostics block for bug reports, and the masker it shares.

The summary holds no keys (other than the radio's own public key), passwords,
positions, message text or contact names, with Anonymize on or off. It only
reads cached state and the database: nothing is sent to the radio.
"""

import os
import platform
import re
from collections import Counter
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlsplit

from app.config import get_recent_log_lines, settings
from app.diagnostics_mask import Masker, mask_host, mask_name, mask_public_key
from app.repository import StatisticsRepository
from app.repository.fanout import FanoutConfigRepository
from app.routers.health import build_health_data
from app.services.radio_runtime import radio_runtime

# Fanout config fields whose values must not show up in a pasted log.
_SECRET_FIELDS = re.compile(r"pass|secret|token|key|user|email|headers|urls?$", re.IGNORECASE)
_HOST_FIELDS = re.compile(r"host|url", re.IGNORECASE)
_LOG_LEVEL_RE = re.compile(r"^\S+ \S+ - \S+ - (ERROR|CRITICAL|WARNING) - ")
_LOG_LIMIT = 1000


def _strings(value: Any, key: str = "") -> Iterator[tuple[str, str]]:
    """Yield (field name, string) for every string in a fanout config."""
    if isinstance(value, dict):
        for name, item in value.items():
            # Header values keep the "headers" name: any of them can be a credential.
            yield from _strings(item, key if key == "headers" else str(name))
    elif isinstance(value, list):
        for item in value:
            yield from _strings(item, key)
    elif isinstance(value, str) and value:
        yield key, value


def _self_info() -> dict[str, Any]:
    meshcore = getattr(radio_runtime, "meshcore", None)
    info = getattr(meshcore, "self_info", None)
    return info if isinstance(info, dict) else {}


async def _radio_identity() -> tuple[str, str]:
    """The radio's own (name, public key), live or last known."""
    info = _self_info()
    if info.get("public_key"):
        return str(info.get("name") or ""), str(info["public_key"])
    health = await build_health_data(radio_runtime.is_connected, radio_runtime.connection_info)
    identity = health.get("radio_identity")
    if identity is None:
        return "", ""
    data = identity if isinstance(identity, dict) else identity.model_dump()
    return str(data.get("name") or ""), str(data.get("public_key") or "")


async def build_masker() -> Masker:
    """A masker primed with this install's host names, radio identity and secrets."""
    hosts: list[str | None] = [settings.tcp_host, settings.ble_address, platform.node()]
    secrets = [
        settings.basic_auth_username,
        settings.basic_auth_password,
        settings.ble_pin,
        settings.mcp_token,
    ]
    configs = await FanoutConfigRepository.get_all()
    for config in configs:
        for field, value in _strings(config.get("config")):
            if _SECRET_FIELDS.search(field):
                secrets.extend(value.split())
            if _HOST_FIELDS.search(field):
                for part in value.split():
                    try:
                        hosts.append(urlsplit(part).hostname if "://" in part else part)
                    except ValueError:
                        pass
    private = await StatisticsRepository.get_diagnostics_private_values()
    name, public_key = await _radio_identity()
    integration_names = [str(c.get("name") or "") for c in configs]
    return Masker(
        hosts=hosts,
        names=[name],
        public_keys=[public_key],
        secrets=[*secrets, *private.secrets],
        contact_names=[*private.names, *integration_names],
        channel_keys=private.channel_keys,
    )


def _run_mode() -> str:
    if getattr(settings, "ha_addon", False) is True:
        return "Home Assistant add-on"
    if os.path.exists("/.dockerenv") or os.path.exists("/run/.containerenv"):
        return "Docker"
    return f"bare ({platform.system()} {platform.release()})"


def _link_target(anonymize: bool) -> str:
    if settings.connection_type == "tcp":
        host = mask_host(settings.tcp_host) if anonymize else settings.tcp_host
        return f"TCP {host}:{settings.tcp_port}"
    if settings.connection_type == "ble":
        address = settings.ble_address
        if anonymize:
            address = Masker(hosts=[address]).text(address)
        return f"BLE {address}"
    port = settings.serial_port or "auto"
    return f"Serial {Masker().text(port) if anonymize else port}"


def _duration(seconds: int) -> str:
    days, rest = divmod(seconds, 86400)
    hours, minutes = divmod(rest // 60, 60)
    parts = [f"{days} d"] if days else []
    return " ".join([*parts, f"{hours} h", f"{minutes} m"])


def _date(timestamp: int) -> str:
    return datetime.fromtimestamp(timestamp, UTC).strftime("%d %b %Y")


def _count(value: int) -> str:
    return f"{value:,}".replace(",", " ")


def _fanout(statuses: dict[str, Any]) -> str:
    """Counts by state and type. Integration names are never included."""
    entries = [s if isinstance(s, dict) else s.model_dump() for s in statuses.values()]
    if not entries:
        return "none"
    states = Counter(str(e.get("status")) for e in entries)
    types = Counter(str(e.get("type")) for e in entries)
    state_text = ", ".join(f"{states[s]} {s}" for s in sorted(states))
    type_text = ", ".join(f"{types[t]} {t}" for t in sorted(types))
    return f"{state_text} ({type_text}), names hidden"


async def build_summary(anonymize: bool) -> list[dict[str, str]]:
    health = await build_health_data(radio_runtime.is_connected, radio_runtime.connection_info)
    counts = await StatisticsRepository.get_diagnostics_counts()
    name, public_key = await _radio_identity()
    app_info = health["app_info"]
    device = health.get("radio_device_info") or {}
    stats = health.get("radio_stats") or {}

    commit = f" ({app_info['commit_hash']})" if app_info.get("commit_hash") else ""

    radio_parts = [
        device.get("model"),
        " ".join(
            filter(
                None,
                [
                    device.get("firmware_version"),
                    f"({device['firmware_build']})" if device.get("firmware_build") else None,
                ],
            )
        ),
        "meshcomod" if device.get("is_meshcomod") else None,
    ]
    radio = ", ".join(p for p in radio_parts if p) or "unknown (not connected)"

    link = f"{_link_target(anonymize)}, {health['radio_state']}"
    if health["radio_connected"] and stats.get("uptime_secs") is not None:
        link += f", radio up {_duration(int(stats['uptime_secs']))}"

    if public_key:
        key_text = mask_public_key(public_key) if anonymize else public_key
        name_text = mask_name(name) if anonymize else name
        radio_id = f"{key_text} ({name_text})" if name_text else key_text
    else:
        radio_id = "unknown"

    path = settings.database_path
    if anonymize:
        path = Masker().text(path)
    database = (
        f"{health['database_size_mb']} MB, migration _{counts['schema_version']}, path {path}"
    )

    labels = {"raw_packets": "packets", "advert_events": "adverts"}
    rows = " | ".join(f"{labels.get(t, t)} {_count(n)}" for t, n in counts["rows"].items())

    history = "none"
    if counts["oldest"] is not None:
        history = f"{_date(counts['oldest'])} to {_date(counts['newest'])}"

    lines = get_recent_log_lines(_LOG_LIMIT)
    levels = Counter(m.group(1) for line in lines if (m := _LOG_LEVEL_RE.match(line)))
    errors = (
        f"{levels['ERROR'] + levels['CRITICAL']} errors, {levels['WARNING']} warnings "
        f"in the last {len(lines)} log lines"
    )
    if stats.get("errors") is not None:
        errors += f"; radio errors {stats['errors']}"

    values = {
        "app": f"{app_info['version']}{commit}, {_run_mode()}",
        "radio": radio,
        "link": link,
        "radio id": radio_id,
        "fanout": _fanout(health.get("fanout_statuses") or {}),
        "database": database,
        "rows": rows,
        "history": history,
        "errors": errors,
    }
    return [{"label": label, "value": value} for label, value in values.items()]
