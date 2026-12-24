"""Security headers of the web app pages."""

import base64
import hashlib

import httpx
import pytest
from fastapi import FastAPI

from app.frontend_static import register_frontend_static_routes
from app.security_headers import NoSniffMiddleware, inline_script_hashes
from app.wardrive.static import register_wardrive_page_routes

INLINE = "\n  var a = 1;\n"
INDEX = (
    "<!DOCTYPE html><html><head><title>x</title>"
    "<!-- a <script>not one</script> in a comment -->"
    '<script src="./radio-context.js"></script>'
    f"<script>{INLINE}</script>"
    '<script type="module" crossorigin src="./assets/index.js"></script>'
    "</head><body></body></html>"
)


def _hash(body: str) -> str:
    return "'sha256-" + base64.b64encode(hashlib.sha256(body.encode()).digest()).decode() + "'"


def test_only_inline_scripts_are_hashed():
    assert inline_script_hashes(INDEX) == [_hash(INLINE)]


@pytest.mark.parametrize("end", ["</script >", "</SCRIPT>", "</script\n>"])
def test_any_spelling_of_the_end_tag_closes_the_script(end):
    page = f"<script>{INLINE}{end}<p>text</p><script>var b = 2;</script>"

    assert inline_script_hashes(page) == [_hash(INLINE), _hash("var b = 2;")]


def test_a_script_in_a_comment_is_not_hashed():
    assert inline_script_hashes(f"<!--\n<script>no();</script >\n--><SCRIPT>{INLINE}</script>") == [
        _hash(INLINE)
    ]


def test_an_inline_module_is_hashed():
    page = f'<script type="module">{INLINE}</script><script type="module" SRC="a.js"></script>'

    assert inline_script_hashes(page) == [_hash(INLINE)]


def test_markup_characters_in_a_script_are_hashed_unchanged():
    body = "var s = '<div>&amp;</div>'; if (1 < 2) { /* <!-- */ }"

    assert inline_script_hashes(f"<script>{body}</script>") == [_hash(body)]


def test_line_ends_are_hashed_as_the_browser_reads_them():
    assert inline_script_hashes(INDEX.replace("\n", "\r\n")) == [_hash(INLINE)]


@pytest.fixture
def client(tmp_path, monkeypatch):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text(INDEX, encoding="utf-8")
    (dist / "assets" / "index.js").write_text("export {}", encoding="utf-8")
    (dist / "wardrive").mkdir()
    (dist / "wardrive" / "wardrive.html").write_text("<html></html>", encoding="utf-8")

    async def no_brand() -> str:
        return ""

    monkeypatch.setattr("app.frontend_static._get_brand_name", no_brand)
    app = FastAPI()
    app.add_middleware(NoSniffMiddleware)
    register_wardrive_page_routes(app, [dist])
    assert register_frontend_static_routes(app, dist)

    @app.get("/api/thing")
    async def thing():
        return {}

    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/", "/index.html", "/some/spa/route", "/wardrive/"])
async def test_pages_carry_the_policy(client, path):
    response = await client.get(path)

    policy = response.headers["content-security-policy"]
    assert "default-src 'self'" in policy
    assert "frame-ancestors 'self'" in policy
    assert "'unsafe-eval'" not in policy
    assert response.headers["x-frame-options"] == "SAMEORIGIN"
    assert response.headers["x-content-type-options"] == "nosniff"


@pytest.mark.asyncio
async def test_the_page_script_is_allowed_by_its_hash(client):
    policy = (await client.get("/")).headers["content-security-policy"]
    script_src = next(p for p in policy.split("; ") if p.startswith("script-src "))

    assert _hash(INLINE) in script_src
    assert "'unsafe-inline'" not in script_src


@pytest.mark.asyncio
async def test_a_branded_page_carries_the_policy_too(client, monkeypatch):
    async def brand() -> str:
        return "Mine"

    monkeypatch.setattr("app.frontend_static._get_brand_name", brand)
    response = await client.get("/")

    assert "<title>Mine</title>" in response.text
    assert _hash(INLINE) in response.headers["content-security-policy"]


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/assets/index.js", "/api/thing"])
async def test_other_answers_only_say_nosniff(client, path):
    response = await client.get(path)

    assert response.headers["x-content-type-options"] == "nosniff"
    assert "content-security-policy" not in response.headers
