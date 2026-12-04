"""Tests for the community channel catalog router (mocked HTTP, no network)."""

import json
from hashlib import sha256
from unittest.mock import patch

import httpx
import pytest

from app.routers import catalog

_RealAsyncClient = httpx.AsyncClient

PUBLIC_B64 = "izOH6cXN6mrJ5e26oRXNcg=="
PUBLIC_HEX = "8B3387E9C5CDEA6AC9E5EDBAA115CD72"

VALID = {
    "generated_at": "2026-11-28T17:14:51Z",
    "license": "CC0-1.0",
    "countries": {
        "ad": [],
        "nl": [
            {"channel": "#amsterdam", "description": "Amsterdam"},
            {"channel": "public", "description": "Public", "key": PUBLIC_B64},
        ],
        "de": [{"channel": "#berlin", "description": "Berlin"}],
    },
}


def _mock_client(handler):
    """Patch the router's httpx.AsyncClient with a real client on a mock transport."""
    calls = {"n": 0}

    def counting(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        return handler(request)

    def factory(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(counting)
        return _RealAsyncClient(*args, **kwargs)

    return patch("app.routers.catalog.httpx.AsyncClient", factory), calls


def _json_handler(payload, status=200):
    body = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
    return lambda request: httpx.Response(status, content=body)


@pytest.fixture(autouse=True)
def _fresh_cache():
    catalog.reset_cache()
    yield
    catalog.reset_cache()


class TestCatalogChannels:
    async def test_valid_country(self, client):
        p, _ = _mock_client(_json_handler(VALID))
        with p:
            resp = await client.get("/api/catalog/channels", params={"country": "nl"})
        assert resp.status_code == 200
        data = resp.json()
        assert data["country"] == "nl"
        assert data["license"] == "CC0-1.0"
        assert data["skipped"] == 0
        by_name = {c["name"]: c for c in data["channels"]}
        assert by_name["#amsterdam"]["hashtag"] is True
        assert by_name["#amsterdam"]["key"] == (sha256(b"#amsterdam").digest()[:16].hex().upper())
        assert by_name["public"]["hashtag"] is False
        assert by_name["public"]["key"] == PUBLIC_HEX

    async def test_countries_with_counts(self, client):
        p, _ = _mock_client(_json_handler(VALID))
        with p:
            resp = await client.get("/api/catalog/channels/countries")
        assert resp.status_code == 200
        counts = {c["code"]: c["count"] for c in resp.json()["countries"]}
        assert counts == {"ad": 0, "de": 1, "nl": 2}

    async def test_cached_for_second_request(self, client):
        p, calls = _mock_client(_json_handler(VALID))
        with p:
            await client.get("/api/catalog/channels/countries")
            await client.get("/api/catalog/channels", params={"country": "de"})
        assert calls["n"] == 1

    async def test_unknown_and_malformed_country(self, client):
        p, _ = _mock_client(_json_handler(VALID))
        with p:
            missing = await client.get("/api/catalog/channels", params={"country": "zz"})
            bad = await client.get("/api/catalog/channels", params={"country": "../x"})
        assert missing.status_code == 404
        assert bad.status_code == 400

    async def test_bad_entries_are_skipped(self, client):
        payload = {
            "countries": {
                "nl": [
                    {"channel": "#ok", "description": "fine"},
                    {"channel": "keyed", "description": "bad base64", "key": "!!!!"},
                    {
                        "channel": "keyed2",
                        "description": "hex instead of base64",
                        "key": "deadbeef" * 4,
                    },
                    {"channel": "nokey", "description": "non-hashtag without key"},
                    {"channel": "#UPPER", "description": "breaks the name pattern"},
                    {"channel": "#ok", "description": "duplicate"},
                    {"channel": "#nodesc"},
                    "not an object",
                ]
            }
        }
        p, _ = _mock_client(_json_handler(payload))
        with p:
            resp = await client.get("/api/catalog/channels", params={"country": "nl"})
        assert resp.status_code == 200
        data = resp.json()
        assert [c["name"] for c in data["channels"]] == ["#ok"]
        assert data["skipped"] == 7

    @pytest.mark.parametrize(
        "payload",
        [
            b"not json",
            json.dumps([1, 2]).encode(),
            json.dumps({"countries": []}).encode(),
            json.dumps({"countries": {"nl": {"channel": "#x"}}}).encode(),
        ],
    )
    async def test_malformed_catalog_is_502(self, client, payload):
        p, _ = _mock_client(_json_handler(payload))
        with p:
            resp = await client.get("/api/catalog/channels/countries")
        assert resp.status_code == 502

    async def test_oversized_body_is_502(self, client):
        big = b"x" * (catalog.MAX_CATALOG_BYTES + 1)
        p, _ = _mock_client(_json_handler(big))
        with p:
            resp = await client.get("/api/catalog/channels/countries")
        assert resp.status_code == 502
        assert "larger" in resp.json()["detail"]

    async def test_too_many_channels_is_502(self, client, monkeypatch):
        monkeypatch.setattr(catalog, "MAX_CHANNELS_PER_COUNTRY", 1)
        p, _ = _mock_client(_json_handler(VALID))
        with p:
            resp = await client.get("/api/catalog/channels", params={"country": "nl"})
        assert resp.status_code == 502

    async def test_upstream_http_error_is_502(self, client):
        p, _ = _mock_client(_json_handler(b"gone", status=404))
        with p:
            resp = await client.get("/api/catalog/channels/countries")
        assert resp.status_code == 502
        assert "HTTP 404" in resp.json()["detail"]

    async def test_upstream_unreachable_is_502_and_not_cached(self, client):
        def boom(request):
            raise httpx.ConnectError("boom", request=request)

        p, _ = _mock_client(boom)
        with p:
            resp = await client.get("/api/catalog/channels/countries")
        assert resp.status_code == 502
        assert "Could not reach catalog" in resp.json()["detail"]

        p, calls = _mock_client(_json_handler(VALID))
        with p:
            resp = await client.get("/api/catalog/channels/countries")
        assert resp.status_code == 200
        assert calls["n"] == 1

    async def test_base_url_override(self, client, monkeypatch):
        monkeypatch.setattr(
            catalog.server_settings, "catalog_channels_base_url", "https://example.test/fork/"
        )
        seen: list[str] = []

        def handler(request):
            seen.append(str(request.url))
            return httpx.Response(200, content=json.dumps(VALID).encode())

        p, _ = _mock_client(handler)
        with p:
            resp = await client.get("/api/catalog/channels/countries")
        assert resp.status_code == 200
        assert seen == ["https://example.test/fork/channels-by-country.json"]
        assert resp.json()["source_url"] == seen[0]


AMS_HEX = sha256(b"#amsterdam").digest()[:16].hex()

MCCL = {
    "#amsterdam": AMS_HEX,
    "public": PUBLIC_HEX.lower(),
    "#testicleEV": "00" * 16,
    "#bad-key": "zz" * 16,
    "#short": "abcd",
    "#" + "x" * 40: sha256(("#" + "x" * 40).encode()).digest()[:16].hex(),
    "#AMSTERDAM": sha256(b"#AMSTERDAM").digest()[:16].hex(),
}


class TestCatalogMccl:
    async def test_valid_entries_and_skips(self, client):
        p, _ = _mock_client(_json_handler(MCCL))
        with p:
            resp = await client.get("/api/catalog/mccl")
        assert resp.status_code == 200
        data = resp.json()
        assert data["source_url"] == catalog.DEFAULT_MCCL_URL
        by_name = {c["name"]: c for c in data["channels"]}
        assert set(by_name) == {"#amsterdam", "public"}
        assert by_name["#amsterdam"] == {
            "name": "#amsterdam",
            "description": "",
            "key": AMS_HEX.upper(),
            "hashtag": True,
        }
        assert by_name["public"]["hashtag"] is False
        assert by_name["public"]["key"] == PUBLIC_HEX
        # key mismatch, bad hex, short key, name over 32 bytes, case duplicate
        assert data["skipped"] == 5

    @pytest.mark.parametrize("payload", [b"not json", json.dumps(["#a"]).encode()])
    async def test_malformed_is_502(self, client, payload):
        p, _ = _mock_client(_json_handler(payload))
        with p:
            resp = await client.get("/api/catalog/mccl")
        assert resp.status_code == 502

    async def test_too_many_is_502(self, client, monkeypatch):
        monkeypatch.setattr(catalog, "MAX_MCCL_CHANNELS", 1)
        p, _ = _mock_client(_json_handler(MCCL))
        with p:
            resp = await client.get("/api/catalog/mccl")
        assert resp.status_code == 502

    async def test_upstream_error_is_502(self, client):
        p, _ = _mock_client(_json_handler(b"gone", status=500))
        with p:
            resp = await client.get("/api/catalog/mccl")
        assert resp.status_code == 502

    async def test_cached_and_separate_from_country_catalog(self, client):
        def handler(request):
            payload = MCCL if "MCCL" in str(request.url) else VALID
            return httpx.Response(200, content=json.dumps(payload).encode())

        p, calls = _mock_client(handler)
        with p:
            assert (await client.get("/api/catalog/mccl")).status_code == 200
            assert (await client.get("/api/catalog/channels/countries")).status_code == 200
            assert (await client.get("/api/catalog/mccl")).status_code == 200
        assert calls["n"] == 2

    async def test_url_override(self, client, monkeypatch):
        monkeypatch.setattr(
            catalog.server_settings, "catalog_mccl_url", "https://example.test/mine.json"
        )
        seen: list[str] = []

        def handler(request):
            seen.append(str(request.url))
            return httpx.Response(200, content=json.dumps(MCCL).encode())

        p, _ = _mock_client(handler)
        with p:
            resp = await client.get("/api/catalog/mccl")
        assert resp.status_code == 200
        assert seen == ["https://example.test/mine.json"]
