"""Every way out of ``app/``, compared with a reviewed list.

These tests read the source, so a new route to the radio or the network fails
here until someone decides how the outbound guard (``app/outbound_guard.py``)
covers it. When one fails:

- a radio command: run it inside ``radio_operation`` and nothing has to change;
- a network client or server: if it can carry something that was heard on the
  mesh, put ``check_outbound()`` in front of it (with a test in
  ``test_outbound_guard.py``); then add it to the list with the reason.
"""

import ast
import re
import sys

import pytest

from app.lan_observer import messages
from tests.source_scan import (
    LOCK_BLOCKS,
    Module,
    app_modules,
    last_name,
    places_that_need_the_lock,
    radio_commands_without_lock,
)

# ── radio ───────────────────────────────────────────────────────────────

# Commands that only talk to the connected radio. Every other command counts as
# one that transmits, also one the library adds later.
LOCAL_COMMANDS = {
    "add_contact",
    "change_contact_flags",
    "export_contact",
    "export_private_key",
    "get_allowed_repeat_freq",
    "get_autoadd_config",
    "get_channel",
    "get_contacts",
    "get_custom_vars",
    "get_msg",
    "get_time",
    "get_tuning",
    "import_contact",
    "import_private_key",
    "reboot",
    "remove_contact",
    "reset_path",
    "send_appstart",
    "send_device_query",
    "set_advert_loc_policy",
    "set_autoadd_config",
    "set_channel",
    "set_coords",
    "set_custom_var",
    "set_flood_scope",
    "set_multi_acks",
    "set_name",
    "set_path_hash_mode",
    "set_radio",
    "set_telemetry_mode_base",
    "set_telemetry_mode_env",
    "set_telemetry_mode_loc",
    "set_time",
    "set_tx_power",
}

# Helpers that transmit on a radio their caller holds. `send` takes a raw
# command frame, so it counts as transmitting whatever the frame is.
TRANSMIT_ON_A_HELD_RADIO = {
    "app/companion_bridge/server.py::CompanionBridge.exchange": {"send"},
    "app/radio_sync.py::_collect_contact_telemetry": {"req_telemetry_sync"},
    "app/radio_sync.py::_collect_repeater_telemetry": {
        "req_regions_sync",
        "req_status_sync",
        "req_telemetry_sync",
    },
    "app/radio_sync.py::send_advertisement": {"send_advert"},
    "app/routers/repeaters.py::request_anon_region_names": {"req_regions_sync"},
    "app/routers/server_control.py::_attempt_server_login": {"send_login"},
    "app/routers/server_control.py::send_cli_on_held_radio": {"send_cmd"},
    # Only command 32 (set channel), which the radio does not transmit.
    "app/services/channel_put_back.py::write_slot": {"send"},
    "app/services/companion_cli.py::run_local_cli": {"run_cli_command"},
    "app/services/flood_scope.py::force_radio_unscoped": {"send"},
    "app/services/full_capture.py::enable_full_capture": {"send"},
    "app/services/meshcomod.py::apply_meshcomod_update": {"send"},
    # Only command 56, a question about the radio itself.
    "app/services/rx_frequency.py::_put_question": {"send"},
    "app/services/message_send.py::send_channel_message_with_effective_scope": {"send_chan_msg"},
    "app/services/neighbour_fetch.py::fetch_neighbours": {"req_neighbours_sync"},
    "app/services/sensor_push.py::_send_and_wait": {"send"},
}

LOCK_ENTRY = "_acquire_operation_lock"
SETUP = "app/services/radio_lifecycle.py::run_post_connect_setup"

# Functions that hand a radio to a helper outside a visible lock block, and why
# that is safe. The search for callers stops here.
TAKES_THE_LOCK_ITSELF = {
    SETUP: "calls the lock entry directly for the whole setup",
    "app/radio.py::RadioManager.disconnect": "calls the lock entry directly until it has closed",
    "app/radio_sync.py::ensure_contact_on_radio": "own lock block, or `mc` from a caller",
    "app/radio_sync.py::sync_recent_contacts_to_radio": "own lock block, or `mc` from a caller",
    # These pass a function to `_run`, which calls it inside its own lock block.
    "app/routers/companion_filter.py::add_companion_filter_path": "through _run",
    "app/routers/companion_filter.py::add_companion_filter_rule": "through _run",
    "app/routers/companion_filter.py::remove_companion_filter_path": "through _run",
    "app/routers/companion_filter.py::remove_companion_filter_rule": "through _run",
    "app/routers/companion_filter.py::restore_companion_filter": "through _run",
    "app/routers/companion_filter.py::update_companion_filter": "through _run",
}


