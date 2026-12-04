"""Observer poll reading ingest: wire format, signatures, receiver rules, storage.

The signed vectors are the observer firmware's own test vectors, copied from
Dutch-MeshCore/MeshCore ``origin/dmc-observer-poll-dev`` (23e685f1)
``scripts/tests/test_verify_poll_claim.py``: built by the firmware's
buildReadingJson / buildPollKeyJson and signed with its ed25519 library. Node
key from a seed of 32 bytes 0x42, polling key from 32 bytes 0x43.

Nothing here touches MQTT or the radio.
"""

import copy
import json
from datetime import UTC, datetime

import pytest
from fastapi import HTTPException

from app.fanout.observer_poll import ObserverPollModule, observer_poll_topics
from app.repository import ContactRepository
from app.repository.observer_poll import ObserverPollRepository
from app.repository.repeater_telemetry import RepeaterTelemetryRepository
from app.routers.fanout import _enforce_scope, _validate_observer_poll_config
from app.services import observer_poll_ingest as ingest
from app.services.observer_poll_format import (
    ParseError,
    check_binding,
    check_reading,
    parse_strict,
    reading_signed_bytes,
    reading_to_history_data,
)

TELEMETRY = json.loads(
    r"""{"v":2,"origin":"Bench","origin_id":"2152F8D19B791D24453242E15F2EAB6CB7CFFA7B6A5ED30097960E069881DB12","timestamp":"2025-11-28T14:26:43.000000+00:00","plugin":"meshcore.observer_fw/test","readings":[{"node_id":"cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd","battery_mv":3940,"source":"poll","reply_hops":0,"method":"telemetry","sampled_at":"2025-11-28T14:26:40.000000+00:00","snr":9.2,"rssi":-87,"temperature_c":16.5,"lpp":"0174018a016700a5","tag":1764339990,"packet_hash":"1021324354657687","poll_key":"22fc297792f0b6ffc0bfcfdb7edb0c0aa14e025a365ec0e342e86e3829cb74b6","access":"read_only","key":"password","requested":true}],"sig":"ec6eaf01839d4bb6d97bac2fee7f2b358a670bed6e2ef1bd19ba8ab65c1bde6db417e9a434184b15b345837baa41429889bd80dba75e9d6c24d26f4056333709"}"""
)
STATUS = json.loads(
    r"""{"v":1,"origin":"Bench","origin_id":"2152F8D19B791D24453242E15F2EAB6CB7CFFA7B6A5ED30097960E069881DB12","timestamp":"2025-11-28T14:26:43.000000+00:00","plugin":"meshcore.observer_fw/test","readings":[{"node_id":"0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a","battery_mv":4038,"source":"poll","reply_hops":0,"method":"status","sampled_at":"2025-11-28T14:26:40.000000+00:00","snr":-6.5,"rssi":-101,"stats":{"uptime_secs":788089,"noise_floor":-116,"last_rssi":-114,"last_snr":1.25,"tx_queue":0,"packets_recv":81234,"packets_sent":20276,"recv_flood":76198,"recv_direct":5012,"sent_flood":19211,"sent_direct":1065,"tx_air_secs":18301,"rx_air_secs":73835,"flood_dups":56298,"direct_dups":36,"recv_errors":28074,"err_events":2},"tag":1764339991,"packet_hash":"A0A1A2A3A4A5A6A7","poll_key":"22fc297792f0b6ffc0bfcfdb7edb0c0aa14e025a365ec0e342e86e3829cb74b6","requested":false}],"sig":"f4cbef22d405b8d9417a46619413d7193679cb0784807090c7dc160c3551cb0ca240f27b45a53f0e422a91a7b808543447a0db9408fa1f0ba39e2ab43dd1470f"}"""
)
BINDING = json.loads(
    r"""{"v":1,"origin":"Bench","origin_id":"2152F8D19B791D24453242E15F2EAB6CB7CFFA7B6A5ED30097960E069881DB12","timestamp":"2025-11-28T14:26:40.000000+00:00","plugin":"meshcore.observer_fw/test","poll_key":"22fc297792f0b6ffc0bfcfdb7edb0c0aa14e025a365ec0e342e86e3829cb74b6","poll_key_sig":"6a99547566335ee9a57506f3c0a8dfff3cd6cac7f71989c8b9ea11ee68d2c0472f3db69db14e6dd97020bbb2042f5794ef2a4d7c20e09ee453ee0f58c3255b06","sig":"9988bd02f81e9ad1ea53e86b66f49f5fa9bcb4490702f246f582289117aa8c6a8373ea5382060dbfc23e4c36cf8c5f956455c714be3f7cb82973651c77daed08"}"""
)
# A reading from a build that signed corescope-reading/v1 (no poll_key, access, key).
LEGACY_TELEMETRY = json.loads(
    r"""{"v":2,"origin":"Bench","origin_id":"2152F8D19B791D24453242E15F2EAB6CB7CFFA7B6A5ED30097960E069881DB12","timestamp":"2025-11-28T14:26:43.000000+00:00","plugin":"meshcore.observer_fw/test","readings":[{"node_id":"cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd","battery_mv":3940,"source":"poll","reply_hops":0,"method":"telemetry","sampled_at":"2025-11-28T14:26:40.000000+00:00","snr":9.2,"rssi":-87,"temperature_c":16.5,"lpp":"0174018a016700a5","tag":1764339990,"packet_hash":"1021324354657687","requested":true}],"sig":"37ada91788f562f15f9e4f6b577633eff2b88de8fcc910ac07d85bd861b1bc257a45a3da4c9fb7dc7fad249bcc388c1e3d162c4aa4a9183704d743bb47339801"}"""
)
POLL_KEY = "22fc297792f0b6ffc0bfcfdb7edb0c0aa14e025a365ec0e342e86e3829cb74b6"
ORIGIN = TELEMETRY["origin_id"].lower()
TARGET_TELEMETRY = "cd" * 32
TARGET_STATUS = "0a" * 32
NOW = datetime(2025, 11, 28, 14, 30, tzinfo=UTC).timestamp()


