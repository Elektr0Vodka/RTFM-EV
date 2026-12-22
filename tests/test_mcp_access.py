"""The MCP endpoint: switch, token, limits and what it may import."""

import ast
import asyncio
import contextlib
import logging
import os
import socket
import subprocess
import sys
from pathlib import Path

import httpx
import pytest
import uvicorn
from fastapi import FastAPI
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import ValidationError
from starlette.routing import Route

from app.config import Settings
from app.mcp_server import mcp_active, server
from app.mcp_server.server import ToolRunner, build_mcp_app
from app.security import add_optional_basic_auth_middleware

TOKEN = "t" * 32
INIT = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
        "protocolVersion": "2025-06-18",
        "capabilities": {},
        "clientInfo": {"name": "test", "version": "1"},
    },
}
HEADERS = {"accept": "application/json, text/event-stream"}


def _settings(**kwargs) -> Settings:
    return Settings(mcp_enabled=True, mcp_token=TOKEN, **kwargs)


@contextlib.asynccontextmanager
async def _app(settings: Settings):
    guarded, mcp = build_mcp_app(settings, radio_connected=lambda: False)
    app = FastAPI()

    @app.get("/api/health")
    async def health():
        return {"status": "ok"}

    app.router.routes.append(Route("/mcp", endpoint=guarded))
    add_optional_basic_auth_middleware(app, settings)
    async with mcp.session_manager.run():
        yield app


@contextlib.asynccontextmanager
async def _http(settings: Settings):
    async with _app(settings) as app:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            yield client


def test_disabled_is_404_and_loads_nothing():
    code = (
        "import sys\n"
        "from starlette.testclient import TestClient\n"
        "from app.main import app\n"
        "c = TestClient(app)\n"
        "print(c.post('/mcp', json={}).status_code, c.get('/mcp').status_code,"
        " 'mcp' in sys.modules)\n"
    )
    env = {k: v for k, v in os.environ.items() if not k.startswith("MESHCORE_")}
    result = subprocess.run(
        [sys.executable, "-c", code],
        capture_output=True,
        text=True,
        env=env | {"MESHCORE_DATABASE_PATH": ":memory:", "PYTHONIOENCODING": "utf-8"},
        cwd=Path(__file__).parent.parent,
        timeout=120,
    )
    assert result.stdout.strip().splitlines()[-1] == "404 404 False", result.stderr[-2000:]


@pytest.mark.parametrize("token", ["", "short", "x" * 31])
def test_enabled_needs_a_long_token(token):
    with pytest.raises(ValidationError, match="MESHCORE_MCP_TOKEN") as excinfo:
        Settings(mcp_enabled=True, mcp_token=token)
    if token:
        assert token not in str(excinfo.value)


def test_not_active_in_a_multi_radio_worker():
    assert mcp_active(_settings()) is True
    assert mcp_active(_settings(worker_token="w")) is False
    assert mcp_active(Settings()) is False


@pytest.mark.parametrize(
    "value",
    [None, "Bearer", "Bearer ", "Bearer wrong", f"Basic {TOKEN}", TOKEN, f"Bearer {TOKEN}x"],
)
async def test_missing_or_wrong_token(value):
    async with _http(_settings()) as client:
        headers = HEADERS | ({"authorization": value} if value else {})
        response = await client.post("/mcp", json=INIT, headers=headers)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


async def test_non_ascii_token_is_refused():
    async with _http(_settings()) as client:
        headers = HEADERS | {"authorization": "Bearer t\u00e9st".encode()}
        assert (await client.post("/mcp", json=INIT, headers=headers)).status_code == 401


async def test_the_two_logins_do_not_open_each_other():
    settings = _settings(basic_auth_username="u", basic_auth_password="p")
    bearer = {"authorization": f"Bearer {TOKEN}"}
    async with _http(settings) as client:
        basic = await client.post("/mcp", json=INIT, headers=HEADERS, auth=("u", "p"))
        assert basic.status_code == 401
        assert basic.headers["www-authenticate"] == "Bearer"
        assert (await client.get("/api/health", headers=bearer)).status_code == 401
        assert (await client.get("/mcpx", headers=bearer)).status_code == 401
        assert (await client.get("/mcp/../api/health", headers=bearer)).status_code == 401
        opened = await client.post("/mcp", json=INIT, headers=HEADERS | bearer)
        assert opened.status_code == 200
        assert opened.json()["result"]["serverInfo"]["name"] == "RTFM-EV"


async def test_a_web_page_is_refused():
    headers = HEADERS | {"authorization": f"Bearer {TOKEN}", "origin": "https://evil.example"}
    async with _http(_settings()) as client:
        assert (await client.post("/mcp", json=INIT, headers=headers)).status_code == 403


