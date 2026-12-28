"""Pytest configuration and shared fixtures."""

import os
import shutil
import tempfile
from pathlib import Path

import httpx
import pytest

from app.database import Database

# Use an isolated file-backed SQLite DB for tests that import app.main/TestClient.
# This must be set before app.config/app.database are imported, otherwise the global
# Database instance will bind to the default runtime DB (data/meshcore.db).
_TEST_DB_DIR = Path(tempfile.mkdtemp(prefix="meshcore-pytest-"))
_TEST_DB_PATH = _TEST_DB_DIR / "meshcore.db"
os.environ.setdefault("MESHCORE_DATABASE_PATH", str(_TEST_DB_PATH))


@pytest.fixture(scope="session", autouse=True)
def cleanup_test_db_dir():
    """Clean up temporary pytest DB directory after the test session."""
    yield
    shutil.rmtree(_TEST_DB_DIR, ignore_errors=True)


@pytest.fixture(autouse=True)
def _reset_radio_stats_buffers():
    """Clear the in-memory radio-stats buffers between tests.

    ``_battery_samples``/``_noise_floor_samples``/``_latest_stats`` are module
    globals in ``app.services.radio_stats``. Without a reset, a sample recorded
    by one test (e.g. a 4100 mV battery reading) bleeds into another test's
    ``/api/statistics/*`` response, since that endpoint merges these in-memory
    samples with the DB. The collision only shows up when pytest-xdist happens
    to schedule the two tests onto the same worker, making it flaky.
    """
    from app.services import radio_stats

    radio_stats._battery_samples.clear()
    radio_stats._noise_floor_samples.clear()
    radio_stats._latest_stats.clear()
    yield
    radio_stats._battery_samples.clear()
    radio_stats._noise_floor_samples.clear()
    radio_stats._latest_stats.clear()


@pytest.fixture(autouse=True)
def _fresh_radio_operation_lock():
    """Give every test its own ``radio_manager`` operation lock.

    The lock lives on the module-global ``radio_manager`` and is created
    lazily. An ``asyncio.Lock`` binds to the event loop of the first
    contended ``acquire``, and each async test runs in a new loop, so a lock
    left over from an earlier test on the same xdist worker makes the next
    contended acquire raise "is bound to a different event loop" (seen in
    ``test_concurrent_sends_to_same_channel_both_succeed``). Per-file
    save/restore fixtures only put that same bound lock back.
    """
    from app.radio import radio_manager

    radio_manager._operation_lock = None
    yield
    radio_manager._operation_lock = None


@pytest.fixture(autouse=True)
def _reset_channel_option_state():
    """Start each test without the choice of an earlier connection.

    Whether the radio keeps its channels is chosen once per connection and kept on the
    global ``radio_manager``. When a test without a database makes that choice, it is
    "keep", and the next test on the same worker would run with it.
    """
    from app.radio import radio_manager
    from app.services import channel_put_back

    def _reset() -> None:
        radio_manager.forget_kept_slots()
        channel_put_back.forget_connection()

    _reset()
    yield
    _reset()


@pytest.fixture(autouse=True)
def _reset_new_node_notify_state():
    """Reset new-node notification batching/warm-up state between tests.

    ``app.services.new_node_notify`` holds module-level batch/warm-up state
    (pending nodes, the debounce task, the warm-up deadline). Without a
    reset, a pending batch or an armed warm-up from one test would bleed
    into the next.
    """
    from app.services import new_node_notify

    new_node_notify.reset_state()
    yield
    new_node_notify.reset_state()


@pytest.fixture(autouse=True)
def _reset_ingest_limits():
    """Start each test with fresh ingest limits.

    The hourly count of new contacts, the contacts waiting for a search of old
    direct messages, the cached shared secrets and the log throttles are module
    state; without a reset one test's packets would count against the next.
    """
    from app import decoder, packet_processor
    from app.services.ingest_guard import ingest_guard

    def _reset() -> None:
        ingest_guard.reset()
        packet_processor.reset_auto_scan_state()
        decoder.reset_shared_secret_cache()
        for throttle in (
            decoder._location_warning,
            decoder._signature_error_warning,
            packet_processor._unparsed_warning,
            packet_processor._bad_signature_warning,
        ):
            throttle.reset()

    _reset()
    yield
    _reset()


@pytest.fixture(autouse=True)
def _no_send_spacing():
    """Turn send spacing off and start each test with fresh send history.

    The send slot holds an ``asyncio.Lock`` (bound per event loop) and the
    time of the last send; without a reset a test would wait for a send made
    by an earlier test. Tests of the spacing itself turn it back on.

    Saved and restored by hand: requesting ``monkeypatch`` from an autouse
    fixture moves its undo after xunit ``teardown_method`` hooks, which then
    see another test's patches still in place.
    """
    from app.services import send_pacer

    async def _gap_off() -> int:
        return 0

    original = send_pacer._read_gap_seconds
    send_pacer.reset()
    send_pacer._read_gap_seconds = _gap_off
    yield
    send_pacer._read_gap_seconds = original
    send_pacer.reset()


