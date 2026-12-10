import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import frontend_static
from app.frontend_static import (
    ASSET_CACHE_CONTROL,
    DEFAULT_APP_NAME,
    FRONTEND_BUILD_INSTRUCTIONS,
    INDEX_CACHE_CONTROL,
    STATIC_FILE_CACHE_CONTROL,
    register_first_available_frontend_static_routes,
    register_frontend_missing_fallback,
    register_frontend_static_routes,
)


def test_missing_dist_keeps_app_running(tmp_path):
    app = FastAPI()
    missing_dist = tmp_path / "frontend" / "dist"

    registered = register_frontend_static_routes(app, missing_dist)

    assert registered is False

    # Register the fallback like main.py does
    register_frontend_missing_fallback(app)

    with TestClient(app) as client:
        resp = client.get("/")
        assert resp.status_code == 404
        assert FRONTEND_BUILD_INSTRUCTIONS in resp.json()["detail"]


def test_missing_index_skips_frontend_routes(tmp_path):
    app = FastAPI()
    dist_dir = tmp_path / "frontend" / "dist"
    dist_dir.mkdir(parents=True)

    registered = register_frontend_static_routes(app, dist_dir)

    assert registered is False


def test_valid_dist_serves_static_and_spa_fallback(tmp_path):
    app = FastAPI()
    dist_dir = tmp_path / "frontend" / "dist"
    assets_dir = dist_dir / "assets"
    dist_dir.mkdir(parents=True)
    assets_dir.mkdir(parents=True)

    index_file = dist_dir / "index.html"
    index_file.write_text("<html><body>index page</body></html>")
    (dist_dir / "robots.txt").write_text("User-agent: *")
    (assets_dir / "app.js").write_text("console.log('ok');")

    registered = register_frontend_static_routes(app, dist_dir)
    assert registered is True

    with TestClient(app) as client:
        root_response = client.get("/")
        assert root_response.status_code == 200
        assert "index page" in root_response.text
        assert root_response.headers["cache-control"] == INDEX_CACHE_CONTROL

        manifest_response = client.get("/site.webmanifest")
        assert manifest_response.status_code == 200
        assert manifest_response.headers["content-type"].startswith("application/manifest+json")
        assert manifest_response.headers["cache-control"] == "no-store"
        manifest = manifest_response.json()
        assert manifest["start_url"] == "http://testserver/"
        assert manifest["scope"] == "http://testserver/"
        assert manifest["id"] == "http://testserver/"
        assert manifest["display"] == "standalone"
        # The frontend has no drag region and does not keep clear of the window
        # buttons, so the overlay must not be offered.
        assert "window-controls-overlay" not in manifest.get("display_override", [])
        # No database in this test, so the brand lookup falls back to the default.
        assert manifest["name"] == DEFAULT_APP_NAME
        assert manifest["short_name"] == DEFAULT_APP_NAME
        icon_srcs = {icon["src"] for icon in manifest["icons"]}
        assert "http://testserver/web-app-manifest-192x192.png" in icon_srcs
        assert "http://testserver/web-app-manifest-512x512.png" in icon_srcs
        # SVG icons cause inconsistent PWA icon rendering on iOS; the manifest
        # must be PNG-only.
        assert all(icon["type"] == "image/png" for icon in manifest["icons"])

        file_response = client.get("/robots.txt")
        assert file_response.status_code == 200
        assert file_response.text == "User-agent: *"
        assert file_response.headers["cache-control"] == STATIC_FILE_CACHE_CONTROL

        explicit_index_response = client.get("/index.html")
        assert explicit_index_response.status_code == 200
        assert "index page" in explicit_index_response.text
        assert explicit_index_response.headers["cache-control"] == INDEX_CACHE_CONTROL

        missing_response = client.get("/channel/some-route")
        assert missing_response.status_code == 200
        assert "index page" in missing_response.text
        assert missing_response.headers["cache-control"] == INDEX_CACHE_CONTROL

        missing_api_response = client.get("/api/not-a-real-endpoint")
        assert missing_api_response.status_code == 404
        assert missing_api_response.json() == {
            "detail": (
                "API endpoint not found. If you are seeing this in response to a frontend "
                "request, you may be running a newer frontend with an older backend or vice "
                "versa. A full update is suggested."
            )
        }

        asset_response = client.get("/assets/app.js")
        assert asset_response.status_code == 200
        assert "console.log('ok');" in asset_response.text
        assert asset_response.headers["cache-control"] == ASSET_CACHE_CONTROL