def _wire(msg: dict) -> bytes:
    return json.dumps(msg, separators=(",", ":")).encode()


def _with_reading(msg: dict, **fields) -> dict:
    out = copy.deepcopy(msg)
    out["readings"][0].update(fields)
    return out


# ── Wire format and signatures ─────────────────────────────────────────


class TestFormat:
    def test_firmware_readings_verify(self):
        for msg in (TELEMETRY, STATUS):
            reading, reason = check_reading(msg, now=NOW)
            assert reason is None
            assert reading is not None
            assert reading.origin_id == ORIGIN

    def test_signed_bytes_match_the_firmware_shape(self):
        signed = reading_signed_bytes(TELEMETRY).decode()
        assert signed.startswith("corescope-reading/v2|2|2152f8d1")
        assert signed.endswith(
            "|3940|165|92|-87|0|1764339990|1021324354657687|0174018a016700a5||1|"
            + POLL_KEY
            + "|read_only|password"
        )
        assert "last_snr=125," in reading_signed_bytes(STATUS).decode()

    def test_reencoded_reading_still_verifies(self):
        msg = json.loads(json.dumps(TELEMETRY, indent=2, sort_keys=True))
        msg["origin_id"] = msg["origin_id"].lower()
        assert check_reading(msg, now=NOW)[1] is None

    def test_unsigned_fields_may_change(self):
        msg = copy.deepcopy(TELEMETRY)
        msg["origin"] = "Renamed"
        msg["plugin"] = "x/y"
        msg["readings"][0]["source"] = "other"
        assert check_reading(msg, now=NOW)[1] is None

    @pytest.mark.parametrize(
        "field,value",
        [
            ("battery_mv", 3941),
            ("temperature_c", 16.6),
            ("snr", 9.3),
            ("rssi", -86),
            ("lpp", "0174018a"),
            ("access", "guest"),
            ("key", "own"),
            ("poll_key", "ab" * 32),
            ("requested", False),
            ("sampled_at", "2025-11-28T14:26:41.000000+00:00"),
        ],
    )
    def test_bad_signature_after_tampering(self, field, value):
        _, reason = check_reading(_with_reading(TELEMETRY, **{field: value}), now=NOW)
        assert reason == "signature does not match"

    def test_tampered_stat_breaks_signature(self):
        msg = copy.deepcopy(STATUS)
        msg["readings"][0]["stats"]["uptime_secs"] += 1
        assert check_reading(msg, now=NOW)[1] == "signature does not match"

    @pytest.mark.parametrize("literal", ["NaN", "Infinity", "-Infinity", "1e400"])
    def test_strict_parse_refuses_non_finite(self, literal):
        text = _wire(TELEMETRY).decode().replace('"rssi":-87', '"rssi":' + literal, 1)
        with pytest.raises(ParseError):
            parse_strict(text)

    def test_strict_parse_refuses_duplicate_keys(self):
        text = _wire(TELEMETRY).decode().replace('"snr":9.2', '"snr":1.0,"snr":9.2', 1)
        with pytest.raises(ParseError):
            parse_strict(text)

    @pytest.mark.parametrize(
        "field,value", [("temperature_c", 16.51), ("snr", 9.24), ("snr", 9.2000001), ("snr", 31.0)]
    )
    def test_finer_precision_is_refused(self, field, value):
        _, reason = check_reading(_with_reading(TELEMETRY, **{field: value}), now=NOW)
        assert reason is not None and "one decimal" in reason

    def test_finer_last_snr_is_refused(self):
        msg = copy.deepcopy(STATUS)
        msg["readings"][0]["stats"]["last_snr"] = 1.255
        _, reason = check_reading(msg, now=NOW)
        assert reason is not None and "wire precision" in reason

    @pytest.mark.parametrize(
        "fields",
        [
            {"access": "admin"},
            {"requested": 1},
            {"reply_hops": -1},
            {"poll_key": "xyz"},
            {"method": "other"},
            {"packet_hash": "12"},
        ],
    )
    def test_malformed_fields_are_refused(self, fields):
        _, reason = check_reading(_with_reading(TELEMETRY, **fields), now=NOW)
        assert reason is not None and reason != "signature does not match"

    def test_access_without_key_is_refused(self):
        msg = copy.deepcopy(TELEMETRY)
        del msg["readings"][0]["key"]
        assert check_reading(msg, now=NOW)[1] == "access and key must appear together"

    def test_legacy_v1_signature_format_is_refused(self):
        assert check_reading(LEGACY_TELEMETRY, now=NOW)[1] == "legacy v1 signature format"

    def test_freshness_is_judged_on_sampled_at(self):
        assert check_reading(TELEMETRY, now=NOW + 3600)[1] == "too old"
        assert check_reading(TELEMETRY, now=NOW - 3600)[1] == "in the future"
        # timestamp is not what counts: within the hour of sampled_at it is fresh.
        assert check_reading(TELEMETRY, now=NOW + 3000)[1] is None

    def test_mixed_message_is_not_a_reading(self):
        msg = copy.deepcopy(TELEMETRY)
        msg["poll_key_sig"] = BINDING["poll_key_sig"]
        assert check_reading(msg, now=NOW)[1] == "not a reading"
        assert check_binding(msg, now=NOW)[1] == "not a binding"

    def test_binding_verifies_with_both_keys(self):
        binding, reason = check_binding(BINDING, now=NOW)
        assert reason is None and binding is not None
        assert binding.poll_key == POLL_KEY
        # Retained: an old binding is still valid.
        assert check_binding(BINDING, now=NOW + 400 * 86400)[1] is None

    def test_future_binding_is_refused(self):
        early = datetime(2025, 11, 28, tzinfo=UTC).timestamp()
        assert check_binding(BINDING, now=early)[1] == "in the future"

    def test_binding_needs_both_signatures(self):
        swapped = copy.deepcopy(BINDING)
        swapped["poll_key_sig"] = swapped["sig"]
        assert check_binding(swapped, now=NOW)[1] == "poll_key_sig does not match"
        node = copy.deepcopy(BINDING)
        node["sig"] = node["poll_key_sig"]
        assert check_binding(node, now=NOW)[1] == "signature does not match"
        other_key = copy.deepcopy(BINDING)
        other_key["poll_key"] = "ab" * 32
        assert check_binding(other_key, now=NOW)[1] == "poll_key_sig does not match"