async def test_real_client_over_http(test_db):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    async with _app(_settings()) as app:
        config = uvicorn.Config(app, host="127.0.0.1", port=port, log_config=None, lifespan="off")
        web = uvicorn.Server(config)
        task = asyncio.create_task(web.serve())
        try:
            while not web.started:
                await asyncio.sleep(0.02)
            async with _client(f"http://127.0.0.1:{port}/mcp") as client:
                names = {tool.name for tool in (await client.list_tools()).tools}
                hints = [t.annotations.read_only_hint for t in (await client.list_tools()).tools]
                status = await client.call_tool("get_status", {})
                refused = await client.call_tool("search_messages", {"limit": 101})
                refused_hours = await client.call_tool("search_messages", {"hours": 169})
        finally:
            web.should_exit = True
            await task
    assert names == {
        "get_status",
        "list_channels",
        "search_messages",
        "find_nodes",
        "get_node",
        "get_node_telemetry",
        "get_mesh_health",
        "list_quiet_repeaters",
        "list_alerts",
    }
    assert all(hints)
    assert status.structured_content["radio_connected"] is False
    assert refused.is_error and refused_hours.is_error


@contextlib.asynccontextmanager
async def _client(url: str):
    import httpx2

    async with httpx2.AsyncClient(headers={"Authorization": f"Bearer {TOKEN}"}) as http:
        async with Client(streamable_http_client(url, http_client=http)) as client:
            yield client


def test_logging_is_untouched():
    root = logging.getLogger()
    before = (list(root.handlers), root.level, [h.formatter for h in root.handlers])
    build_mcp_app(_settings(), radio_connected=lambda: False)
    assert (list(root.handlers), root.level, [h.formatter for h in root.handlers]) == before


def test_package_does_not_import_the_radio():
    package = Path(server.__file__).parent
    imported = set()
    for path in package.glob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Import):
                imported |= {alias.name for alias in node.names}
            elif isinstance(node, ast.ImportFrom) and node.module:
                imported |= {node.module} | {f"{node.module}.{a.name}" for a in node.names}
    banned = ("app.radio", "app.services.radio_", "app.routers", "meshcore")
    sending = ("message_send", "fanout", "push", "keystore")
    assert not [n for n in imported if n.startswith(banned) or any(s in n for s in sending)]


async def test_third_call_waits():
    run, release, started = ToolRunner(), asyncio.Event(), []

    async def slow():
        started.append(1)
        await release.wait()

    calls = [asyncio.create_task(run.run("x", slow)) for _ in range(3)]
    await asyncio.sleep(0.05)
    assert len(started) == 2
    release.set()
    await asyncio.gather(*calls)
    assert len(started) == 3


async def test_slow_call_is_stopped_and_frees_its_slot(monkeypatch):
    monkeypatch.setattr(server, "CALL_TIMEOUT_SECONDS", 0.01)
    run = ToolRunner()
    for _ in range(3):
        with pytest.raises(ToolError, match="too long"):
            await run.run("x", lambda: asyncio.sleep(5))


async def test_failure_and_log_hold_no_content(caplog):
    async def broken():
        raise RuntimeError("SELECT secret-text FROM /app/data/meshcore.db")

    async def fine():
        return "secret-text"

    run = ToolRunner()
    with caplog.at_level(logging.INFO):
        with pytest.raises(ToolError) as excinfo:
            await run.run("search_messages", broken)
        await run.run("search_messages", fine)
    assert "SELECT" not in str(excinfo.value) and "/app" not in str(excinfo.value)
    assert "secret-text" not in caplog.text
    assert "MCP tool search_messages ok" in caplog.text
    assert "RuntimeError" in caplog.text


@pytest.mark.parametrize("path", ["/mcp/", "/mcp/anything", "/mcp/api/health"])
async def test_only_the_exact_path_skips_the_app_login(path):
    settings = _settings(basic_auth_username="u", basic_auth_password="p")
    async with _http(settings) as client:
        assert (await client.get(path)).status_code == 401


@pytest.mark.parametrize(
    ("root", "path", "challenge"),
    [("/mesh", "/mesh/mcp", "Bearer"), ("/mcp", "/mcp/api/health", "Basic")],
)
async def test_login_choice_follows_the_root_path(root, path, challenge):
    settings = _settings(basic_auth_username="u", basic_auth_password="p")
    async with _app(settings) as app:
        transport = httpx.ASGITransport(app=app, root_path=root)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            response = await client.post(path, json=INIT, headers=HEADERS)
    assert response.status_code == 401
    assert response.headers["www-authenticate"].startswith(challenge)


async def test_slow_sql_is_stopped_and_the_reader_is_free(tmp_path, monkeypatch):
    from app.database import Database

    monkeypatch.setattr(server, "CALL_TIMEOUT_SECONDS", 0.3)
    db = Database(str(tmp_path / "t.db"))
    await db.connect()

    async def slow():
        async with db.readonly() as conn:
            async with conn.execute(
                "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 1e9) "
                "SELECT COUNT(*) FROM c"
            ) as cursor:
                await cursor.fetchone()

    try:
        started = asyncio.get_running_loop().time()
        with pytest.raises(ToolError, match="too long"):
            await ToolRunner().run("x", slow)
        for _ in range(4):  # more than there are readers
            async with db.readonly() as conn:
                async with conn.execute("SELECT 1") as cursor:
                    assert await cursor.fetchone()
        assert asyncio.get_running_loop().time() - started < 3
    finally:
        await db.disconnect()