def test_webmanifest_uses_forwarded_origin_headers(tmp_path):
    app = FastAPI()
    dist_dir = tmp_path / "frontend" / "dist"
    dist_dir.mkdir(parents=True)
    (dist_dir / "index.html").write_text("<html><body>index page</body></html>")

    registered = register_frontend_static_routes(app, dist_dir)
    assert registered is True

    with TestClient(app) as client:
        response = client.get(
            "/site.webmanifest",
            headers={
                "x-forwarded-proto": "https",
                "x-forwarded-host": "mesh.example.com:8443",
            },
        )

        assert response.status_code == 200
        data = response.json()
        assert data["start_url"] == "https://mesh.example.com:8443/"
        assert data["scope"] == "https://mesh.example.com:8443/"
        assert data["id"] == "https://mesh.example.com:8443/"


def test_webmanifest_includes_forwarded_prefix(tmp_path):
    app = FastAPI()
    dist_dir = tmp_path / "frontend" / "dist"
    dist_dir.mkdir(parents=True)
    (dist_dir / "index.html").write_text("<html><body>index page</body></html>")

    registered = register_frontend_static_routes(app, dist_dir)
    assert registered is True

    with TestClient(app) as client:
        response = client.get(
            "/site.webmanifest",
            headers={
                "x-forwarded-proto": "https",
                "x-forwarded-host": "homeassistant.local:8123",
                "x-forwarded-prefix": "/api/hassio_ingress/abc123",
            },
        )

        assert response.status_code == 200
        data = response.json()
        expected_base = "https://homeassistant.local:8123/api/hassio_ingress/abc123/"
        assert data["start_url"] == expected_base
        assert data["scope"] == expected_base
        assert data["id"] == expected_base
        icon_srcs = {icon["src"] for icon in data["icons"]}
        assert f"{expected_base}web-app-manifest-192x192.png" in icon_srcs
        assert f"{expected_base}web-app-manifest-512x512.png" in icon_srcs


def test_first_available_prefers_dist_over_prebuilt(tmp_path):
    app = FastAPI()
    frontend_dir = tmp_path / "frontend"
    dist_dir = frontend_dir / "dist"
    prebuilt_dir = frontend_dir / "prebuilt"
    dist_dir.mkdir(parents=True)
    prebuilt_dir.mkdir(parents=True)
    (dist_dir / "index.html").write_text("<html><body>dist</body></html>")
    (prebuilt_dir / "index.html").write_text("<html><body>prebuilt</body></html>")

    selected = register_first_available_frontend_static_routes(app, [dist_dir, prebuilt_dir])

    assert selected == dist_dir.resolve()

    with TestClient(app) as client:
        response = client.get("/")
        assert response.status_code == 200
        assert "dist" in response.text


def test_first_available_uses_prebuilt_when_dist_missing(tmp_path):
    app = FastAPI()
    frontend_dir = tmp_path / "frontend"
    dist_dir = frontend_dir / "dist"
    prebuilt_dir = frontend_dir / "prebuilt"
    prebuilt_dir.mkdir(parents=True)
    (prebuilt_dir / "index.html").write_text("<html><body>prebuilt</body></html>")

    selected = register_first_available_frontend_static_routes(app, [dist_dir, prebuilt_dir])

    assert selected == prebuilt_dir.resolve()

    with TestClient(app) as client:
        response = client.get("/")
        assert response.status_code == 200
        assert "prebuilt" in response.text


