"""Import rules for LAN observers (``app/lan_observer/``): allowlists, both ways.

What the package may import, and who may import the package. Anything not named
here is refused, so a later phase that needs something new adds it here, where a
reviewer sees it. Never add something that can transmit, publish, or write a
contact, message or raw packet.

The rules hold for the package and for its API router, which reads the same
tables. They are checked on examples too: with an empty package a broken checker
would otherwise pass.
"""

import ast
import re

import pytest

from tests.source_scan import Module, app_modules, last_name
from tests.test_outbound_paths import NETWORK_CALLS

PACKAGE = "app.lan_observer"
ROUTER = "app/routers/lan_observers.py"

# Only `from <module> import <name>`, and only these names.
APP_NAMES = {
    "app.background_tasks": {"run_in_background"},
    "app.database": {"db"},
    # An advert's fields, and whether its signature is right.
    # And a channel message, for a key that is given.
    "app.decoder": {
        "ParsedAdvertisement",
        "decrypt_group_text",
        "parse_advertisement",
        "verify_advert_signature",
    },
    # The text of a compressed message. A pure function.
    "app.smaz": {"decode_message_body"},
    "app.outbound_guard": {
        "SOURCE_KEY",
        "DataSource",
        "LanDataRefused",
        "handling_lan_data",
        "is_handling_lan_data",
        "refusals",
    },
    # The hash that own packets have, computed on the frame. Pure functions; not
    # `payload_hash_for`, whose module writes packets.
    "app.path_utils": {"packet_identity_digest", "parse_packet_envelope"},
    # Not `broadcast_event`: that one hands on to integrations, push and phone apps.
    "app.websocket": {"ws_manager"},
}
PACKAGES = {
    "__future__",
    "aiomqtt",  # to subscribe; `publish` is refused below
    "asyncio",
    "collections",
    "contextlib",
    "dataclasses",
    "datetime",
    "enum",
    "hashlib",
    "json",
    "logging",
    "math",
    "pydantic",
    "re",
    "ssl",
    "statistics",
    "time",
    "typing",
}
ROUTER_PACKAGES = {"fastapi"}

# Names that would send, or lose the marker, whatever they are called on.
FORBIDDEN_NAMES = NETWORK_CALLS | {
    "Will",
    "__import__",
    "eval",
    "exec",
    "import_module",
    "publish",
    "run_in_executor",
}

# Who may import the package, and what for.
IMPORTERS = {
    "app/main.py": "starts and stops the subscriber",
    ROUTER: "the API",
    # Held to that one question by tests/test_outbound_paths.py.
    "app/routers/lan_actions.py": "asks whether the user allows an action",
}
# Its database access (`app.lan_observer.repository`) stays with the API alone.
REPOSITORY_IMPORTERS = {ROUTER}

_TABLE = re.compile(r"\b(?:FROM|INTO|JOIN|UPDATE|TABLE)\b(?:\s+IF(?:\s+NOT)?\s+EXISTS)?\s*(\w*)")
_COMMA_JOIN = re.compile(r"\bFROM\s+\w+(?:\s+\w+)?\s*,")
_LAN_TABLE = re.compile(r"\b(?:FROM|INTO|JOIN|UPDATE|TABLE|EXISTS)\s+lan_\w+")


def _is_ours(module: Module) -> bool:
    return module.path.startswith("app/lan_observer/") or module.path == ROUTER


def _strings(module: Module) -> list[tuple[int, str]]:
    return [
        (node.lineno, node.value)
        for node in module.nodes
        if isinstance(node, ast.Constant) and isinstance(node.value, str)
    ]


