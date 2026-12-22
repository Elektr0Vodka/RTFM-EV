"""Tests for optional app-wide HTTP Basic authentication."""

from __future__ import annotations

import base64

import pytest
from fastapi import FastAPI, WebSocket
from fastapi.testclient import TestClient
from starlette.testclient import WebSocketDenialResponse

from app.config import Settings
from app.security import add_optional_basic_auth_middleware


def _auth_header(username: str, password: str) -> dict[str, str]:
    token = base64.b64encode(f"{username}:{password}".encode()).decode("ascii")
    return {"Authorization": f"Basic {token}"}


def _build_app(*, username: str = "", password: str = "") -> FastAPI:
    settings = Settings(
        serial_port="",
        tcp_host="",
        ble_address="",
        basic_auth_username=username,
        basic_auth_password=password,
    )
    app = FastAPI()
    add_optional_basic_auth_middleware(app, settings)

    @app.get("/protected")
    async def protected():
        return {"ok": True}

    @app.websocket("/ws")
    async def websocket_endpoint(websocket: WebSocket) -> None:
        await websocket.accept()
        await websocket.send_json({"ok": True})
        await websocket.close()

    return app


def test_http_request_is_denied_without_basic_auth_credentials():
    app = _build_app(username="mesh", password="secret")

    with TestClient(app) as client:
        response = client.get("/protected")

    assert response.status_code == 401
    assert response.json() == {"detail": "Unauthorized"}
    assert response.headers["www-authenticate"] == 'Basic realm="RemoteTerm", charset="UTF-8"'
    assert response.headers["cache-control"] == "no-store"


def test_http_request_is_allowed_with_valid_basic_auth_credentials():
    app = _build_app(username="mesh", password="secret")

    with TestClient(app) as client:
        response = client.get("/protected", headers=_auth_header("mesh", "secret"))

    assert response.status_code == 200
    assert response.json() == {"ok": True}


def test_http_request_accepts_case_insensitive_basic_auth_scheme():
    app = _build_app(username="mesh", password="secret")
    header = _auth_header("mesh", "secret")
    header["Authorization"] = header["Authorization"].replace("Basic", "basic")

    with TestClient(app) as client:
        response = client.get("/protected", headers=header)

    assert response.status_code == 200
    assert response.json() == {"ok": True}


def test_websocket_handshake_is_denied_without_basic_auth_credentials():
    app = _build_app(username="mesh", password="secret")

    with TestClient(app) as client:
        with pytest.raises(WebSocketDenialResponse) as exc_info:
            with client.websocket_connect("/ws"):
                pass

    response = exc_info.value
    assert response.status_code == 401
    assert response.json() == {"detail": "Unauthorized"}
    assert response.headers["www-authenticate"] == 'Basic realm="RemoteTerm", charset="UTF-8"'


def test_websocket_handshake_is_allowed_with_valid_basic_auth_credentials():
    app = _build_app(username="mesh", password="secret")

    with TestClient(app) as client:
        with client.websocket_connect("/ws", headers=_auth_header("mesh", "secret")) as websocket:
            assert websocket.receive_json() == {"ok": True}


def test_non_ascii_credentials_that_are_wrong_are_denied():
    app = _build_app(username="mesh", password="secret")

    with TestClient(app) as client:
        for username, password in (("mésh", "secret"), ("mesh", "sécret"), ("mésh", "sécret")):
            response = client.get("/protected", headers=_auth_header(username, password))
            assert response.status_code == 401


def test_correct_non_ascii_credentials_are_accepted():
    app = _build_app(username="gebruikér", password="wachtwoord-ÿ-пароль")

    with TestClient(app) as client:
        ok = client.get("/protected", headers=_auth_header("gebruikér", "wachtwoord-ÿ-пароль"))
        wrong = client.get("/protected", headers=_auth_header("gebruikér", "wachtwoord-y"))

    assert ok.status_code == 200
    assert wrong.status_code == 401


def test_password_is_compared_even_when_the_username_is_wrong(monkeypatch):
    calls = []

    def record(a, b):
        calls.append((a, b))
        return a == b

    monkeypatch.setattr("app.security.secrets.compare_digest", record)
    app = _build_app(username="mesh", password="secret")

    with TestClient(app) as client:
        response = client.get("/protected", headers=_auth_header("other", "secret"))

    assert response.status_code == 401
    assert calls == [(b"other", b"mesh"), (b"secret", b"secret")]
