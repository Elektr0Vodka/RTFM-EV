import logging
import sys
import time

# ---------------------------------------------------------------------------
# Windows event-loop advisory for MQTT fanout
# ---------------------------------------------------------------------------
# On Windows, uvicorn's default event loop (ProactorEventLoop) does not
# implement add_reader()/add_writer(), which paho-mqtt (via aiomqtt) requires.
# We cannot fix this from inside the app - the loop is already created by the
# time this module is imported.  Log a prominent warning so Windows operators
# who want MQTT know to add ``--loop asyncio:SelectorEventLoop`` to their uvicorn command.
# ---------------------------------------------------------------------------
if sys.platform == "win32":
    import asyncio as _asyncio

    # Only a running loop says something: get_event_loop() fails without one.
    try:
        _is_proactor = type(_asyncio.get_running_loop()).__name__ == "ProactorEventLoop"
    except RuntimeError:
        _is_proactor = False
    if _is_proactor:
        print(
            "\n" + "!" * 78 + "\n"
            "  NOTE FOR WINDOWS USERS\n" + "!" * 78 + "\n"
            "\n"
            "  The running event loop is ProactorEventLoop, which is not\n"
            "  compatible with MQTT fanout (aiomqtt / paho-mqtt).\n"
            "\n"
            "  If you use MQTT integrations, restart with --loop asyncio:SelectorEventLoop:\n"
            "\n"
            "    uv run uvicorn app.main:app \033[1m--loop asyncio:SelectorEventLoop\033[0m"
            " [... other options ...]\n"
            "\n"
            "  Everything else works fine as-is.\n"
            "\n" + "!" * 78 + "\n",
            file=sys.stderr,
            flush=True,
        )
    del _is_proactor

import asyncio
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from starlette.responses import PlainTextResponse
from starlette.routing import Route

from app.api_docs import API_DESCRIPTION, API_TAGS_METADATA, register_api_docs_routes
from app.config import settings as server_settings
from app.config import setup_logging
from app.database import db
from app.frontend_static import (
    register_first_available_frontend_static_routes,
    register_frontend_missing_fallback,
)
from app.ha_addon.access import add_ha_addon_access_middleware
from app.lan_observer.service import lan_observer_service
from app.mcp_server import mcp_active
from app.migration_progress import MigrationGateMiddleware, migration_progress
from app.perf.loopwatch import loop_watch
from app.perf.middleware import PerfRouteMiddleware
from app.perf.recorders import log_tail
from app.perf.sampler import sampler as perf_sampler
from app.radio import RadioDisconnectedError
from app.radio_sync import (
    stop_background_contact_reconciliation,
    stop_message_polling,
    stop_periodic_advert,
    stop_periodic_sync,
    stop_telemetry_collect,
)
from app.routers import (
    analysis,
    antenna_register,
    antenna_test,
    backup,
    bookmarks,
    bot_lists,
    catalog,
    channel_sets,
    channels,
    chat_words,
    communities,
    companion_bridge,
    companion_filter,
    contacts,
    dashboards,
    debug,
    display,
    distress,
    dm_outbox,
    event_marks,
    external_map,
    fanout,
    filter_profiles,
    filter_stats,
    fleet,
    fleet_config,
    fleet_device,
    fleet_vault,
    fleet_webconfig,
    ha_import,
    health,
    host_repeater,
    lan_actions,
    lan_discovery,
    lan_observers,
    links,
    made_buddies,
    made_cockpits,
    made_themes,
    meshdeck,
    message_translations,
    messages,
    metrics,
    node_watch,
    openhop,
    packets,
    partial_resolution,
    perf,
    push,
    radio,
    radio_identities,
    reach,
    read_state,
    regions,
    registry,
    repeaters,
    retention,
    rooms,
    route_watch,
    sensor_push,
    settings,
    snmp,
    snmp_agent,
    spam,
    statistics,
    tak_stream,
    tiles,
    trace_records,
    trackers,
    unfurl,
    update_status,
    wardrive,
    wardrive_admin,
    wordlists,
    ws,
)
from app.security import (
    add_optional_basic_auth_middleware,
    add_optional_worker_token_middleware,
)
from app.security_headers import NoSniffMiddleware
from app.services import channel_put_back
from app.services.antenna_register import stop_antenna_register_sync
from app.services.backup_scheduler import start_backup_schedule, stop_backup_schedule
from app.services.backup_space import remove_leftover_work_dirs
from app.services.bot_list_refresh import start_bot_list_refresh, stop_bot_list_refresh
from app.services.chat_words import chat_word_learner
from app.services.db_restore import apply_pending_restore
from app.services.dm_outbox import dm_outbox_service
from app.services.event_collector import event_collector
from app.services.external_map import start_external_map_sync, stop_external_map_sync
from app.services.link_edge_backfill import start_link_edge_backfill, stop_link_edge_backfill
from app.services.node_watch import node_watch_service
from app.services.radio_runtime import radio_runtime as radio_manager
from app.services.radio_stats import start_radio_stats_sampling, stop_radio_stats_sampling
from app.services.retention_pruner import start_retention_prune, stop_retention_prune
from app.services.route_watch import route_watch_service
from app.services.sensor_push import start_sensor_push_loop, stop_sensor_push_loop
from app.services.snmp_agent import start_snmp_agent, stop_snmp_agent
from app.services.snmp_poll import start_snmp_poll_schedule, stop_snmp_poll_schedule
from app.services.team_beacon_sender import stop_team_beacon
from app.validation_errors import install_validation_error_handler
from app.version_info import get_app_build_info
from app.wardrive.module import startup_warnings as wardrive_startup_warnings
from app.wardrive.module import wardrive_active
from app.wardrive.static import register_wardrive_page_routes