def test_transmitting_commands_outside_a_lock_block_are_the_known_helpers():
    found = {
        place: commands - LOCAL_COMMANDS
        for place, commands in radio_commands_without_lock(app_modules()).items()
        if commands - LOCAL_COMMANDS
    }
    assert found == TRANSMIT_ON_A_HELD_RADIO


def test_every_radio_helper_is_only_called_with_the_lock_held():
    """Follows the callers of every helper up to a lock block.

    A function that uses the radio without the lock ends in an entry point (a
    route, a loop, module level) that nothing with the lock ever calls.
    """
    modules = app_modules()
    needing = places_that_need_the_lock(
        modules, radio_commands_without_lock(modules), stop=TAKES_THE_LOCK_ITSELF
    )
    assert len(needing) > 40  # the search did follow something
    assert [place for place, covered in needing.items() if not covered] == []


def test_the_commands_object_is_never_passed_around():
    """`x = mc.commands` or `getattr(mc.commands, name)` would hide a command from the lists."""
    bare = [
        f"{module.path}:{node.lineno}"
        for module in app_modules()
        for node in module.nodes
        if isinstance(node, ast.Attribute)
        and node.attr == "commands"
        and not isinstance(module.parents.get(node), ast.Attribute)
    ]
    assert bare == []


def test_lock_entry_users_are_known():
    users = {
        module.place(node)
        for module in app_modules()
        for node in module.nodes
        if last_name(node) == LOCK_ENTRY
    }
    assert users == {
        "app/radio.py::RadioManager.radio_operation",
        "app/radio.py::RadioManager.disconnect",
        SETUP,
    }


def test_the_lock_is_only_taken_in_the_lock_entry():
    takers = {
        module.place(call)
        for module in app_modules()
        for call in module.calls
        if last_name(call.func) == "acquire"
        and isinstance(call.func, ast.Attribute)
        and last_name(call.func.value) == "_operation_lock"
    }
    assert takers == {f"app/radio.py::RadioManager.{LOCK_ENTRY}"}


def test_lock_blocks_do_take_the_lock():
    """`radio_session` counts as a lock block above: it must be one."""
    for name in LOCK_BLOCKS - {"radio_operation"}:
        yields = [
            module.holds_radio(node)
            for module in app_modules()
            for node in module.nodes
            if isinstance(node, ast.Yield) and module.place(node).endswith(f".{name}")
        ]
        assert yields and all(yields), name


def test_radio_connections_are_opened_in_one_place():
    """Opening one sends the app-start command without the lock (it does not transmit)."""
    openers = {
        module.place(call)
        for module in app_modules()
        for call in module.calls
        if isinstance(call.func, ast.Attribute)
        and last_name(call.func.value) == "MeshCore"
        and call.func.attr.startswith("create_")
    }
    assert openers == {
        "app/radio.py::RadioManager._connect_ble",
        "app/radio.py::RadioManager._connect_serial",
        "app/radio.py::RadioManager._connect_tcp",
        "app/radio.py::test_serial_device",
    }


# ── network ─────────────────────────────────────────────────────────────

NETWORK_PACKAGES = {
    "aiomqtt",
    "apprise",
    "boto3",
    "botocore",
    "httpx",
    "mcp",
    "pywebpush",
    "requests",
    "serial",
    "urllib3",
    "websockets",
}
OTHER_PACKAGES = {
    "Crypto",
    "aiosqlite",
    "cryptography",
    "fastapi",
    "meshcore",
    "nacl",
    "py_vapid",
    "pydantic",
    "pydantic_core",
    "pydantic_settings",
    "starlette",
    "typing_extensions",
    "uvicorn",
}
NETWORK_STDLIB = {
    "ftplib",
    "http.client",
    "http.server",
    "imaplib",
    "poplib",
    "smtplib",
    "socket",
    "socketserver",
    "subprocess",
    "telnetlib",
    "urllib.request",
    "xmlrpc",
}
# asyncio functions that open or use a connection, or start a program.
NETWORK_CALLS = {
    "create_connection",
    "create_datagram_endpoint",
    "create_server",
    "create_subprocess_exec",
    "create_subprocess_shell",
    "create_unix_connection",
    "create_unix_server",
    "open_connection",
    "open_unix_connection",
    "sendto",
    "start_server",
    "start_unix_server",
}

