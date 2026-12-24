import html
import logging
import os
import re
from mimetypes import guess_type
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import Headers
from starlette.staticfiles import NotModifiedResponse
from starlette.types import Scope

from app.repository.settings import AppSettingsRepository
from app.security_headers import shell_security_headers
from app.shared_look import insert_shared_look, shared_look_json
from app.web_manifest import DEFAULT_APP_NAME, web_manifest_response

logger = logging.getLogger(__name__)

INDEX_CACHE_CONTROL = "no-store"
ASSET_CACHE_CONTROL = "public, max-age=31536000, immutable"
STATIC_FILE_CACHE_CONTROL = "public, max-age=3600"
FRONTEND_BUILD_INSTRUCTIONS = (
    "Run 'cd frontend && npm install && npm run build', "
    "or use a release zip that includes frontend/prebuilt."
)

_TITLE_RE = re.compile(r"<title>[^<]*</title>")
_APPLE_TITLE_RE = re.compile(r'(<meta name="apple-mobile-web-app-title" content=")[^"]*(")')


# Copies the frontend build writes next to its scripts, styles and data files
# (frontend/src/bundling/precompress.ts), in order of preference. Serving them
# replaces gzipping a multi-megabyte bundle on every request.
_PRECOMPRESSED = (("br", ".br"), ("gzip", ".gz"))


def _accepted_encodings(accept_encoding: str) -> set[str]:
    """The content codings an Accept-Encoding header allows (q > 0), lower case.

    A ``*`` stands for every coding the header does not name.
    """
    accepted: set[str] = set()
    refused: set[str] = set()
    for part in accept_encoding.split(","):
        name, _, params = part.strip().partition(";")
        name = name.strip().lower()
        if not name:
            continue
        quality = 1.0
        for param in params.split(";"):
            key, _, value = param.strip().partition("=")
            if key.strip().lower() == "q":
                try:
                    quality = float(value)
                except ValueError:
                    quality = 0.0
        (accepted if quality > 0 else refused).add(name)
    if "*" in accepted:
        accepted.update(enc for enc, _ in _PRECOMPRESSED if enc not in refused)
    return accepted


def _precompressed_variant(path: Path, accept_encoding: str) -> tuple[Path, str] | None:
    """The best precompressed copy of ``path`` the client accepts, if one exists."""
    accepted = _accepted_encodings(accept_encoding)
    for encoding, suffix in _PRECOMPRESSED:
        candidate = path.with_name(path.name + suffix)
        if encoding in accepted and candidate.is_file():
            return candidate, encoding
    return None


def _has_precompressed(path: Path) -> bool:
    return any(path.with_name(path.name + suffix).is_file() for _, suffix in _PRECOMPRESSED)


def _encoded_file_response(
    path: Path, variant: tuple[Path, str], *, status_code: int = 200
) -> FileResponse:
    """The precompressed copy, typed as the original file."""
    encoded_path, encoding = variant
    return FileResponse(
        encoded_path,
        status_code=status_code,
        media_type=guess_type(path.name)[0] or "application/octet-stream",
        stat_result=os.stat(encoded_path),
        headers={"Content-Encoding": encoding},
    )


