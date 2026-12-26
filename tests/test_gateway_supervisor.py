"""Tests for the gateway worker supervisor (plan 30)."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

import httpx
import pytest

from app.gateway.registry import BleTransport, RadioRegistry, RegistryError, TcpTransport
from app.gateway.supervisor import WorkerSupervisor, build_worker_env

TESTS_DIR = Path(__file__).resolve().parent
KEY = "ab" * 32


def _fake_worker_command(entry, port: int) -> list[str]:
    return [
        sys.executable,
        "-m",
        "uvicorn",
        "--app-dir",
        str(TESTS_DIR),
        "gateway_fake_worker:app",
        "--host",
        "127.0.0.1",
        "--port",
        str(port),
        "--log-level",
        "warning",
    ]


def _crashing_command(entry, port: int) -> list[str]:
    return [sys.executable, "-c", "print('boom'); raise SystemExit(3)"]


def _registry(tmp_path) -> RadioRegistry:
    reg = RadioRegistry(tmp_path / "radios.json")
    reg.add(name="a", transport=TcpTransport(host="10.0.0.5"))
    return reg


def test_worker_env_sets_transport_database_and_token(tmp_path):
    reg = RadioRegistry(tmp_path / "radios.json")
    entry = reg.add(
        name="a",
        transport=BleTransport(address="AA:BB", pin="123456"),
        env={"MESHCORE_LOG_LEVEL": "DEBUG"},
    )
    env = build_worker_env(
        entry,
        "tok",
        base_env={
            "PATH": "/bin",
            "MESHCORE_MULTI_RADIO": "true",
            "MESHCORE_TCP_HOST": "old-host",
            "MESHCORE_BASIC_AUTH_USERNAME": "u",
            "MESHCORE_BASIC_AUTH_PASSWORD": "p",
            "MESHCORE_HOST_REPEATER_ENABLED": "true",
        },
    )
    assert env["PATH"] == "/bin"
    assert env["MESHCORE_BLE_ADDRESS"] == "AA:BB"
    assert env["MESHCORE_BLE_PIN"] == "123456"
    assert env["MESHCORE_DATABASE_PATH"] == entry.database_path
    assert env["MESHCORE_WORKER_TOKEN"] == "tok"
    assert env["MESHCORE_LOG_LEVEL"] == "DEBUG"
    assert env["MESHCORE_HOST_REPEATER_ENABLED"] == "true"
    for gone in (
        "MESHCORE_MULTI_RADIO",
        "MESHCORE_TCP_HOST",
        "MESHCORE_BASIC_AUTH_USERNAME",
        "MESHCORE_BASIC_AUTH_PASSWORD",
    ):
        assert gone not in env


async def test_worker_reaches_running_and_reports_health(tmp_path, monkeypatch):
    monkeypatch.setenv("FAKE_PUBLIC_KEY", KEY)
    seen: list[tuple[int, str]] = []

    async def on_health(radio_id: int, health: dict) -> None:
        seen.append((radio_id, health["radio_identity"]["public_key"]))

    async with httpx.AsyncClient() as client:
        supervisor = WorkerSupervisor(
            _registry(tmp_path),
            client=client,
            command_factory=_fake_worker_command,
            on_health=on_health,
        )
        await supervisor.start(1)
        try:
            for _ in range(150):
                await supervisor.tick()
                if supervisor.worker(1).state == "running":
                    break
                await asyncio.sleep(0.2)
            assert supervisor.view(1) == {
                "state": "running",
                "restarts": 0,
                "radio_connected": False,
                "radio_name": "Fake",
            }
            assert seen[0] == (1, KEY)
            assert (tmp_path / "radios" / "1").is_dir()
        finally:
            await supervisor.stop(1)
    assert supervisor.view(1)["state"] == "stopped"
    assert supervisor.worker(1).process is None


async def test_crashed_worker_restarts_after_backoff(tmp_path):
    now = [100.0]
    async with httpx.AsyncClient() as client:
        supervisor = WorkerSupervisor(
            _registry(tmp_path),
            client=client,
            command_factory=_crashing_command,
            clock=lambda: now[0],
        )
        await supervisor.start(1)
        worker = supervisor.worker(1)
        await worker.process.wait()
        await asyncio.sleep(0.2)
        await supervisor.tick()
        assert worker.state == "crashed"
        assert worker.restarts == 1
        assert "boom" in supervisor.log_lines(1)

        await supervisor.tick()
        assert worker.process is None

        now[0] += 2.1
        await supervisor.tick()
        assert worker.state == "starting"
        assert worker.process is not None
        await supervisor.stop(1)


async def test_stop_keeps_worker_down(tmp_path):
    now = [100.0]
    async with httpx.AsyncClient() as client:
        supervisor = WorkerSupervisor(
            _registry(tmp_path),
            client=client,
            command_factory=_crashing_command,
            clock=lambda: now[0],
        )
        await supervisor.start(1)
        await supervisor.stop(1)
        now[0] += 500
        await supervisor.tick()
        assert supervisor.worker(1).process is None
        assert supervisor.view(1)["state"] == "stopped"


async def test_start_of_removed_radio_does_nothing(tmp_path):
    async with httpx.AsyncClient() as client:
        supervisor = WorkerSupervisor(
            _registry(tmp_path), client=client, command_factory=_crashing_command
        )
        await supervisor.start(99)
        assert supervisor.worker(99).process is None
        assert supervisor.view(99)["state"] == "stopped"


def test_worker_env_does_not_inherit_the_tak_stream(tmp_path):
    reg = RadioRegistry(tmp_path / "radios.json")
    plain = reg.add(name="a", transport=TcpTransport(host="10.0.0.5"))
    streaming = reg.add(
        name="b",
        transport=TcpTransport(host="10.0.0.6"),
        env={"MESHCORE_TAK_STREAM_ENABLED": "true", "MESHCORE_TAK_STREAM_PORT": "8090"},
    )
    base = {
        "MESHCORE_TAK_STREAM_ENABLED": "true",
        "MESHCORE_TAK_STREAM_HOST": "0.0.0.0",
        "MESHCORE_TAK_STREAM_PORT": "8088",
    }
    # One port cannot serve every worker: the gateway's setting is not passed on...
    env = build_worker_env(plain, "tok", base_env=base)
    assert not any(key.startswith("MESHCORE_TAK_STREAM_") for key in env)
    # ...but a radio can run its own stream on its own port.
    env = build_worker_env(streaming, "tok", base_env=base)
    assert env["MESHCORE_TAK_STREAM_ENABLED"] == "true"
    assert env["MESHCORE_TAK_STREAM_PORT"] == "8090"


async def test_worker_updating_its_database_is_not_running_yet(tmp_path):
    answers = [{"status": "migrating"}, {"status": "degraded"}]
    seen: list[int] = []

    async def on_health(radio_id: int, _health: dict) -> None:
        seen.append(radio_id)

    transport = httpx.MockTransport(lambda _request: httpx.Response(200, json=answers.pop(0)))
    async with httpx.AsyncClient(transport=transport) as client:
        supervisor = WorkerSupervisor(_registry(tmp_path), client=client, on_health=on_health)
        worker = supervisor.worker(1)
        worker.state = "starting"
        await supervisor._probe(worker)
        assert (worker.state, worker.migrating, seen) == ("starting", True, [])
        await supervisor._probe(worker)
        assert (worker.state, worker.migrating, seen) == ("running", False, [1])


def test_only_a_radio_added_after_the_first_is_told_so(tmp_path):
    """Decides whether a new database starts with the look of a new install."""
    reg = RadioRegistry(tmp_path / "radios.json")
    first = reg.add(name="a", transport=TcpTransport(host="10.0.0.5"))
    second = reg.add(name="b", transport=TcpTransport(host="10.0.0.6"))
    # Whatever the gateway itself was started with does not reach a worker.
    base = {"MESHCORE_ADDED_RADIO": "true"}
    assert "MESHCORE_ADDED_RADIO" not in build_worker_env(first, "tok", base_env=base)
    assert build_worker_env(second, "tok", base_env={})["MESHCORE_ADDED_RADIO"] == "true"

    # Still an added radio when the first one is gone: ids are never reused.
    reg.remove(first.id)
    third = reg.add(name="c", transport=TcpTransport(host="10.0.0.7"))
    assert build_worker_env(third, "tok", base_env={})["MESHCORE_ADDED_RADIO"] == "true"

    with pytest.raises(RegistryError):
        reg.update(second.id, env={"MESHCORE_ADDED_RADIO": "false"})
