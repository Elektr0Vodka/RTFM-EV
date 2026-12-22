"""The token check in front of the MCP endpoint."""

import json
import secrets

from starlette.datastructures import Headers

_BODY = json.dumps({"detail": "Unauthorized"}).encode()


class BearerGuard:
    """Only lets requests with ``Authorization: Bearer <token>`` through."""

    def __init__(self, app, *, token: str) -> None:
        self.app = app
        self._token = token.encode()

    async def __call__(self, scope, receive, send) -> None:
        scheme, _, supplied = Headers(scope=scope).get("authorization", "").partition(" ")
        # As bytes: compare_digest raises on non-ASCII text.
        if scheme.lower() == "bearer" and secrets.compare_digest(
            supplied.strip().encode(), self._token
        ):
            await self.app(scope, receive, send)
            return
        await send(
            {
                "type": "http.response.start",
                "status": 401,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"cache-control", b"no-store"),
                    (b"content-length", str(len(_BODY)).encode()),
                    (b"www-authenticate", b"Bearer"),
                ],
            }
        )
        await send({"type": "http.response.body", "body": _BODY})