setup_logging()
logger = logging.getLogger(__name__)


async def _startup_radio_connect_and_setup() -> None:
    """Connect/setup the radio in the background so HTTP serving can start immediately."""
    try:
        connected = await radio_manager.reconnect_and_prepare(broadcast_on_success=True)
        if connected:
            logger.info("Connected to radio")
        else:
            logger.warning("Failed to connect to radio on startup")
    except Exception:
        logger.exception("Failed to connect to radio on startup")


async def _own_radio_keys() -> set[str]:
    """Keys of our own radio: the connected one and the last one that was in use."""
    from app.repository.radio_identities import RadioIdentityRepository

    keys = set()
    info = getattr(radio_manager.meshcore, "self_info", None)
    if isinstance(info, dict) and isinstance(info.get("public_key"), str):
        keys.add(info["public_key"].lower())
    active = await RadioIdentityRepository.get_active()
    if active is not None:
        keys.add(active.public_key.lower())
    return keys


async def _own_radio_has(packet_hashes: list[bytes]) -> set[bytes]:
    """Which of these packets our own radio has stored."""
    from app.repository import RawPacketRepository

    return set(await RawPacketRepository.ids_by_hash(packet_hashes))


async def _own_radio_gaps(hours: list[int]) -> set[int]:
    """In which of these hours some of our own radio's packets are no longer stored."""
    from app.repository.packet_type_minutes import PacketTypeMinutesRepository

    return await PacketTypeMinutesRepository.hours_with_deleted_packets(hours)


async def _own_channel_keys() -> set[str]:
    """Keys of the user's channels, to open channel messages that observers heard."""
    from app.repository import ChannelRepository

    return {channel.key.upper() for channel in await ChannelRepository.get_all()}