BRANDED_INDEX = (
    "<html><head>"
    '<meta name="apple-mobile-web-app-title" content="RTFM-EV" />'
    "<title>RTFM-EV</title>"
    "</head><body>index page</body></html>"
)


def test_brand_name_applies_to_index_and_manifest(tmp_path, monkeypatch):
    async def fake_brand_name() -> str:
        return 'Mesh "HQ" <&>'

    monkeypatch.setattr(frontend_static, "_get_brand_name", fake_brand_name)
    app = FastAPI()
    dist_dir = tmp_path / "frontend" / "dist"
    dist_dir.mkdir(parents=True)
    (dist_dir / "index.html").write_text(BRANDED_INDEX)

    assert register_frontend_static_routes(app, dist_dir) is True

    escaped = "Mesh &quot;HQ&quot; &lt;&amp;&gt;"
    with TestClient(app) as client:
        for path in ("/", "/index.html", "/channel/some-route"):
            response = client.get(path)
            assert response.status_code == 200
            assert response.headers["cache-control"] == INDEX_CACHE_CONTROL
            assert f"<title>{escaped}</title>" in response.text
            assert f'content="{escaped}"' in response.text
            assert "index page" in response.text

        manifest = client.get("/site.webmanifest").json()
        assert manifest["name"] == 'Mesh "HQ" <&>'
        assert manifest["short_name"] == 'Mesh "HQ" <&>'


def test_empty_brand_name_serves_index_unchanged(tmp_path, monkeypatch):
    async def fake_brand_name() -> str:
        return ""

    monkeypatch.setattr(frontend_static, "_get_brand_name", fake_brand_name)
    app = FastAPI()
    dist_dir = tmp_path / "frontend" / "dist"
    dist_dir.mkdir(parents=True)
    (dist_dir / "index.html").write_text(BRANDED_INDEX)

    assert register_frontend_static_routes(app, dist_dir) is True

    with TestClient(app) as client:
        assert client.get("/").text == BRANDED_INDEX
        assert client.get("/site.webmanifest").json()["name"] == DEFAULT_APP_NAME


async def test_get_brand_name_reads_settings(test_db):
    from app.repository.settings import AppSettingsRepository

    assert await frontend_static._get_brand_name() == ""
    await AppSettingsRepository.update(brand_name="  MeshHQ  ")
    assert await frontend_static._get_brand_name() == "MeshHQ"


# Precompressed assets (frontend/src/bundling/precompress.ts writes .br and .gz
# copies at build time). The copies hold marker bytes instead of real
# compressed data, and the bodies are read raw (no client-side decoding), so
# each assertion shows which file on disk was sent.
_ASSET_KINDS = {
    "app.js": "text/javascript",
    "style.css": "text/css",
    "data.json": "application/json",
    "icon.svg": "image/svg+xml",
}


def _precompressed_dist(tmp_path):
    dist_dir = tmp_path / "frontend" / "dist"
    assets_dir = dist_dir / "assets"
    assets_dir.mkdir(parents=True)
    (dist_dir / "index.html").write_text("<html><body>index page</body></html>")
    for name in _ASSET_KINDS:
        (assets_dir / name).write_bytes(b"plain:" + name.encode())
        (assets_dir / f"{name}.br").write_bytes(b"br:" + name.encode())
        (assets_dir / f"{name}.gz").write_bytes(b"gz:" + name.encode())
    # Only a gzip copy, and one file with no copies at all.
    (assets_dir / "gz-only.js").write_bytes(b"plain:gz-only")
    (assets_dir / "gz-only.js.gz").write_bytes(b"gz:gz-only")
    (assets_dir / "small.js").write_bytes(b"plain:small")
    # Files outside /assets (second build, emoji data) go through the catch-all route.
    wardrive_assets = dist_dir / "wardrive" / "assets"
    wardrive_assets.mkdir(parents=True)
    (wardrive_assets / "page.js").write_bytes(b"plain:page")
    (wardrive_assets / "page.js.br").write_bytes(b"br:page")
    (wardrive_assets / "page.js.gz").write_bytes(b"gz:page")
    return dist_dir