def package_problems(module: Module) -> list[str]:
    """What a module of the package (or its router) does that the rules refuse."""
    problems = []
    packages = PACKAGES | (ROUTER_PACKAGES if module.path == ROUTER else set())
    for node, target, name in module.import_statements():
        name = name.split(" as ")[0]
        if target.split(".")[0] != "app":
            if target.split(".")[0] not in packages:
                problems.append(f"{node.lineno}: imports {target}")
            continue
        own = f"{target}.{name}".startswith(f"{PACKAGE}.")
        if not own and name not in APP_NAMES.get(target, set()):
            problems.append(f"{node.lineno}: imports {name or 'all'} of {target}")
    for node in module.nodes:
        if last_name(node) in FORBIDDEN_NAMES:
            problems.append(f"{node.lineno}: uses {last_name(node)}")
        if isinstance(node, ast.Call) and any(k.arg in {"will", "context"} for k in node.keywords):
            problems.append(f"{node.lineno}: passes will or context")
    for line, text in _strings(module):
        if text in FORBIDDEN_NAMES:
            problems.append(f"{line}: names {text}")
        for table in _TABLE.findall(text):
            if table != "SET" and not table.startswith("lan_"):  # DO UPDATE SET is no table
                problems.append(f"{line}: SQL on {table or 'a table chosen at run time'}")
        if _COMMA_JOIN.search(text):
            problems.append(f"{line}: SQL with a comma join; write JOIN")
    return problems


def outsider_problems(module: Module) -> list[str]:
    """What a module outside the package does to reach it or its tables."""
    problems = []
    for node, target, name in module.import_statements():
        full = f"{target}.{name.split(' as ')[0]}"
        if not f"{full}.".startswith(f"{PACKAGE}."):
            continue
        if module.path not in IMPORTERS:
            problems.append(f"{node.lineno}: imports {full}")
        repository = f"{full}.".startswith(f"{PACKAGE}.repository.") or full == f"{PACKAGE}.*"
        if repository and module.path not in REPOSITORY_IMPORTERS:
            problems.append(f"{node.lineno}: imports the repository")
    for line, text in _strings(module):
        if PACKAGE in text and " " not in text:
            problems.append(f"{line}: names {text}")
        if _LAN_TABLE.search(text) and not module.path.startswith("app/migrations/"):
            problems.append(f"{line}: SQL on a LAN observer table")
    return problems


def test_the_package_exists_and_is_scanned():
    assert "app/lan_observer/__init__.py" in {m.path for m in app_modules() if _is_ours(m)}


def test_the_package_imports_nothing_that_can_send():
    problems = {m.path: package_problems(m) for m in app_modules() if _is_ours(m)}
    assert {path: found for path, found in problems.items() if found} == {}


def test_the_packet_functions_stay_in_pure_modules():
    """`app.path_utils`, `app.decoder` and `app.smaz` are allowed above because they can
    reach nothing.

    Everything it imports, at the top or inside a function, and what that imports.
    """
    modules = {m.path: m for m in app_modules()}
    to_read, seen, libraries = ["app.path_utils", "app.decoder", "app.smaz"], set(), set()
    while to_read:
        name = to_read.pop()
        seen.add(name)
        for _, target, _ in modules[f"{name.replace('.', '/')}.py"].import_statements():
            if target.split(".")[0] != "app":
                libraries.add(target.split(".")[0])
            elif target not in seen:
                to_read.append(target)
    assert seen <= {
        "app.path_utils",
        "app.meshcoreng",
        "app.decoder",
        "app.log_throttle",
        "app.smaz",
    }
    standard = {
        "__future__",
        "base64",
        "binascii",
        "collections",
        "dataclasses",
        "enum",
        "hashlib",
        "hmac",
        "typing",
    }
    assert libraries <= standard | {"logging", "time", "Crypto", "nacl"}


def test_nobody_else_reads_lan_observer_data():
    problems = {m.path: outsider_problems(m) for m in app_modules() if m.path != ROUTER}
    problems = {p: f for p, f in problems.items() if f and not p.startswith("app/lan_observer/")}
    assert problems == {}


# ── the checker itself ──────────────────────────────────────────────────