class CacheControlStaticFiles(StaticFiles):
    """StaticFiles variant that adds a fixed Cache-Control header and serves
    the build's precompressed copies to clients that accept them."""

    def __init__(self, *args, cache_control: str, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.cache_control = cache_control

    def file_response(
        self,
        full_path: str | os.PathLike[str],
        stat_result: os.stat_result,
        scope: Scope,
        status_code: int = 200,
    ) -> Response:
        request_headers = Headers(scope=scope)
        path = Path(full_path)
        variant = _precompressed_variant(path, request_headers.get("accept-encoding", ""))
        if variant is None:
            response = super().file_response(full_path, stat_result, scope, status_code)
        else:
            response = _encoded_file_response(path, variant, status_code=status_code)
            if self.is_not_modified(response.headers, request_headers):
                response = NotModifiedResponse(response.headers)
        response.headers["Cache-Control"] = self.cache_control
        if variant is not None or _has_precompressed(path):
            response.headers["Vary"] = "Accept-Encoding"
        return response


def _file_response(path: Path, *, cache_control: str, accept_encoding: str = "") -> FileResponse:
    variant = _precompressed_variant(path, accept_encoding)
    if variant is None:
        response = FileResponse(path, headers={"Cache-Control": cache_control})
    else:
        response = _encoded_file_response(path, variant)
        response.headers["Cache-Control"] = cache_control
    if variant is not None or _has_precompressed(path):
        response.headers["Vary"] = "Accept-Encoding"
    return response


async def _get_brand_name() -> str:
    """Return the custom brand name, or "" when unset or settings are unreadable."""
    try:
        settings = await AppSettingsRepository.get()
    except Exception:
        logger.debug("Brand name lookup failed; using the default app name", exc_info=True)
        return ""
    return (settings.brand_name or "").strip()


def _apply_brand_to_index(index_html: str, brand_name: str) -> str:
    """Replace the static <title> and iOS home-screen title with the brand name."""
    escaped = html.escape(brand_name, quote=True)
    index_html = _TITLE_RE.sub(lambda _m: f"<title>{escaped}</title>", index_html, count=1)
    return _APPLE_TITLE_RE.sub(lambda m: f"{m.group(1)}{escaped}{m.group(2)}", index_html, count=1)


async def _index_response(index_file: Path) -> Response:
    """Serve index.html with its security headers, brand name and shared look settings."""
    response = await _branded_index(index_file)
    response.headers.update(shell_security_headers(index_file))
    return response


async def _branded_index(index_file: Path) -> Response:
    brand_name = await _get_brand_name()
    look = await shared_look_json()
    if not brand_name and not look:
        return _file_response(index_file, cache_control=INDEX_CACHE_CONTROL)
    try:
        index_html = index_file.read_text(encoding="utf-8")
    except OSError:
        logger.warning("Could not read %s; serving it unchanged", index_file)
        return _file_response(index_file, cache_control=INDEX_CACHE_CONTROL)
    if brand_name:
        index_html = _apply_brand_to_index(index_html, brand_name)
    return HTMLResponse(
        insert_shared_look(index_html, look), headers={"Cache-Control": INDEX_CACHE_CONTROL}
    )


def _is_index_file(path: Path, index_file: Path) -> bool:
    """Return True when the requested file is the SPA shell index.html."""
    return path == index_file


def _validate_frontend_dir(frontend_dir: Path, *, log_failures: bool = True) -> tuple[bool, Path]:
    """Resolve and validate a built frontend directory."""
    frontend_dir = frontend_dir.resolve()
    index_file = frontend_dir / "index.html"

    if not frontend_dir.exists():
        if log_failures:
            logger.error("Frontend build directory not found at %s.", frontend_dir)
        return False, frontend_dir

    if not frontend_dir.is_dir():
        if log_failures:
            logger.error("Frontend build path is not a directory: %s.", frontend_dir)
        return False, frontend_dir

    if not index_file.exists():
        if log_failures:
            logger.error("Frontend index file not found at %s.", index_file)
        return False, frontend_dir

    return True, frontend_dir


def register_frontend_static_routes(app: FastAPI, frontend_dir: Path) -> bool:
    """Register frontend static file routes if a built frontend is available."""
    valid, frontend_dir = _validate_frontend_dir(frontend_dir)
    if not valid:
        return False

    index_file = frontend_dir / "index.html"
    assets_dir = frontend_dir / "assets"

    if assets_dir.exists() and assets_dir.is_dir():
        app.mount(
            "/assets",
            CacheControlStaticFiles(directory=assets_dir, cache_control=ASSET_CACHE_CONTROL),
            name="assets",
        )
    else:
        logger.warning(
            "Frontend assets directory missing at %s; /assets files will not be served",
            assets_dir,
        )

    @app.get("/")
    async def serve_index():
        """Serve the frontend index.html."""
        return await _index_response(index_file)

    @app.get("/site.webmanifest")
    async def serve_webmanifest(request: Request):
        """Serve a dynamic web manifest using the active request base URL."""
        app_name = await _get_brand_name() or DEFAULT_APP_NAME
        return web_manifest_response(request, app_name=app_name)

    @app.get("/{path:path}")
    async def serve_frontend(path: str, request: Request):
        """Serve frontend files, falling back to index.html for SPA routing."""
        if path == "api" or path.startswith("api/"):
            return JSONResponse(
                status_code=404,
                content={
                    "detail": (
                        "API endpoint not found. If you are seeing this in response to a "
                        "frontend request, you may be running a newer frontend with an older "
                        "backend or vice versa. A full update is suggested."
                    )
                },
            )

        file_path = (frontend_dir / path).resolve()
        try:
            file_path.relative_to(frontend_dir)
        except ValueError:
            raise HTTPException(status_code=404, detail="Not found") from None

        if file_path.exists() and file_path.is_file():
            if _is_index_file(file_path, index_file):
                return await _index_response(index_file)
            return _file_response(
                file_path,
                cache_control=STATIC_FILE_CACHE_CONTROL,
                accept_encoding=request.headers.get("accept-encoding", ""),
            )

        return await _index_response(index_file)

    logger.info("Serving frontend from %s", frontend_dir)
    return True


def register_first_available_frontend_static_routes(
    app: FastAPI, frontend_dirs: list[Path]
) -> Path | None:
    """Register frontend routes from the first valid build directory."""
    for i, candidate in enumerate(frontend_dirs):
        valid, resolved_candidate = _validate_frontend_dir(candidate, log_failures=False)
        if not valid:
            continue

        if register_frontend_static_routes(app, resolved_candidate):
            logger.info("Selected frontend build directory %s", resolved_candidate)
            return resolved_candidate

        if i < len(frontend_dirs) - 1:
            logger.warning("Frontend build at %s was unusable; trying fallback", resolved_candidate)

    logger.error(
        "No usable frontend build found. Searched: %s. %s API will continue without frontend routes.",
        ", ".join(str(path.resolve()) for path in frontend_dirs),
        FRONTEND_BUILD_INSTRUCTIONS,
    )
    return None


def register_frontend_missing_fallback(app: FastAPI) -> None:
    """Register a fallback route that tells the user to build the frontend."""

    @app.get("/", include_in_schema=False)
    async def frontend_not_built():
        return JSONResponse(
            status_code=404,
            content={"detail": f"Frontend not built. {FRONTEND_BUILD_INSTRUCTIONS}"},
        )