def _raw_get(client, url, accept_encoding, **headers):
    with client.stream("GET", url, headers={"Accept-Encoding": accept_encoding, **headers}) as r:
        return r, b"".join(r.iter_raw())


def _media_type(response):
    return response.headers["content-type"].split(";")[0].strip()


@pytest.mark.parametrize("name", sorted(_ASSET_KINDS))
def test_asset_prefers_brotli_copy(tmp_path, name):
    app = FastAPI()
    assert register_frontend_static_routes(app, _precompressed_dist(tmp_path))

    with TestClient(app) as client:
        resp, body = _raw_get(client, f"/assets/{name}", "gzip, deflate, br, zstd")

    assert resp.status_code == 200
    assert body == b"br:" + name.encode()
    assert resp.headers["content-encoding"] == "br"
    assert _media_type(resp) == _ASSET_KINDS[name]
    assert resp.headers["vary"] == "Accept-Encoding"
    assert resp.headers["cache-control"] == ASSET_CACHE_CONTROL
    assert resp.headers["content-length"] == str(len(body))


@pytest.mark.parametrize("name", sorted(_ASSET_KINDS))
def test_asset_serves_gzip_copy_without_brotli(tmp_path, name):
    app = FastAPI()
    assert register_frontend_static_routes(app, _precompressed_dist(tmp_path))

    with TestClient(app) as client:
        resp, body = _raw_get(client, f"/assets/{name}", "gzip, deflate")

    assert resp.status_code == 200
    assert body == b"gz:" + name.encode()
    assert resp.headers["content-encoding"] == "gzip"
    assert _media_type(resp) == _ASSET_KINDS[name]
    assert resp.headers["vary"] == "Accept-Encoding"
    assert resp.headers["cache-control"] == ASSET_CACHE_CONTROL


@pytest.mark.parametrize("accept_encoding", ["identity", "", "br;q=0, gzip;q=0", "deflate"])
def test_asset_identity_when_no_accepted_copy(tmp_path, accept_encoding):
    app = FastAPI()
    assert register_frontend_static_routes(app, _precompressed_dist(tmp_path))

    with TestClient(app) as client:
        resp, body = _raw_get(client, "/assets/app.js", accept_encoding)

    assert resp.status_code == 200
    assert body == b"plain:app.js"
    assert "content-encoding" not in resp.headers
    assert _media_type(resp) == "text/javascript"
    # A cache must still keep the encodings apart.
    assert resp.headers["vary"] == "Accept-Encoding"
    assert resp.headers["cache-control"] == ASSET_CACHE_CONTROL


def test_asset_quality_values_and_wildcard(tmp_path):
    app = FastAPI()
    assert register_frontend_static_routes(app, _precompressed_dist(tmp_path))

    with TestClient(app) as client:
        _, refused_br = _raw_get(client, "/assets/app.js", "br;q=0, gzip;q=0.5")
        _, wildcard = _raw_get(client, "/assets/app.js", "*")
        _, wildcard_without_br = _raw_get(client, "/assets/app.js", "*, br;q=0")
        _, upper_case = _raw_get(client, "/assets/app.js", "GZIP, BR")

    assert refused_br == b"gz:app.js"
    assert wildcard == b"br:app.js"
    assert wildcard_without_br == b"gz:app.js"
    assert upper_case == b"br:app.js"


