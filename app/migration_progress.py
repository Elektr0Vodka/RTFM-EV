"""Answer HTTP while startup migrations run.

Migrations can take minutes on a large database. ``lifespan`` (``app/main.py``)
arms ``migration_progress`` before the database opens; when ``run_migrations``
finds pending work it calls ``begin``, the lifespan then lets the server listen
and finishes startup in the background. Until that is done
``MigrationGateMiddleware`` answers every request itself, so no route can touch
the database in the middle of a migration. Nothing here reads the database.
"""

import asyncio
from pathlib import Path
from typing import Any

from starlette.datastructures import Headers
from starlette.responses import HTMLResponse, JSONResponse, Response

MIGRATING_STATUS = "migrating"
MIGRATING_CODE = "database_migrating"
PAGE_HEADER = "X-RTFM-Database-Update"
RETRY_AFTER_SECONDS = 5


class MigrationProgress:
    def __init__(self) -> None:
        self.active = False
        self.current_version = 0
        self.target_version = 0
        self.running = 0
        self.step = 0
        self.total = 0
        self._pending: asyncio.Event | None = None

    def arm(self, db_path: str) -> asyncio.Event:
        """Returns an event that is set once ``begin`` finds migrations to run.

        Not armed for a database that does not exist yet: creating one runs every
        migration on empty tables, which is a first start and not an update.
        """
        self.finish()
        pending = asyncio.Event()
        path = Path(db_path)
        if path.is_file() and path.stat().st_size > 0:
            self._pending = pending
        return pending

    def begin(self, current_version: int, pending: list[int]) -> None:
        if self._pending is None or not pending:
            return
        self.current_version = current_version
        self.target_version = pending[-1]
        self.running = pending[0]
        self.step = 1
        self.total = len(pending)
        self.active = True
        self._pending.set()

    def advance(self, step: int, version: int, current_version: int) -> None:
        self.step = step
        self.running = version
        self.current_version = current_version

    def finish(self) -> None:
        self.active = False
        self._pending = None

    def snapshot(self) -> dict[str, int]:
        return {
            "current_version": self.current_version,
            "target_version": self.target_version,
            "running": self.running,
            "step": self.step,
            "total": self.total,
        }


migration_progress = MigrationProgress()