class TestHistoryMapping:
    def test_status_reading_maps_to_rf_field_names(self):
        reading, _ = check_reading(STATUS, now=NOW)
        data = reading_to_history_data(reading)
        assert data["battery_volts"] == pytest.approx(4.038)
        assert data["uptime_seconds"] == 788089
        assert data["noise_floor_dbm"] == -116
        assert data["last_snr_db"] == 1.25
        assert data["packets_received"] == 81234
        assert data["airtime_seconds"] == 18301
        assert data["rx_airtime_seconds"] == 73835
        assert data["full_events"] == 2
        assert data["recv_errors"] == 28074
        assert "lpp_sensors" not in data

    def test_telemetry_reading_decodes_lpp(self):
        reading, _ = check_reading(TELEMETRY, now=NOW)
        data = reading_to_history_data(reading)
        assert data["battery_volts"] == pytest.approx(3.94)
        by_type = {s["type_name"]: s["value"] for s in data["lpp_sensors"]}
        assert by_type["voltage"] == pytest.approx(3.94)
        assert by_type["temperature"] == pytest.approx(16.5)
        assert "uptime_seconds" not in data


# ── Ingest and storage ─────────────────────────────────────────────────


async def _add_repeaters():
    for key in (TARGET_TELEMETRY, TARGET_STATUS):
        await ContactRepository.upsert({"public_key": key, "name": "Rep", "type": 2, "flags": 0})