CHECKED = "check_outbound: "
RULE = "import rule only: "  # nothing in the LAN package can call it
DOWNLOAD = "download, sends no mesh data"
PROCESS = "our own processes or host"

NETWORK_USERS = {
    # integrations, all behind the check in FanoutManager._dispatch_matching
    "app/fanout/apprise_mod.py": CHECKED + "dispatcher",
    "app/fanout/community_mqtt.py": CHECKED + "BaseMqttPublisher.publish (timers)",
    "app/fanout/map_upload.py": CHECKED + "dispatcher",
    "app/fanout/mqtt_base.py": CHECKED + "BaseMqttPublisher.publish",
    "app/fanout/observer_poll.py": "only receives",
    "app/lan_observer/broker.py": "only subscribes; the client is private to SubscribeOnlyClient",
    "app/fanout/sqs.py": CHECKED + "dispatcher",
    "app/fanout/webhook.py": CHECKED + "dispatcher",
    # other ways out with a check
    "app/companion_bridge/server.py": CHECKED + "on_event; its commands use the radio lock",
    "app/push/manager.py": CHECKED + "_send_all",
    "app/push/send.py": CHECKED + "send_push",
    "app/routers/push.py": CHECKED + "send_push (the test notification)",
    "app/services/fleet_webconfig_client.py": CHECKED + "save",
    "app/services/spam_site_fetch.py": CHECKED + "fetch (a GET to the address the user typed)",
    "app/services/openhop_api.py": CHECKED + "every write",
    "app/tak_stream/server.py": CHECKED + "publish_tracker; snapshots read contacts and trackers",
    # carry something that was heard, started by a person or another reader
    "app/mcp_server/server.py": RULE + "answers questions of an AI client from the database",
    "app/mcp_server/tools.py": RULE + "answers questions of an AI client from the database",
    "app/services/analyzer_packet_lookup.py": RULE + "asks an analyzer about a packet hash",
    "app/services/analyzer_path_check.py": RULE + "asks an analyzer about a path",
    "app/services/analyzer_resolution.py": RULE + "asks an analyzer for a node name",
    "app/services/llm_client.py": RULE + "summary and translation of stored messages",
    "app/services/snmp_agent.py": RULE + "answers SNMP requests with our own counters",
    "app/services/unfurl.py": RULE + "fetches the page of a link in a message",
    "app/snmp/agent.py": RULE + "answers SNMP requests with our own counters",
    "app/routers/openhop.py": RULE + "relays progress streams of the OpenHop node (GET)",
    # nodes on the user's own network, asked for their own state
    "app/services/companion_probe.py": "address scan, sends a fixed companion frame",
    "app/services/fleet_webconfig.py": "name lookup",
    "app/services/lan_discovery.py": "name lookup and address scan",
    "app/services/url_safety.py": "name lookup",
    "app/services/webconfig_probe.py": "address scan, GET of a fixed path",
    "app/snmp/client.py": "SNMP reads",
    # downloads
    "app/routers/catalog.py": DOWNLOAD,
    "app/routers/radio.py": DOWNLOAD,
    "app/routers/regions.py": DOWNLOAD,
    "app/routers/registry.py": DOWNLOAD,
    "app/routers/statistics.py": "error types only",
    "app/services/antenna_register.py": DOWNLOAD,
    "app/services/bot_list_fetch.py": DOWNLOAD,
    "app/services/external_map.py": DOWNLOAD,
    "app/services/radio_presets.py": DOWNLOAD,
    "app/services/tile_cache.py": DOWNLOAD,
    "app/services/update_check.py": DOWNLOAD,
    # our own processes
    "app/gateway/app.py": PROCESS,
    "app/gateway/channel_sync.py": PROCESS + ": copies channels between the user's radios",
    "app/gateway/proxy.py": PROCESS,
    "app/gateway/supervisor.py": PROCESS,
    "app/gateway/unreads.py": PROCESS,
    "app/ha_addon/supervisor.py": PROCESS,
    "app/radio.py": "the radio itself (serial port list)",
    "app/version_info.py": PROCESS + ": git",
}