GOOD = """
from __future__ import annotations
import asyncio, json
import aiomqtt
from collections import deque
from app.database import db
from app.outbound_guard import handling_lan_data
from app.websocket import ws_manager
from app.lan_observer.repository import LanObserverRepository
from . import repository
from .topics import parse

SQL = "INSERT INTO lan_observers (key) VALUES (?) ON CONFLICT(key) DO UPDATE SET name = 1"
READ = "SELECT * FROM lan_receptions r JOIN lan_packets p ON p.hash = r.hash"

async def go(client):
    await client.subscribe("meshcore/#")
    await ws_manager.broadcast("lan_observer", {})
"""


def _package_module(source: str, path: str = "app/lan_observer/service.py") -> Module:
    return Module.from_source(path, source)


def test_allowed_code_passes():
    assert package_problems(_package_module(GOOD)) == []
    router = _package_module("from fastapi import APIRouter", ROUTER)
    assert package_problems(router) == []


@pytest.mark.parametrize(
    "line",
    [
        # the app's own ways out, and the writers of its own data
        "from app.websocket import broadcast_event",
        "from app.websocket import ws_manager, broadcast_event",
        "from app.websocket import broadcast_event as show",
        "from app import websocket",
        "import app.websocket",
        "import app",
        "from app.packet_processor import process_raw_packet",
        "from app.repository import ContactRepository",
        "from app.repository.raw_packets import payload_hash_for",
        "from app.path_utils import calculate_packet_hash",
        "from app.repository.messages import MessageRepository",
        "from app.services.radio_runtime import radio_runtime",
        "from app.fanout.manager import fanout_manager",
        "from ..fanout import manager",
        "from .. import radio",
        "from app.outbound_guard import _handling_lan_data",
        "from app.outbound_guard import *",
        "def f():\n    from app.push.send import send_push",
        # other libraries and escapes from the marker
        "import httpx",
        "import socket",
        "import threading",
        "import contextvars",
        "import importlib",
        "import sys",
        "from concurrent.futures import ThreadPoolExecutor",
        "from fastapi import APIRouter",
        "__import__('httpx')",
        "loop.run_in_executor(None, f)",
        "asyncio.open_connection('h', 1)",
        "asyncio.create_task(f(), context=c)",
        # writing to the broker
        "client.publish('t', b'')",
        "getattr(client, 'publish')('t')",
        "aiomqtt.Client('h', will=w)",
        # other tables
        "db.execute('SELECT * FROM contacts')",
        "db.execute('INSERT OR IGNORE INTO raw_packets VALUES (1)')",
        "db.execute('UPDATE messages SET acked = 1')",
        "db.execute('SELECT 1 FROM lan_packets p JOIN messages m ON 1')",
        "db.execute('SELECT 1 FROM lan_packets, messages')",
        "db.execute(f'DELETE FROM {table}')",
    ],
)
def test_refused_in_the_package(line):
    assert package_problems(_package_module(line)) != []


@pytest.mark.parametrize(
    "line",
    [
        "import app.lan_observer",
        "import app.lan_observer.repository as r",
        "from app import lan_observer",
        "from app.lan_observer import service",
        "from app.lan_observer.repository import LanObserverRepository",
        "from ..lan_observer import repository",
        "importlib.import_module('app.lan_observer.repository')",
        "db.execute('SELECT * FROM lan_packets')",
        "db.execute('SELECT 1 FROM messages JOIN lan_messages USING (hash)')",
        "db.execute('SELECT SUM(packets) FROM lan_hourly_packets')",
        "from app.lan_observer.counts import cells",
    ],
)
def test_refused_outside_the_package(line):
    assert outsider_problems(_package_module(line, "app/services/distress.py")) != []


def test_only_the_api_reaches_the_repository():
    start = "from app.lan_observer import service"
    read = "from app.lan_observer.repository import LanObserverRepository"
    assert outsider_problems(_package_module(start, "app/main.py")) == []
    assert outsider_problems(_package_module(read, "app/main.py")) != []
    assert outsider_problems(_package_module(read, "app/routers/lan_actions.py")) != []
    assert outsider_problems(_package_module(read, ROUTER)) == []