class TestIngest:
    async def test_reading_of_unknown_repeater_is_not_stored(self, test_db):
        outcome, _ = await ingest.ingest_message(_wire(TELEMETRY), now=NOW)
        assert outcome == ingest.UNKNOWN_TARGET
        assert await RepeaterTelemetryRepository.get_latest(TARGET_TELEMETRY) is None

    async def test_companion_target_is_not_stored(self, test_db):
        await ContactRepository.upsert(
            {"public_key": TARGET_TELEMETRY, "name": "C", "type": 1, "flags": 0}
        )
        outcome, _ = await ingest.ingest_message(_wire(TELEMETRY), now=NOW)
        assert outcome == ingest.UNKNOWN_TARGET

    async def test_reading_is_stored_with_provenance(self, test_db):
        await _add_repeaters()
        assert (await ingest.ingest_message(_wire(BINDING), now=NOW))[0] == ingest.BINDING_STORED
        outcome, _ = await ingest.ingest_message(_wire(TELEMETRY), now=NOW)
        assert outcome == ingest.STORED
        row = await RepeaterTelemetryRepository.get_latest(TARGET_TELEMETRY)
        assert row["timestamp"] == int(datetime(2025, 11, 28, 14, 26, 40, tzinfo=UTC).timestamp())
        data = row["data"]
        assert data["source"] == "observer_poll"
        assert data["battery_volts"] == pytest.approx(3.94)
        obs = data["observer"]
        assert obs["origin_id"] == ORIGIN
        assert obs["name"] == "Bench"
        assert obs["snr"] == 9.2 and obs["rssi"] == -87
        assert obs["access"] == "read_only" and obs["key"] == "password"
        assert obs["poll_key"] == POLL_KEY
        assert obs["poll_key_status"] == "verified"

        observers = await ObserverPollRepository.list_observers()
        assert len(observers) == 1
        assert observers[0]["poll_key"] == POLL_KEY
        assert observers[0]["readings_accepted"] == 1
        assert observers[0]["target_count"] == 1

    async def test_reading_without_binding_shows_key_unverified(self, test_db):
        await _add_repeaters()
        assert (await ingest.ingest_message(_wire(STATUS), now=NOW))[0] == ingest.STORED
        row = await RepeaterTelemetryRepository.get_latest(TARGET_STATUS)
        assert row["data"]["observer"]["poll_key_status"] == "unverified"
        assert row["data"]["uptime_seconds"] == 788089

    async def test_replay_is_dropped_per_observer_and_target(self, test_db):
        await _add_repeaters()
        assert (await ingest.ingest_message(_wire(TELEMETRY), now=NOW))[0] == ingest.STORED
        # Same reading again (another broker, or a replay): dropped.
        assert (await ingest.ingest_message(_wire(TELEMETRY), now=NOW))[0] == ingest.REPLAY
        # Another target from the same observer with the same sampled_at is fine.
        assert (await ingest.ingest_message(_wire(STATUS), now=NOW))[0] == ingest.STORED
        rows = await RepeaterTelemetryRepository.get_history(TARGET_TELEMETRY, 0)
        assert len(rows) == 1

    async def test_bad_signature_is_rejected_and_not_stored(self, test_db):
        await _add_repeaters()
        forged = _with_reading(TELEMETRY, battery_mv=4200)
        outcome, reason = await ingest.ingest_message(_wire(forged), now=NOW)
        assert outcome == ingest.REJECTED
        assert reason == "signature does not match"
        assert await RepeaterTelemetryRepository.get_latest(TARGET_TELEMETRY) is None

    async def test_nan_and_finer_precision_are_rejected(self, test_db):
        await _add_repeaters()
        nan = _wire(TELEMETRY).decode().replace('"snr":9.2', '"snr":NaN', 1)
        assert (await ingest.ingest_message(nan, now=NOW))[0] == ingest.REJECTED
        finer = _with_reading(TELEMETRY, temperature_c=16.51)
        assert (await ingest.ingest_message(_wire(finer), now=NOW))[0] == ingest.REJECTED
        assert await RepeaterTelemetryRepository.get_latest(TARGET_TELEMETRY) is None

    async def test_future_binding_is_rejected(self, test_db):
        early = datetime(2025, 11, 28, tzinfo=UTC).timestamp()
        outcome, reason = await ingest.ingest_message(_wire(BINDING), now=early)
        assert outcome == ingest.REJECTED and reason == "in the future"
        assert await ObserverPollRepository.list_observers() == []

    async def test_older_binding_does_not_replace_newer(self, test_db):
        assert (await ingest.ingest_message(_wire(BINDING), now=NOW))[0] == ingest.BINDING_STORED
        assert (await ingest.ingest_message(_wire(BINDING), now=NOW))[0] == ingest.BINDING_NOT_NEWER

    async def test_allowlist_limits_observers(self, test_db):
        await _add_repeaters()
        other = frozenset({"ab" * 32})
        outcome, _ = await ingest.ingest_message(_wire(TELEMETRY), allowed_observers=other, now=NOW)
        assert outcome == ingest.NOT_ALLOWED
        outcome, _ = await ingest.ingest_message(
            _wire(TELEMETRY), allowed_observers=frozenset({ORIGIN}), now=NOW
        )
        assert outcome == ingest.STORED

    async def test_claims_are_ignored(self, test_db):
        claim = {"v": 2, "origin_id": TELEMETRY["origin_id"], "nodes": []}
        assert (await ingest.ingest_message(_wire(claim), now=NOW))[0] == ingest.IGNORED_KIND

    async def test_module_counts_outcomes_without_raising(self, test_db):
        module = ObserverPollModule("cfg", {"broker_host": "h"}, name="t")
        assert await module.handle_payload(b"not json") == ingest.REJECTED
        assert await module.handle_payload(12) == ingest.REJECTED
        assert module.counters[ingest.REJECTED] == 2