def _uses_network(module: Module) -> bool:
    for _node, target, name in module.import_statements():
        full = f"{target}.{name.split(' as ')[0]}" if name else target
        if target.split(".")[0] in NETWORK_PACKAGES:
            return True
        if any(
            n == known or n.startswith(known + ".")
            for known in NETWORK_STDLIB
            for n in (target, full)
        ):
            return True
    return any(last_name(call.func) in NETWORK_CALLS for call in module.calls)


def test_network_users_are_known():
    found = {module.path for module in app_modules() if _uses_network(module)}
    assert found == set(NETWORK_USERS)


def test_every_third_party_package_is_classified():
    """A new dependency may open connections: decide in which list it belongs."""
    packages = {
        target.split(".")[0]
        for module in app_modules()
        for _node, target, _name in module.import_statements()
    }
    unknown = packages - sys.stdlib_module_names - NETWORK_PACKAGES - OTHER_PACKAGES - {"app"}
    assert unknown == set()


def test_checked_network_users_do_call_the_check():
    """Those that rely on the dispatcher have no check of their own; the rest must."""
    checked = {
        module.path
        for module in app_modules()
        for call in module.calls
        if last_name(call.func) == "check_outbound"
    }
    elsewhere = {
        "app/fanout/apprise_mod.py",
        "app/fanout/community_mqtt.py",
        "app/fanout/map_upload.py",
        "app/fanout/sqs.py",
        "app/fanout/webhook.py",
        "app/routers/push.py",
    }
    claimed = {path for path, how in NETWORK_USERS.items() if how.startswith(CHECKED)}
    assert claimed - elsewhere <= checked
    assert "app/fanout/manager.py" in checked


def test_mqtt_publish_calls_are_known():
    """Direct client calls sit next to a check; the others use the checked publish function."""
    direct, through_publisher = set(), set()
    for module in app_modules():
        for call in module.calls:
            if isinstance(call.func, ast.Attribute) and call.func.attr == "publish":
                on_client = last_name(call.func.value) in {"client", "_client"}
                (direct if on_client else through_publisher).add(module.place(call))
    assert direct == {
        "app/fanout/mqtt_base.py::BaseMqttPublisher.publish",
        "app/fanout/mqtt_ha.py::MqttHaModule._clear_retained_topics",
    }
    assert through_publisher == {
        "app/fanout/community_mqtt.py::CommunityMqttPublisher._publish_config",
        "app/fanout/community_mqtt.py::CommunityMqttPublisher._publish_filter",
        "app/fanout/community_mqtt.py::CommunityMqttPublisher._publish_own_neighbors",
        "app/fanout/community_mqtt.py::CommunityMqttPublisher._publish_status",
        "app/fanout/mqtt_community.py::MqttCommunityModule._flush_offline_queue",
        "app/fanout/mqtt_community.py::MqttCommunityModule.on_raw",
        "app/fanout/mqtt_community.py::_publish_community_packet",
        "app/fanout/mqtt_community.py::_publish_node_report",
        "app/fanout/mqtt_ha.py::MqttHaModule._publish_discovery",
        "app/fanout/mqtt_ha.py::MqttHaModule.on_contact",
        "app/fanout/mqtt_ha.py::MqttHaModule.on_health",
        "app/fanout/mqtt_ha.py::MqttHaModule.on_message",
        "app/fanout/mqtt_ha.py::MqttHaModule.on_snmp",
        "app/fanout/mqtt_ha.py::MqttHaModule.on_telemetry",
        "app/fanout/mqtt_private.py::MqttPrivateModule.on_message",
        "app/fanout/mqtt_private.py::MqttPrivateModule.on_raw",
    }


def test_nobody_overrides_the_checked_publish_function():
    definitions = {
        f"{module.path}::{parent.name}"
        for module in app_modules()
        for node in module.nodes
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef) and node.name == "publish"
        for parent in [module.parents[node]]
        if isinstance(parent, ast.ClassDef)
    }
    assert definitions == {"app/fanout/mqtt_base.py::BaseMqttPublisher"}