async def _own_chat_has(texts: list[tuple[str, str, int]]) -> set[tuple[str, str, int]]:
    """Which of these channel messages our own chat has stored."""
    from app.repository import MessageRepository

    return await MessageRepository.stored_channel_messages(texts)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Manage database and radio connection lifecycle."""
    for warning in wardrive_startup_warnings(server_settings):
        logger.warning(warning)

    if server_settings.ha_addon:
        from app.ha_addon.startup import init_ha_addon
        from app.ha_addon.supervisor import supervisor_client

        await init_ha_addon(supervisor_client())

    # A restore staged from Settings is swapped in before the database opens
    # (the current database is snapshotted first); migrations then upgrade it.
    if db.db_path != ":memory:":
        try:
            await asyncio.to_thread(apply_pending_restore, db.db_path)
        except Exception:
            logger.exception("Applying a staged database restore failed")
    # A download cut off by a crash can leave a full copy of the database behind.
    remove_leftover_work_dirs(db.db_path)
    # Performance page: watch the event loop and keep the warnings tail from
    # the start, so a slow startup is visible too.
    logging.getLogger().addHandler(log_tail)
    loop_watch.start()

    services = _services(app)
    pending = migration_progress.arm(db.db_path)
    startup = asyncio.create_task(services.__aenter__())
    migrating = asyncio.create_task(pending.wait())
    await asyncio.wait({startup, migrating}, return_when=asyncio.FIRST_COMPLETED)
    migrating.cancel()
    if migration_progress.active and not startup.done():
        # Let the server listen now; the gate answers until startup is done.
        logger.info("Database update running, serving the update page until it is done")
        startup.add_done_callback(_finish_background_startup)
    else:
        migration_progress.finish()
        await startup

    async with _mcp_sessions():
        yield

    # A stop during a migration waits for it, as it did before the server
    # listened early; killing the process discards only the unfinished step.
    await startup
    await services.__aexit__(None, None, None)


@asynccontextmanager
async def _mcp_sessions():
    if _mcp_server is None:
        if server_settings.mcp_enabled:
            logger.warning("MESHCORE_MCP_ENABLED has no effect in multi-radio mode")
        yield
        return
    async with _mcp_server.session_manager.run():
        yield


def _finish_background_startup(startup: asyncio.Task[None]) -> None:
    """Open the gate after a startup that ran behind it, or stop the process."""
    if startup.cancelled():
        return
    error = startup.exception()
    if error is not None:
        logger.critical("Database update or startup failed. Exiting.", exc_info=error)
        _exit_failed_startup()
        return
    migration_progress.finish()
    logger.info("Database update finished, the app is available")


def _exit_failed_startup() -> None:
    # uvicorn has already started, so raising would not stop it. Use its exit
    # code for a failed startup. Not sys.exit: the open database connection's
    # thread would keep the process alive with nothing served.
    logging.shutdown()
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(3)


@asynccontextmanager
async def _services(app: FastAPI):
    """Everything that needs the current schema: the database and all that uses it."""
    await db.connect()
    logger.info("Database connected")

    # Initialize VAPID keys for Web Push (generates on first run)
    from app.push.vapid import ensure_vapid_keys

    try:
        await ensure_vapid_keys()
    except Exception:
        logger.warning("Failed to initialize VAPID keys for Web Push", exc_info=True)

    # Ensure default channels exist in the database even before the radio
    # connects. Without this, a fresh or disconnected instance would return
    # zero channels from GET /channels until the first successful radio sync.
    from app.radio_sync import ensure_default_channels

    await ensure_default_channels()

    # A send still pending was cut off by the restart: the radio may or may not
    # have put it on air, so it is kept and shown as unknown.
    from app.repository import MessageRepository

    try:
        interrupted = await MessageRepository.mark_pending_sends_unknown()
        if interrupted:
            logger.info("Marked %d interrupted outgoing send(s) as unknown", interrupted)
    except Exception:
        logger.warning("Failed to mark interrupted sends as unknown", exc_info=True)

    await start_radio_stats_sampling()
    perf_sampler.start()

    # Arm the new-node notification startup warm-up before the radio connects
    # and starts syncing/hearing adverts, so an empty database suppresses the
    # initial catch-up burst instead of notifying for every mesh node heard.
    from app.services.new_node_notify import arm_startup_warmup

    await arm_startup_warmup()

    # Host repeater settings (plan 29): shadow mode reads them on every RX frame.
    from app.services.host_repeater import host_repeater

    try:
        await host_repeater.load()
    except Exception:
        # Defaults (everything off) stay active; the API retries the load on first use.
        logger.warning("Could not load host repeater settings at startup", exc_info=True)

    # Bot lists: load the list shipped in the repo into its read-only row. Before
    # Spam Guard, which renders the names a list wants kept off the air.
    from app.services.bot_lists import bot_lists as bot_list_service

    try:
        await bot_list_service.load_shipped()
    except Exception:
        logger.warning("Could not load the shipped bot list at startup", exc_info=True)

    # Spam Guard (channel spam detection; off unless enabled in Settings).
    from app.services.spam_guard import spam_guard

    try:
        await spam_guard.load()
    except Exception:
        logger.warning("Could not load Spam Guard at startup", exc_info=True)

    # Temporary radio settings: read the stored session; reconciled on connect.
    from app.services.temp_radio import temp_radio

    try:
        await temp_radio.load()
    except Exception:
        logger.warning("Could not load the temporary radio session at startup", exc_info=True)

    # Host repeater neighbour poll (opt-in, transmits; idle unless enabled and active).
    from app.services.host_repeater_neighbor_poll import neighbor_poller

    neighbor_poller.start()

    # External-map node overlay sync loop (radio-independent; guarded by the
    # external_map_enabled / interval settings each tick).
    start_external_map_sync()

    # Per-class retention pruning on the configured interval (Settings > Database).
    start_retention_prune()

    # One-time link edge backfill from packets stored before migration _107.
    start_link_edge_backfill()

    # Scheduled snapshots into the server-side backup directory (off by default).
    start_backup_schedule()
    start_bot_list_refresh()

    # Scheduled SNMP polls of contacts that have it turned on (LAN only, no radio).
    start_snmp_poll_schedule()
    start_sensor_push_loop()

    # Node watch: checks watched nodes from stored data (receive only, never sends).
    node_watch_service.start()
    # Route watch: judges watched routes from stored receptions (never sends).
    route_watch_service.start()
    # DM outbox: sends queued direct messages when their contact is heard or their time comes.
    dm_outbox_service.start()
    # Learn from chat: #channel mentions and new words for the channel finder (read only).
    chat_word_learner.start()

    # Event log: the automatic sources the user switched on (reads stored data only).
    event_collector.start()

    # RTFM-EV's own SNMP agent (off unless enabled in its settings).
    await start_snmp_agent()

    # Always start connection monitor (even if initial connection failed)
    await radio_manager.start_connection_monitor()

    # Start fanout modules (MQTT, etc.) from database configs
    from app.fanout.manager import fanout_manager

    try:
        await fanout_manager.load_from_db()
    except Exception:
        logger.exception("Failed to start fanout modules")

    # TAK Stream (env only): plaintext CoT for ATAK / WinTAK on the LAN.
    from app.tak_stream.server import tak_stream as tak_stream_server

    if server_settings.tak_stream_enabled:
        try:
            await tak_stream_server.start(
                server_settings.tak_stream_host, server_settings.tak_stream_port
            )
        except OSError:
            logger.exception("Could not start the TAK Stream")

    # Companion bridge (env only): companion apps connect to RTFM-EV over TCP.
    from app.companion_bridge.server import companion_bridge as bridge_server

    if server_settings.companion_bridge_enabled:
        try:
            await bridge_server.start(
                server_settings.companion_bridge_host,
                server_settings.companion_bridge_port,
                allow_send=server_settings.companion_bridge_allow_send,
                max_contacts=server_settings.companion_bridge_max_contacts,
            )
        except OSError:
            logger.exception("Could not start the companion bridge")

    # LAN observers: reads nodes on the user's own network over their own broker
    # (off unless set up; subscribes only, never sends).
    try:
        await lan_observer_service.start(
            _own_radio_keys, _own_radio_has, _own_radio_gaps, _own_channel_keys, _own_chat_has
        )
    except Exception:
        logger.exception("Could not start the LAN observers")

    startup_radio_task = asyncio.create_task(_startup_radio_connect_and_setup())
    app.state.startup_radio_task = startup_radio_task

    yield

    # First, while there is time left: a container is killed 10 s after the stop signal.
    stopping_at = time.monotonic()
    await channel_put_back.put_back_at_shutdown(radio_manager)
    await bridge_server.stop()
    await tak_stream_server.stop()
    await lan_observer_service.stop()

    logger.info("Shutting down")
    if startup_radio_task and not startup_radio_task.done():
        startup_radio_task.cancel()
        try:
            await startup_radio_task
        except asyncio.CancelledError:
            pass
    await fanout_manager.stop_all()
    await radio_manager.stop_connection_monitor()
    await stop_background_contact_reconciliation()
    await stop_message_polling()
    await stop_radio_stats_sampling()
    await stop_external_map_sync()
    await stop_antenna_register_sync()
    await stop_backup_schedule()
    await stop_bot_list_refresh()
    await stop_snmp_poll_schedule()
    await stop_sensor_push_loop()
    await node_watch_service.stop()
    await route_watch_service.stop()
    await dm_outbox_service.stop()
    await chat_word_learner.stop()
    await event_collector.stop()
    await stop_snmp_agent()
    await stop_retention_prune()
    from app.services.host_repeater_tx import host_repeater_tx

    await host_repeater_tx.stop()
    await neighbor_poller.stop()
    await spam_guard.stop()
    await host_repeater.stop()
    await stop_link_edge_backfill()
    await stop_periodic_advert()
    await stop_team_beacon()
    await stop_periodic_sync()
    await stop_telemetry_collect()
    if radio_manager.meshcore:
        await radio_manager.meshcore.stop_auto_message_fetching()
    await radio_manager.disconnect(put_back_seconds=channel_put_back.seconds_left(stopping_at))
    await perf_sampler.stop()
    await loop_watch.stop()
    logging.getLogger().removeHandler(log_tail)
    await db.disconnect()


app = FastAPI(
    title="RemoteTerm for MeshCore API",
    description=API_DESCRIPTION,
    version=get_app_build_info().version,
    openapi_tags=API_TAGS_METADATA,
    docs_url=None,
    lifespan=lifespan,
)

register_api_docs_routes(app)
# Added first so it runs after the login and access checks below.
app.add_middleware(MigrationGateMiddleware)
add_optional_basic_auth_middleware(app, server_settings)
add_optional_worker_token_middleware(app, server_settings)
app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(PerfRouteMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(NoSniffMiddleware)
# Added last so it runs first: in add-on mode only Ingress (and loopback) gets in.
add_ha_addon_access_middleware(app, server_settings)


install_validation_error_handler(app)


@app.exception_handler(RadioDisconnectedError)
async def radio_disconnected_handler(request: Request, exc: RadioDisconnectedError):
    """Return 423 when a radio disconnect race occurs during an operation."""
    return JSONResponse(status_code=423, content={"detail": "Radio not connected"})


@app.middleware("http")
async def log_server_errors(request: Request, call_next):
    """Capture 5xx errors and unhandled exceptions into the log ring buffer.

    Starlette writes unhandled-exception tracebacks to stderr, bypassing
    Python logging, so they never reach the debug dump.  This middleware
    catches them and logs via ``logger.exception()`` so the full traceback
    is preserved in the ring buffer for the ``GET /api/debug`` snapshot.
    """
    try:
        response = await call_next(request)
    except Exception:
        logger.exception("Unhandled exception on %s %s", request.method, request.url.path)
        raise
    # The gate's 503 during a migration is not an error, and open pages keep asking.
    if response.status_code >= 500 and not migration_progress.active:
        logger.error("HTTP %d on %s %s", response.status_code, request.method, request.url.path)
    return response


# API routes - all prefixed with /api for production compatibility
app.include_router(health.router, prefix="/api")
app.include_router(backup.router, prefix="/api")
app.include_router(ha_import.router, prefix="/api")
app.include_router(update_status.router, prefix="/api")
app.include_router(debug.router, prefix="/api")
app.include_router(perf.router, prefix="/api")
app.include_router(metrics.router, prefix="/api")
app.include_router(companion_bridge.router, prefix="/api")
app.include_router(fanout.router, prefix="/api")
app.include_router(radio.router, prefix="/api")
app.include_router(companion_filter.router, prefix="/api")
app.include_router(radio_identities.router, prefix="/api")
app.include_router(host_repeater.router, prefix="/api")
app.include_router(contacts.router, prefix="/api")
app.include_router(repeaters.router, prefix="/api")
app.include_router(sensor_push.router, prefix="/api")
app.include_router(rooms.router, prefix="/api")
app.include_router(snmp.router, prefix="/api")
app.include_router(snmp.nodes_router, prefix="/api")
app.include_router(snmp_agent.router, prefix="/api")
app.include_router(lan_discovery.router, prefix="/api")
app.include_router(lan_observers.router, prefix="/api")
app.include_router(lan_actions.router, prefix="/api")
app.include_router(fleet.router, prefix="/api")
app.include_router(fleet_vault.router, prefix="/api")
app.include_router(fleet_config.router, prefix="/api")
app.include_router(fleet_device.router, prefix="/api")
app.include_router(fleet_webconfig.router, prefix="/api")
app.include_router(channels.router, prefix="/api")
app.include_router(channel_sets.router, prefix="/api")
app.include_router(communities.router, prefix="/api")
app.include_router(messages.router, prefix="/api")
app.include_router(packets.router, prefix="/api")
app.include_router(analysis.router, prefix="/api")
app.include_router(links.router, prefix="/api")
app.include_router(reach.router, prefix="/api")
app.include_router(read_state.router, prefix="/api")
app.include_router(settings.router, prefix="/api")
app.include_router(retention.router, prefix="/api")
app.include_router(registry.router, prefix="/api")
app.include_router(catalog.router, prefix="/api")
app.include_router(regions.router, prefix="/api")
app.include_router(external_map.router, prefix="/api")
app.include_router(antenna_register.router, prefix="/api")
app.include_router(antenna_test.router, prefix="/api")
app.include_router(partial_resolution.router, prefix="/api")
app.include_router(openhop.router, prefix="/api")
app.include_router(spam.router, prefix="/api")
app.include_router(bot_lists.router, prefix="/api")
app.include_router(bookmarks.router, prefix="/api")
app.include_router(meshdeck.router, prefix="/api")
app.include_router(dashboards.router, prefix="/api")
app.include_router(made_buddies.router, prefix="/api")
app.include_router(made_cockpits.router, prefix="/api")
app.include_router(made_themes.router, prefix="/api")
app.include_router(event_marks.router, prefix="/api")
app.include_router(message_translations.router, prefix="/api")
app.include_router(distress.router, prefix="/api")
app.include_router(display.router, prefix="/api")
app.include_router(node_watch.router, prefix="/api")
app.include_router(route_watch.router, prefix="/api")
app.include_router(dm_outbox.router, prefix="/api")
app.include_router(filter_stats.router, prefix="/api")
app.include_router(filter_profiles.router, prefix="/api")
app.include_router(statistics.router, prefix="/api")
app.include_router(unfurl.router, prefix="/api")
app.include_router(tiles.router, prefix="/api")
app.include_router(trace_records.router, prefix="/api")
app.include_router(trackers.router, prefix="/api")
app.include_router(tak_stream.router, prefix="/api")
app.include_router(push.router, prefix="/api")
app.include_router(wordlists.router, prefix="/api")
app.include_router(chat_words.router, prefix="/api")
app.include_router(ws.router, prefix="/api")
if wardrive_active(server_settings):
    app.include_router(wardrive.router, prefix="/api")
    app.include_router(wardrive_admin.router, prefix="/api")

# Read-only MCP server (docs/integrations/mcp.md). A Route, not a Mount: a mount
# at "/" would swallow the web app. Before the SPA catch-all, also when off.
_mcp_server = None
if mcp_active(server_settings):
    from app.mcp_server.server import build_mcp_app

    _mcp_app, _mcp_server = build_mcp_app(
        server_settings, radio_connected=lambda: radio_manager.is_connected
    )
    app.router.routes.append(Route("/mcp", endpoint=_mcp_app))
else:
    app.router.routes.append(Route("/mcp", endpoint=PlainTextResponse("Not Found", 404)))

# Serve frontend static files in production
FRONTEND_DIST_DIR = Path(__file__).parent.parent / "frontend" / "dist"
FRONTEND_PREBUILT_DIR = Path(__file__).parent.parent / "frontend" / "prebuilt"
if wardrive_active(server_settings):
    # Before the SPA catch-all, which would otherwise answer /wardrive/.
    register_wardrive_page_routes(app, [FRONTEND_DIST_DIR, FRONTEND_PREBUILT_DIR])
if not register_first_available_frontend_static_routes(
    app, [FRONTEND_DIST_DIR, FRONTEND_PREBUILT_DIR]
):
    register_frontend_missing_fallback(app)