# ── Config ─────────────────────────────────────────────────────────────


class TestConfig:
    def test_topics(self):
        assert observer_poll_topics({}) == ["meshcore/+/+/telemetry", "meshcore/+/+/pollkey"]
        assert observer_poll_topics({"topic_prefix": "mesh/", "iata": "ams"}) == [
            "mesh/AMS/+/telemetry",
            "mesh/AMS/+/pollkey",
        ]

    def test_validation_normalizes(self):
        config = {
            "broker_host": " broker.local ",
            "iata": "ams",
            "observers": [ORIGIN.upper(), "", ORIGIN],
        }
        _validate_observer_poll_config(config)
        assert config["broker_host"] == "broker.local"
        assert config["broker_port"] == 1883
        assert config["iata"] == "AMS"
        assert config["transport"] == "tcp"
        assert config["topic_prefix"] == "meshcore"
        assert config["observers"] == [ORIGIN]

    @pytest.mark.parametrize(
        "config",
        [
            {},
            {"broker_host": "h", "iata": "AMSX"},
            {"broker_host": "h", "observers": ["zz"]},
            {"broker_host": "h", "topic_prefix": "a/#"},
            {"broker_host": "h", "transport": "udp"},
            {"broker_host": "h", "broker_port": 0},
        ],
    )
    def test_validation_rejects(self, config):
        with pytest.raises(HTTPException):
            _validate_observer_poll_config(config)

    def test_scope_is_receive_only(self):
        assert _enforce_scope("observer_poll", {"messages": "all"}) == {
            "messages": "none",
            "raw_packets": "none",
        }