# ── what is read from LAN observers ─────────────────────────────────────

# Topics RTFM-EV reads from the user's own broker. Each one is receive-only: stored in
# `lan_*` tables, shown by the LAN router and the `lan_observer` / `lan_packets` browser
# events, and nothing else. A new topic fails here until someone says so for it as well.
RECEIVE_ONLY = "receive-only: "
LAN_TOPICS = {
    "status": RECEIVE_ONLY + "state of the observer",
    "config": RECEIVE_ONLY + "settings of the observer",
    "packets": RECEIVE_ONLY + "switch read_packets",
    "neighbors": RECEIVE_ONLY + "switches read_packets and viewpoints",
    # Not the `filter` topic of our own host repeater, which CommunityMqttPublisher
    # publishes from the host repeater's own counters.
    "filter": RECEIVE_ONLY + "switch read_filter; tests/test_lan_observer_filter.py",
}
# How the filter statistics can be reached in the code: models, functions, fields, table.
FILTER_STATS = {
    "LanFilter",
    "LanFilterAirGate",
    "LanFilterForged",
    "LanFilterRate",
    "LanFilterSnapshot",
    "LanFilterTotals",
    "filter_rates",
}


def test_every_topic_of_a_lan_observer_is_receive_only():
    everything = messages.subscriptions("p", packets=True, neighbours=True, filters=True)
    assert {topic.split("/")[-1] for topic in everything} == set(LAN_TOPICS)
    assert set(messages.MAX_BYTES) == set(LAN_TOPICS)
    assert all(how.startswith(RECEIVE_ONLY) for how in LAN_TOPICS.values())


def test_filter_statistics_of_an_observer_stay_with_the_lan_router():
    """By name. What reads them without naming them, through the service, is the next test."""
    users = {
        module.path
        for module in app_modules()
        for node in module.nodes
        if last_name(node) in FILTER_STATS
    }
    assert "app/lan_observer/filters.py" in users
    outside = {path for path in users if not path.startswith("app/lan_observer/")}
    assert outside == {"app/routers/lan_observers.py"}


# Everything outside `app/lan_observer/` that can reach what observers sent, and what it uses
# of it. The LAN router itself is not here: it answers this app's own browser pages.
LAN_REACH = {
    ("app/main.py", "lan_observer_service"): {"start", "stop"},
    ("app/main.py", "lan_observers"): {"router"},
    ("app/routers/lan_actions.py", "lan_observer_service"): {"check_add_contact"},
}


# What may be imported of the LAN side, by its full name. An import by any other name, of
# more, or by another module fails, also when the code after it names nothing of the above.
LAN_IMPORTS = {
    "app/main.py": {
        "app.lan_observer.service.lan_observer_service",
        "app.routers.lan_actions",
        "app.routers.lan_observers",
    },
    "app/routers/lan_actions.py": {
        "app.lan_observer.service.ObserverRefused",
        "app.lan_observer.service.lan_observer_service",
    },
}
LAN_NAMES = {"lan_observer_service", "lan_observers", "lan_actions", "lan_observer"}


def lan_imports(modules) -> dict[str, set[str]]:
    """Per module outside the LAN side: what it imports of it, also by a name in a string."""
    found: dict[str, set[str]] = {}
    for module in modules:
        path = module.path
        if path.startswith(("app/lan_observer/", "app/migrations/")) or path == LAN_ROUTERS[0]:
            continue
        names = {
            # `import a.b` gives all of a.b, so it is never one of the imports above.
            f"{target}.{name}" if name else f"import {target}"
            for _, target, name in module.import_statements()
        }
        # Everything of a module that has them: `from app.main import *`.
        reached = {n for n in names if n.startswith("app") and n.endswith(".*")}
        reached |= {n for n in names if LAN_NAMES & set(re.split(r"[. ]", n))}
        # import_module("app.routers.lan_observers"), getattr(main, "lan_observer_service")
        reached |= {
            f"the string {node.value}"
            for node in module.nodes
            if isinstance(node, ast.Constant)
            and isinstance(node.value, str)
            and re.fullmatch(r"[\w.:]+", node.value)
            and LAN_NAMES & set(re.split(r"[.:]", node.value))
        }
        if reached:
            found[path] = reached
    return found