@pytest.fixture
async def test_db():
    """Create an in-memory test database with schema + migrations."""
    from app.event_sources import sources as event_source_reads
    from app.lan_observer import chat as lan_chat
    from app.lan_observer import counts as lan_counts
    from app.lan_observer import filters as lan_filters
    from app.lan_observer import mesh as lan_mesh
    from app.lan_observer import reports as lan_reports
    from app.lan_observer import repository as lan_observer
    from app.mcp_server import queries as mcp_queries
    from app.perf import sampler as perf_sampler
    from app.perf import snapshot as perf_snapshot
    from app.repository import (
        advert_events,
        advert_links,
        airtime_history,
        analyzer_names,
        antenna_register,
        antenna_tests,
        battery_history,
        bookmarks,
        bot_lists,
        channels,
        chat_words,
        communities,
        companion_filter,
        completed_traces,
        contact_radio_profiles,
        contact_radio_sightings,
        contact_snmp,
        contact_telemetry,
        contacts,
        dashboards,
        declared_regions,
        device_config_history,
        display,
        distress,
        event_attachments,
        event_impact,
        event_marks,
        event_sources,
        external_map,
        filter_profiles,
        filter_stats,
        fleet,
        fleet_config,
        fleet_vault,
        fuota_traffic,
        host_repeater,
        link_edges,
        link_signal,
        link_walk,
        made_buddies,
        made_cockpits,
        made_themes,
        mention_sound,
        mesh_playback,
        meshdeck,
        message_translations,
        messages,
        node_watch,
        noise_floor,
        observer_poll,
        packet_receptions,
        packet_type_minutes,
        partial_resolution,
        radio_channels,
        radio_identities,
        radio_scan_lists,
        raw_packets,
        reach_calibration,
        relay_history,
        repeater_telemetry,
        request_traffic,
        retention,
        route_watch,
        rx_bad_frames,
        sensor_push,
        settings,
        snmp_agent,
        spam,
        trackers,
        wardrive,
        wordlists,
    )
    from app.repository import fanout as fanout_repo
    from app.services import raw_feed_stats

    db = Database(":memory:")
    await db.connect()

    submodules = [
        advert_events,
        antenna_register,
        antenna_tests,
        completed_traces,
        advert_links,
        analyzer_names,
        packet_receptions,
        declared_regions,
        packet_type_minutes,
        device_config_history,
        contacts,
        contact_radio_profiles,
        contact_radio_sightings,
        channels,
        communities,
        messages,
        bookmarks,
        chat_words,
        mesh_playback,
        meshdeck,
        dashboards,
        made_buddies,
        made_cockpits,
        made_themes,
        message_translations,
        distress,
        display,
        node_watch,
        route_watch,
        raw_packets,
        settings,
        fanout_repo,
        repeater_telemetry,
        contact_snmp,
        snmp_agent,
        spam,
        bot_lists,
        filter_profiles,
        contact_telemetry,
        noise_floor,
        observer_poll,
        battery_history,
        airtime_history,
        companion_filter,
        link_edges,
        link_signal,
        event_attachments,
        event_impact,
        event_marks,
        event_sources,
        event_source_reads,
        external_map,
        filter_stats,
        fleet,
        fleet_config,
        fleet_vault,
        host_repeater,
        lan_chat,
        lan_counts,
        lan_observer,
        lan_filters,
        lan_mesh,
        lan_reports,
        wordlists,
        request_traffic,
        fuota_traffic,
        retention,
        rx_bad_frames,
        mention_sound,
        partial_resolution,
        radio_identities,
        radio_scan_lists,
        radio_channels,
        link_walk,
        reach_calibration,
        relay_history,
        raw_feed_stats,
        sensor_push,
        trackers,
        wardrive,
        perf_sampler,
        perf_snapshot,
        mcp_queries,
    ]
    originals = [(mod, mod.db) for mod in submodules]

    for mod in submodules:
        mod.db = db

    # The bot list service caches the effective set; start every test empty.
    from app.services.bot_lists import bot_lists as bot_list_service

    bot_list_service.reset()
    # Distress alerts cache their switches and keep a throttle window.
    from app.services.distress import distress_service

    distress_service.reset()
    # Node watch keeps since when the radio has been listening.
    from app.services.node_watch import node_watch_service

    node_watch_service.reset()
    # Route watch too.
    from app.services.route_watch import route_watch_service

    route_watch_service.reset()
    # Learn from chat caches the known-word filter.
    from app.services.chat_words import chat_word_learner

    chat_word_learner.reset()
    # ... and it hands names to Spam Guard, whose runtime outlives a test.
    from app.services.spam_guard import spam_guard as spam_guard_runtime

    spam_guard_runtime.bot_senders = ()

    # Also patch the db reference used by the packets router for VACUUM
    import app.routers.packets as packets_module

    original_packets_db = packets_module.db
    packets_module.db = db

    # Backup router uses the connection directly (VACUUM INTO) like packets.
    import app.routers.backup as backup_module

    original_backup_db = backup_module.db
    backup_module.db = db

    # Scheduled backups snapshot via the same connection.
    import app.services.backup_scheduler as backup_scheduler_module

    original_backup_scheduler_db = backup_scheduler_module.db
    backup_scheduler_module.db = db

    try:
        yield db
    finally:
        for mod, original in originals:
            mod.db = original
        packets_module.db = original_packets_db
        backup_module.db = original_backup_db
        backup_scheduler_module.db = original_backup_scheduler_db
        await db.disconnect()


@pytest.fixture
def client():
    """Create an httpx AsyncClient for testing the app."""
    from app.main import app

    transport = httpx.ASGITransport(app=app)
    return httpx.AsyncClient(transport=transport, base_url="http://test")


@pytest.fixture
def llm_server():
    """A local stand-in for a model provider (tests/fake_llm_server.py)."""
    from tests.fake_llm_server import FakeLlmServer

    server = FakeLlmServer()
    yield server
    server.close()


@pytest.fixture
def captured_broadcasts():
    """Capture WebSocket broadcasts for verification."""
    broadcasts = []

    def mock_broadcast(event_type: str, data: dict, **kwargs):
        broadcasts.append({"type": event_type, "data": data})

    return broadcasts, mock_broadcast