class MigrationGateMiddleware:
    """Passes everything through unless a startup migration is running."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: dict, receive: Any, send: Any) -> None:
        if not migration_progress.active or scope["type"] not in {"http", "websocket"}:
            await self.app(scope, receive, send)
            return
        # Plain build files. An app that is already open may still load one.
        if scope["type"] == "http" and scope["path"].startswith("/assets/"):
            await self.app(scope, receive, send)
            return
        await _gate_response(scope)(scope, receive, send)


def _gate_response(scope: dict) -> Response:
    path = scope["path"]
    headers = {"Cache-Control": "no-store"}
    body = {
        "detail": "The database is being updated. Try again in a moment.",
        "code": MIGRATING_CODE,
        "migration": migration_progress.snapshot(),
    }
    is_read = scope["type"] == "http" and scope["method"] in {"GET", "HEAD"}
    if is_read and path == "/api/health":
        # 200 on purpose: the process is alive and busy. A health check that
        # restarts on an error status would throw the running migration away.
        return JSONResponse(
            {"status": MIGRATING_STATUS, "radio_connected": False, **body}, headers=headers
        )

    headers["Retry-After"] = str(RETRY_AFTER_SECONDS)
    request_headers = Headers(scope=scope)
    is_api = path == "/api" or path.startswith("/api/")
    wants_html = path == "/" or "text/html" in request_headers.get("accept", "")
    if is_read and wants_html and not is_api:
        headers[PAGE_HEADER] = "1"
        page = render_page(request_headers.get("accept-language", ""))
        return HTMLResponse(page, status_code=503, headers=headers)
    return JSONResponse(body, status_code=503, headers=headers)


_TEXTS = {
    "en": {
        "title": "Updating the database",
        "intro": "RTFM-EV was updated and is now updating its database. "
        "On a large database this can take minutes.",
        "warning": "Do not restart the app or the container: the running step would start "
        "again from the beginning.",
        "step": "Step {step} of {total} (migration {running})",
        "auto": "This page opens the app by itself when it is done.",
        "lost": "The server does not answer. This page keeps trying. If it stays like this, "
        "look in the server log.",
    },
    "nl": {
        "title": "De database wordt bijgewerkt",
        "intro": "RTFM-EV is bijgewerkt en werkt nu de database bij. "
        "Bij een grote database kan dit minuten duren.",
        "warning": "Herstart de app of de container niet: de lopende stap begint dan weer "
        "van voren af aan.",
        "step": "Stap {step} van {total} (migratie {running})",
        "auto": "Deze pagina opent de app vanzelf zodra het klaar is.",
        "lost": "De server antwoordt niet. Deze pagina blijft het proberen. Blijft dit zo, "
        "kijk dan in het serverlogboek.",
    },
    "de": {
        "title": "Die Datenbank wird aktualisiert",
        "intro": "RTFM-EV wurde aktualisiert und aktualisiert jetzt die Datenbank. "
        "Bei einer großen Datenbank kann das Minuten dauern.",
        "warning": "Starte die App oder den Container nicht neu: Der laufende Schritt "
        "beginnt sonst wieder von vorn.",
        "step": "Schritt {step} von {total} (Migration {running})",
        "auto": "Diese Seite öffnet die App von selbst, sobald es fertig ist.",
        "lost": "Der Server antwortet nicht. Diese Seite versucht es weiter. Bleibt es dabei, "
        "sieh im Serverprotokoll nach.",
    },
}


def pick_language(accept_language: str) -> str:
    """The best supported language in an Accept-Language header, else English."""
    best, best_quality = "en", 0.0
    for part in accept_language.split(","):
        tag, _, params = part.strip().partition(";")
        language = tag.strip().lower().split("-")[0]
        try:
            quality = float(params.strip().removeprefix("q=") or 1)
        except ValueError:
            quality = 0.0
        if language in _TEXTS and quality > best_quality:
            best, best_quality = language, quality
    return best


# The script asks for this same address again: that works behind any sub-path
# (reverse proxy, Home Assistant Ingress, multi-radio workspace). Only a real
# answer without our header opens the app; a proxy's 502 while the server is
# away does not.
_PAGE = """<!DOCTYPE html>
<html lang="__LANG__">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>__TITLE__</title>
<noscript><meta http-equiv="refresh" content="__RETRY__"></noscript>
<style>
body { margin: 0; min-height: 100vh; display: flex; align-items: center;
  justify-content: center; font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 32rem; padding: 1.5rem; }
h1 { font-size: 1.4rem; margin: 0 0 .75rem; }
#step { font-weight: 600; }
</style>
</head>
<body>
<main>
<h1>__TITLE__</h1>
<p>__INTRO__</p>
<div id="busy">
<p id="step" role="status">__STEP__</p>
<p><strong>__WARNING__</strong></p>
<p>__AUTO__</p>
</div>
<p id="lost" role="alert" hidden>__LOST__</p>
</main>
<script>
(function () {
  var lost = document.getElementById('lost');
  var busy = document.getElementById('busy');
  var step = document.getElementById('step');
  function again() { setTimeout(check, __RETRY__000); }
  function check() {
    fetch(location.href, { cache: 'no-store', headers: { Accept: 'text/html' } })
      .then(function (response) {
        if (response.headers.get('__HEADER__')) {
          return response.text().then(function (html) {
            var page = new DOMParser().parseFromString(html, 'text/html');
            step.textContent = page.getElementById('step').textContent;
            busy.hidden = false;
            lost.hidden = true;
            again();
          });
        }
        if (response.status >= 500) throw new Error('HTTP ' + response.status);
        location.reload();
      })
      .catch(function () { busy.hidden = true; lost.hidden = false; again(); });
  }
  again();
})();
</script>
</body>
</html>
"""


def render_page(accept_language: str) -> str:
    language = pick_language(accept_language)
    texts = _TEXTS[language]
    step = texts["step"].format(**migration_progress.snapshot())
    replacements = {
        "__LANG__": language,
        "__TITLE__": texts["title"],
        "__INTRO__": texts["intro"],
        "__STEP__": step,
        "__WARNING__": texts["warning"],
        "__AUTO__": texts["auto"],
        "__LOST__": texts["lost"],
        "__HEADER__": PAGE_HEADER,
        "__RETRY__": str(RETRY_AFTER_SECONDS),
    }
    page = _PAGE
    for marker, value in replacements.items():
        page = page.replace(marker, value)
    return page