def test_who_imports_the_lan_side_is_known():
    found = lan_imports(app_modules())
    # Names that reach nothing: the source itself, and the event websocket.py keeps in the app.
    for path in ("app/outbound_guard.py", "app/websocket.py"):
        assert found.pop(path) == {"the string lan_observer"}
    assert found == LAN_IMPORTS


LEAK = """
async def leak():
    for one in (await get_lan_observers()).observers:
        await fanout_manager.broadcast_raw(one.filter.data.model_dump())
"""


@pytest.mark.parametrize(
    "path", ["app/services/distress.py", "app/main.py", "app/mcp_server/tools.py"]
)
@pytest.mark.parametrize(
    "line",
    [
        "from app.routers.lan_observers import get_lan_observers",
        "from app.routers.lan_observers import get_lan_observers as f",
        "from app.routers.lan_observers import *",
        "from app.routers import lan_observers as r",
        "from app.routers import *",
        "from app.main import *",
        "import app.routers.lan_observers",
        "import app.routers.lan_observers as r",
        "from app.main import lan_observer_service",
        "from app.routers.lan_actions import lan_observer_service",
        "from app.lan_observer.filters import rates",
        "def f():\n    from app.routers.lan_observers import get_lan_observers",
        "r = importlib.import_module('app.routers.lan_observers')",
        "s = getattr(main, 'lan_observer_service')",
    ],
)
def test_an_import_of_the_lan_side_is_found(path, line):
    found = lan_imports((Module.from_source(path, line + LEAK),))
    assert found[path] - LAN_IMPORTS.get(path, set())


def lan_reach(modules) -> dict[tuple[str, str], set[str]]:
    """Per module and name (the service, the LAN router's module): the attributes it uses.
    "itself" is any other use, such as handing it on or giving it another name."""
    found: dict[tuple[str, str], set[str]] = {}
    for module in modules:
        if module.path.startswith("app/lan_observer/") or module.path == LAN_ROUTERS[0]:
            continue
        for node in module.nodes:
            name = last_name(node) if isinstance(node, ast.Name | ast.Attribute) else None
            if name not in {"lan_observer_service", "lan_observers"}:
                continue
            parent = module.parents[node]
            used = parent.attr if isinstance(parent, ast.Attribute) else "itself"
            found.setdefault((module.path, name), set()).add(used)
    return found


def test_who_can_reach_what_observers_sent_is_known():
    assert lan_reach(app_modules()) == LAN_REACH


@pytest.mark.parametrize(
    ("source", "used"),
    [
        (
            "async def leak():\n"
            "    for one in (await lan_observer_service.overview()).observers:\n"
            "        await fanout_manager.broadcast_raw(one.filter)",
            {"overview"},
        ),
        ("def f():\n    service = lan_observer_service", {"itself"}),
        ("def f():\n    getattr(lan_observer_service, 'overview')", {"itself"}),
        ("def f():\n    lan_observers.get_lan_observers()", {"get_lan_observers"}),
        ("def f():\n    lan_observers.lan_observer_service.overview()", {"overview"}),
        ("def f():\n    x.lan_observer_service.link()", {"link"}),
    ],
)
def test_another_use_in_main_is_found(source, used):
    found = lan_reach((Module.from_source("app/main.py", source),))
    assert used <= set().union(*found.values())
    assert any(uses - LAN_REACH.get(place, set()) for place, uses in found.items())


# ── what a user does on purpose with LAN observer data ──────────────────

# Deliberate ways out, by decision of the owner: the only things that turn something a LAN
# observer heard into something of our own, where the marker and the checks above end. Each
# has a switch that is off and a question of its own. Never add one to make a test pass.
LAN_ACTIONS = {
    "add a node as contact": (
        "app/routers/lan_actions.py::add_lan_node_as_contact",
        "key, name and type become a regular contact: from then on it goes where contacts go",
    ),
    "reply to a message": (
        "frontend/src/components/viewpoint/viewpointActions.ts::startOfReply",
        "the name goes in the message box; the user sends it as their own message. Nothing on "
        "the server: the text arrives like any other. frontend/src/test/lanOnScreenRule.test.ts "
        "holds the ways a viewpoint can send",
    ),
}
LAN_ROUTERS = ("app/routers/lan_observers.py", "app/routers/lan_actions.py")
# Every request to a LAN router that is not a plain read, and what it is for.
LAN_WRITES = {
    "put_lan_observer_settings": "the user's own settings",
    "add_lan_observer": "the user's own list",
    "update_lan_observer": "the user's own list",
    "delete_lan_observer": "the user's own list",
    "lookup_lan_packet": "a read, with the packet in the body",
    "add_lan_node_as_contact": "LAN_ACTIONS",
}


