"""The bug report summary and the anonymized debug snapshot."""

import json
import logging
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.config import Settings, clear_recent_log_lines, setup_logging
from app.repository.fanout import FanoutConfigRepository
from app.services.radio_runtime import radio_runtime

OWN_KEY = "0d1d00" + "ab" * 28 + "43b8"
CONTACT_KEY = "cd" * 32

SETTINGS = Settings(
    tcp_host="192.168.1.50",
    tcp_port=5000,
    database_path="/home/alice/rtfm/meshcore.db",
    basic_auth_username="adminuser",
    basic_auth_password="basic-s3cret-pw",
)

# Never allowed in the summary, whatever the Anonymize switch says.
NEVER = (
    "basic-s3cret-pw",
    "mqtt-s3cret-pw",
    "brokeruser",
    "52.123456",
    "4.987654",
    "CarolContact",
    "meet at the old mill",
    CONTACT_KEY,
    "123456",  # BLE PIN reported by the radio
)
# Allowed only with Anonymize off.
MASKED = ("192.168.1.50", "alice", "ElektroNode", OWN_KEY, "broker.internal.lan")


@pytest.fixture
async def seeded(test_db, monkeypatch):
    setup_logging()
    clear_recent_log_lines()
    radio_runtime.manager._meshcore = SimpleNamespace(
        is_connected=False,
        self_info={
            "name": "ElektroNode",
            "public_key": OWN_KEY,
            "adv_lat": 52.123456,
            "adv_lon": 4.987654,
        },
    )
    monkeypatch.setattr("app.services.diagnostics.settings", SETTINGS)
    monkeypatch.setattr("app.routers.debug.settings", SETTINGS)
    await FanoutConfigRepository.create(
        config_type="mqtt_private",
        name="CarolContact broker",
        config={
            "broker_host": "broker.internal.lan",
            "username": "brokeruser",
            "password": "mqtt-s3cret-pw",
        },
        scope={"messages": "all", "raw_packets": "all"},
        enabled=False,
    )
    await test_db.conn.execute(
        "INSERT INTO contacts (public_key, name, lat, lon) VALUES (?, ?, ?, ?)",
        (CONTACT_KEY, "CarolContact", 52.123456, 4.987654),
    )
    await test_db.conn.execute(
        "INSERT INTO messages (type, conversation_key, text, received_at) VALUES (?, ?, ?, ?)",
        ("PRIV", CONTACT_KEY, "meet at the old mill", 1_757_500_000),
    )
    await test_db.conn.commit()

    log = logging.getLogger("app.test_diagnostics")
    log.warning("lost 192.168.1.50 for ElektroNode (%s)", OWN_KEY[:12])
    log.error("broker.internal.lan refused mqtt-s3cret-pw at /home/alice/x adv_lat=52.123456")
    yield
    radio_runtime.manager._meshcore = None
    clear_recent_log_lines()


def _values(payload):
    return {line["label"]: line["value"] for line in payload["lines"]}


@pytest.mark.asyncio
@pytest.mark.parametrize("anonymize", ["true", "false"])
async def test_summary_never_holds_private_data(seeded, client, anonymize):
    response = await client.get(f"/api/debug/summary?anonymize={anonymize}")

    assert response.status_code == 200
    text = json.dumps(response.json(), ensure_ascii=False)
    for value in NEVER:
        assert value not in text


@pytest.mark.asyncio
async def test_summary_is_anonymized_by_default(seeded, client):
    payload = (await client.get("/api/debug/summary")).json()

    text = json.dumps(payload, ensure_ascii=False)
    for value in MASKED:
        assert value not in text
    values = _values(payload)
    assert values["link"].startswith("TCP 192.xxx.xxx.x0:5000, ")
    assert values["radio id"] == "0d••••••••b8 (E*********e)"
    assert "path /home/a***e/rtfm/meshcore.db" in values["database"]
    assert "contacts 1 | " in values["rows"]
    assert "messages 1 | " in values["rows"]
    assert values["history"] == "10 Sep 2025 to 10 Sep 2025"
    assert values["errors"].startswith("1 errors, 1 warnings in the last ")


@pytest.mark.asyncio
async def test_summary_shows_addresses_with_anonymize_off(seeded, client):
    values = _values((await client.get("/api/debug/summary?anonymize=false")).json())

    assert values["link"].startswith("TCP 192.168.1.50:5000, ")
    assert values["radio id"] == f"{OWN_KEY} (ElektroNode)"
    assert "path /home/alice/rtfm/meshcore.db" in values["database"]


@pytest.mark.asyncio
async def test_summary_counts_fanouts_by_type_without_names(seeded, client):
    statuses = {
        "a": {"name": "CarolContact", "type": "mqtt_community", "status": "connected"},
        "b": {"name": "Other", "type": "mqtt_community", "status": "connected"},
        "c": {"name": "Map", "type": "map_upload", "status": "error"},
    }
    with patch("app.fanout.manager.fanout_manager.get_statuses", return_value=statuses):
        values = _values((await client.get("/api/debug/summary")).json())

    assert values["fanout"] == (
        "2 connected, 1 error (1 map_upload, 2 mqtt_community), names hidden"
    )


@pytest.mark.asyncio
async def test_snapshot_is_anonymized_by_default(seeded, client):
    payload = (await client.get("/api/debug")).json()

    logs = "\n".join(payload["logs"])
    assert "192.xxx.xxx.x0" in logs
    for value in (*MASKED, OWN_KEY[:12], "mqtt-s3cret-pw", "52.123456"):
        assert value not in logs
    text = json.dumps(payload, ensure_ascii=False)
    assert "192.168.1.50" not in text
    assert "/home/alice" not in text


@pytest.mark.asyncio
async def test_snapshot_keeps_raw_values_with_anonymize_off(seeded, client):
    payload = (await client.get("/api/debug?anonymize=false")).json()

    assert payload["environment"]["tcp_host"] == "192.168.1.50"
    assert any("lost 192.168.1.50 for ElektroNode" in line for line in payload["logs"])


def test_radio_probe_never_keeps_the_ble_pin():
    from app.routers.debug import _sanitize_device_info

    assert _sanitize_device_info({"model": "Heltec", "ble_pin": 123456}) == {"model": "Heltec"}
    assert _sanitize_device_info(None) is None