def test_asset_missing_copy_falls_back(tmp_path):
    app = FastAPI()
    assert register_frontend_static_routes(app, _precompressed_dist(tmp_path))

    with TestClient(app) as client:
        gz_only, gz_only_body = _raw_get(client, "/assets/gz-only.js", "br")
        gz_only_gzip, gz_only_gzip_body = _raw_get(client, "/assets/gz-only.js", "br, gzip")
        small, small_body = _raw_get(client, "/assets/small.js", "br, gzip")

    # br wanted, only a gzip copy: the file itself.
    assert gz_only_body == b"plain:gz-only"
    assert "content-encoding" not in gz_only.headers
    assert gz_only.headers["vary"] == "Accept-Encoding"
    # br or gzip wanted: the gzip copy.
    assert gz_only_gzip_body == b"gz:gz-only"
    assert gz_only_gzip.headers["content-encoding"] == "gzip"
    # No copies at all: the file, as before.
    assert small_body == b"plain:small"
    assert "content-encoding" not in small.headers
    assert "vary" not in small.headers
    assert small.headers["cache-control"] == ASSET_CACHE_CONTROL


def test_asset_copy_answers_conditional_request(tmp_path):
    app = FastAPI()
    assert register_frontend_static_routes(app, _precompressed_dist(tmp_path))

    with TestClient(app) as client:
        first, _ = _raw_get(client, "/assets/app.js", "br")
        plain, _ = _raw_get(client, "/assets/app.js", "identity")
        again, again_body = _raw_get(
            client, "/assets/app.js", "br", **{"If-None-Match": first.headers["etag"]}
        )

    # Each encoding has its own validator.
    assert first.headers["etag"] != plain.headers["etag"]
    assert again.status_code == 304
    assert again_body == b""
    assert again.headers["cache-control"] == ASSET_CACHE_CONTROL
    assert again.headers["vary"] == "Accept-Encoding"


def test_files_outside_assets_use_copies(tmp_path):
    app = FastAPI()
    assert register_frontend_static_routes(app, _precompressed_dist(tmp_path))

    with TestClient(app) as client:
        br, br_body = _raw_get(client, "/wardrive/assets/page.js", "gzip, br")
        gz, gz_body = _raw_get(client, "/wardrive/assets/page.js", "gzip")
        plain, plain_body = _raw_get(client, "/wardrive/assets/page.js", "identity")
        index, index_body = _raw_get(client, "/", "gzip, br")

    assert br_body == b"br:page"
    assert br.headers["content-encoding"] == "br"
    assert _media_type(br) == "text/javascript"
    assert br.headers["cache-control"] == STATIC_FILE_CACHE_CONTROL
    assert br.headers["vary"] == "Accept-Encoding"
    assert gz_body == b"gz:page"
    assert gz.headers["content-encoding"] == "gzip"
    assert plain_body == b"plain:page"
    assert "content-encoding" not in plain.headers
    # index.html has no copies and is served as before.
    assert b"index page" in index_body
    assert "content-encoding" not in index.headers
    assert index.headers["cache-control"] == INDEX_CACHE_CONTROL


def test_gzip_middleware_leaves_copies_alone_and_still_compresses_the_rest(tmp_path):
    """The app runs GZipMiddleware (app/main.py) for API responses; it must not
    compress a precompressed copy again, and still handles files without one."""
    from fastapi.middleware.gzip import GZipMiddleware

    app = FastAPI()
    app.add_middleware(GZipMiddleware, minimum_size=10)

    @app.get("/api/thing")
    async def thing():
        return {"value": "x" * 2000}

    assert register_frontend_static_routes(app, _precompressed_dist(tmp_path))

    with TestClient(app) as client:
        br, br_body = _raw_get(client, "/assets/app.js", "gzip, br")
        gz, gz_body = _raw_get(client, "/assets/app.js", "gzip")
        small = client.get("/assets/small.js", headers={"Accept-Encoding": "gzip"})
        api = client.get("/api/thing", headers={"Accept-Encoding": "gzip"})

    assert br_body == b"br:app.js"
    assert br.headers["content-encoding"] == "br"
    assert gz_body == b"gz:app.js"
    assert gz.headers["content-encoding"] == "gzip"
    # No copy on disk: the middleware gzips it on the fly, as before this change.
    assert small.headers["content-encoding"] == "gzip"
    assert small.content == b"plain:small"
    assert api.headers["content-encoding"] == "gzip"
    assert api.json() == {"value": "x" * 2000}
