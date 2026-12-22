"""A local HTTP server that stands in for a model provider. Never leaves the host."""

import json
import threading
import time
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any


@dataclass
class SeenRequest:
    path: str
    headers: dict[str, str]
    body: Any


class FakeLlmServer:
    """Answers with the queued replies in order; the last one repeats."""

    def __init__(self) -> None:
        self.requests: list[SeenRequest] = []
        self.delay = 0.0
        self._replies: list[tuple[int, bytes, dict[str, str]]] = []
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self) -> None:
                raw = self.rfile.read(int(self.headers.get("content-length", 0)))
                headers = {k.lower(): v for k, v in self.headers.items()}
                outer.requests.append(SeenRequest(self.path, headers, json.loads(raw)))
                time.sleep(outer.delay)
                replies = outer._replies
                status, body, extra = replies.pop(0) if len(replies) > 1 else replies[0]
                try:
                    self.send_response(status)
                    self.send_header("content-length", str(len(body)))
                    for name, value in extra.items():
                        self.send_header(name, value)
                    self.end_headers()
                    self.wfile.write(body)
                except OSError:
                    pass  # the client gave up first, as the timeout test wants

            def log_message(self, format: str, *args: Any) -> None:
                pass

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self._server.daemon_threads = True
        self.url = f"http://127.0.0.1:{self._server.server_address[1]}"
        threading.Thread(target=self._server.serve_forever, args=(0.05,), daemon=True).start()

    def reply(self, status: int, body: Any, headers: dict[str, str] | None = None) -> None:
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        self._replies.append((status, raw, headers or {}))

    def close(self) -> None:
        self._server.shutdown()
        self._server.server_close()