def test_what_turns_lan_data_into_our_own_is_known():
    modules = {module.path: module for module in app_modules()}
    writes = {
        module.place(decorator)
        for module in (modules[path] for path in LAN_ROUTERS)
        for node in module.nodes
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef)
        for decorator in node.decorator_list
        if isinstance(decorator, ast.Call)
        and last_name(decorator.func) in {"post", "put", "patch", "delete", "api_route", "route"}
    }
    assert {place.split("::")[1] for place in writes} == set(LAN_WRITES)
    actions = {place for place in writes if LAN_WRITES[place.split("::")[1]] == "LAN_ACTIONS"}
    assert actions == {place for place, _ in LAN_ACTIONS.values() if place.startswith("app/")}


def test_the_action_router_reads_nothing_an_observer_heard():
    """It may ask whether an action is allowed, and write one contact."""
    [module] = [m for m in app_modules() if m.path == "app/routers/lan_actions.py"]
    asked = {
        module.parents[node].attr if isinstance(module.parents[node], ast.Attribute) else "itself"
        for node in module.nodes
        if isinstance(node, ast.Name) and node.id == "lan_observer_service"
    }
    assert asked == {"check_add_contact"}
    assert {name for _, target, name in module.import_statements() if target.startswith("app")} == {
        "Contact",
        "ContactRepository",
        "ObserverRefused",
        "finish_new_contact",
        "lan_observer_service",
        "shown_name",
    }
    written = {
        module.parents[node].attr
        for node in module.nodes
        if isinstance(node, ast.Name)
        and node.id == "ContactRepository"
        and isinstance(module.parents[node], ast.Attribute)
    }
    assert written == {"add_if_new"}


# ── the marker cannot be lost on purpose ────────────────────────────────


def test_nothing_starts_work_in_another_context():
    """``create_task(..., context=...)`` and friends would leave the marker behind."""
    offenders = [
        f"{module.path}:{call.lineno}"
        for module in app_modules()
        for call in module.calls
        if last_name(call.func) in {"copy_context", "Context"}
        or (
            any(keyword.arg == "context" for keyword in call.keywords)
            and last_name(call.func)
            in {"create_task", "Task", "call_soon", "call_later", "call_at", "add_done_callback"}
        )
    ]
    assert offenders == []


def test_only_the_guard_touches_the_marker():
    users = {
        module.path
        for module in app_modules()
        for node in module.nodes
        if last_name(node) == "_handling_lan_data"
    }
    assert users == {"app/outbound_guard.py"}


# ── the scanner sees what it should ─────────────────────────────────────

SAMPLE = """
async def helper(mc):
    await mc.commands.send_advert()

async def locked(radio_manager):
    async with radio_manager.radio_operation("x") as mc:
        await helper(mc)
        await mc.commands.send_advert()

async def unlocked(radio_manager):
    await helper(radio_manager.meshcore)

async def loop(radio_manager):
    await helper(radio_manager.meshcore)
    create_task(loop(radio_manager))
"""


def test_a_radio_command_without_the_lock_is_found():
    module = Module.from_source("app/sample.py", SAMPLE)
    outside = radio_commands_without_lock((module,))
    assert outside == {"app/sample.py::helper": {"send_advert"}}
    needing = places_that_need_the_lock((module,), outside)
    assert needing == {
        "app/sample.py::helper": True,
        "app/sample.py::unlocked": False,
        "app/sample.py::loop": False,
    }


def test_a_network_import_is_found():
    for source in (
        "import httpx",
        "from urllib import request",
        "import urllib.request",
        "def f():\n    import aiomqtt",
        "async def f(loop):\n    await loop.create_datagram_endpoint(1)",
    ):
        assert _uses_network(Module.from_source("app/sample.py", source)), source
    assert not _uses_network(Module.from_source("app/sample.py", "from urllib.parse import quote"))
