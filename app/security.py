"""ASGI middleware for optional app-wide HTTP Basic authentication."""

from __future__ import annotations

import base64
import binascii
import json
import logging
import secrets
from typing import Any

from starlette.datastructures import Headers

from app.mcp_server import mcp_active
from app.wardrive.module import API_PREFIX, PAGE_PREFIX, wardrive_active

logger = logging.getLogger(__name__)

_AUTH_REALM = "RemoteTerm"
_UNAUTHORIZED_BODY = json.dumps({"detail": "Unauthorized"}).encode("utf-8")


class BasicAuthMiddleware:
    """Protect all HTTP and WebSocket entrypoints with HTTP Basic auth."""

    def __init__(
        self,
        app,
        *,
        username: str,
        password: str,
        realm: str = _AUTH_REALM,
        exempt_prefixes: tuple[str, ...] = (),
        exempt_paths: tuple[str, ...] = (),
    ) -> None:
        self.app = app
        self.username = username
        self.password = password
        self.realm = realm
        self.exempt_prefixes = exempt_prefixes
        self.exempt_paths = exempt_paths
        self._challenge_value = f'Basic realm="{realm}", charset="UTF-8"'.encode("latin-1")

    def _is_exempt(self, path: str) -> bool:
        """A prefix ending in "/" matches below it; one without also matches
        itself exactly, so "/wardrive" covers "/wardrive" and "/wardrive/..."
        but not "/wardrivex".

        uvicorn hands over the decoded path without resolving dot segments,
        and the SPA fallback resolves them itself, so a path with a "." or
        ".." segment or a backslash is never exempt: "/wardrive/../x" must
        not reach "/x" without a login."""
        if "\\" in path or any(seg in (".", "..") for seg in path.split("/")):
            return False
        for prefix in self.exempt_prefixes:
            if prefix.endswith("/"):
                if path.startswith(prefix):
                    return True
            elif path == prefix or path.startswith(prefix + "/"):
                return True
        return False

    @staticmethod
    def _route_path(scope: dict[str, Any]) -> str:
        """The path the router matches: without uvicorn's ``--root-path``."""
        path, root = scope.get("path", ""), scope.get("root_path", "")
        return path[len(root) :] if root and path.startswith(f"{root}/") else path

    def _is_authorized(self, scope: dict[str, Any]) -> bool:
        headers = Headers(scope=scope)
        authorization = headers.get("authorization")
        if not authorization:
            return False

        scheme, _, token = authorization.partition(" ")
        if not token or scheme.lower() != "basic":
            return False

        token = token.strip()
        try:
            decoded = base64.b64decode(token, validate=True).decode("utf-8")
        except (binascii.Error, UnicodeDecodeError):
            logger.debug("Rejecting malformed basic auth header")
            return False

        username, sep, password = decoded.partition(":")
        if not sep:
            return False

        # As bytes: compare_digest raises on non-ASCII text. Both comparisons
        # always run, so the timing does not tell whether the username is right.
        username_ok = secrets.compare_digest(username.encode(), self.username.encode())
        password_ok = secrets.compare_digest(password.encode(), self.password.encode())
        return username_ok and password_ok

    async def _send_http_unauthorized(self, send) -> None:
        await send(
            {
                "type": "http.response.start",
                "status": 401,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"cache-control", b"no-store"),
                    (b"content-length", str(len(_UNAUTHORIZED_BODY)).encode("ascii")),
                    (b"www-authenticate", self._challenge_value),
                ],
            }
        )
        await send(
            {
                "type": "http.response.body",
                "body": _UNAUTHORIZED_BODY,
            }
        )

    async def _send_websocket_unauthorized(self, send) -> None:
        await send(
            {
                "type": "websocket.http.response.start",
                "status": 401,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"cache-control", b"no-store"),
                    (b"content-length", str(len(_UNAUTHORIZED_BODY)).encode("ascii")),
                    (b"www-authenticate", self._challenge_value),
                ],
            }
        )
        await send(
            {
                "type": "websocket.http.response.body",
                "body": _UNAUTHORIZED_BODY,
            }
        )

    async def __call__(self, scope, receive, send) -> None:
        scope_type = scope["type"]
        if scope_type not in {"http", "websocket"}:
            await self.app(scope, receive, send)
            return

        if (
            self._is_exempt(scope.get("path", ""))
            or self._route_path(scope) in self.exempt_paths
            or self._is_authorized(scope)
        ):
            await self.app(scope, receive, send)
            return

        if scope_type == "http":
            await self._send_http_unauthorized(send)
            return

        await self._send_websocket_unauthorized(send)


def add_optional_basic_auth_middleware(app, settings) -> None:
    """Enable app-wide basic auth when configured via environment variables."""
    if not settings.basic_auth_enabled:
        return

    # The wardrive page and its API have their own accounts and sessions; the
    # owner admin (/api/wardrive-admin/) stays behind this login.
    exempt = (PAGE_PREFIX, API_PREFIX) if wardrive_active(settings) else ()
    app.add_middleware(
        BasicAuthMiddleware,
        username=settings.basic_auth_username,
        password=settings.basic_auth_password,
        exempt_prefixes=exempt,
        # Its own token guards it (app/mcp_server/access.py). Only this exact path.
        exempt_paths=("/mcp",) if mcp_active(settings) else (),
    )


WORKER_TOKEN_HEADER = "x-rtfm-worker-token"
_FORBIDDEN_BODY = json.dumps({"detail": "Forbidden"}).encode("utf-8")


class WorkerTokenMiddleware:
    """Multi-radio mode: only serve requests that came through the gateway.

    The gateway starts each worker with a random token and adds it to every
    request it forwards. Without this, any local process could reach a worker
    on its loopback port and skip the gateway's Basic auth.
    """

    def __init__(self, app, *, token: str) -> None:
        self.app = app
        self._token = token.encode("utf-8")

    async def __call__(self, scope, receive, send) -> None:
        scope_type = scope["type"]
        if scope_type not in {"http", "websocket"}:
            await self.app(scope, receive, send)
            return

        supplied = Headers(scope=scope).get(WORKER_TOKEN_HEADER, "")
        if secrets.compare_digest(supplied.encode("utf-8"), self._token):
            await self.app(scope, receive, send)
            return

        prefix = "websocket.http.response" if scope_type == "websocket" else "http.response"
        await send(
            {
                "type": f"{prefix}.start",
                "status": 403,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"cache-control", b"no-store"),
                    (b"content-length", str(len(_FORBIDDEN_BODY)).encode("ascii")),
                ],
            }
        )
        await send({"type": f"{prefix}.body", "body": _FORBIDDEN_BODY})


def add_optional_worker_token_middleware(app, settings) -> None:
    """Gate the app behind the gateway's token when one is configured."""
    if not settings.worker_token:
        return

    app.add_middleware(WorkerTokenMiddleware, token=settings.worker_token)
