"""Tests for made themes: the file check, repository, /api/themes/made and the page value."""

import json
from pathlib import Path

import aiosqlite
import pytest

from app import shared_look
from app.migrations._212_create_made_themes import migrate
from app.models import InterfaceSettings
from app.repository import AppSettingsRepository
from app.repository.made_themes import MadeThemeRepository
from app.routers import made_themes as router
from app.theme_documents import SCHEMA, THEME_BYTES_MAX, ThemeError, check_theme, parse_theme

ROOT = Path(__file__).resolve().parent.parent
EXAMPLES = json.loads(
    (ROOT / "tests/fixtures/theme_documents.json").read_text(encoding="utf-8"),
)
THEME = EXAMPLES["accepted"][0]["theme"]
URL = "/api/themes/made"


def _file(example: dict) -> bytes:
    text = example.get("text")
    return (text if text is not None else json.dumps(example["doc"])).encode()


def _named(examples: list[dict]) -> dict:
    return {"argvalues": examples, "ids": [e["name"] for e in examples]}


class TestThemeFile:
    def test_schema_is_the_frontends(self):
        frontend = ROOT / "frontend/src/lib/themes/themeSchema.json"
        assert json.loads(frontend.read_text(encoding="utf-8")) == SCHEMA

    @pytest.mark.parametrize("example", **_named(EXAMPLES["accepted"]))
    def test_takes(self, example):
        assert parse_theme(_file(example)) == example["theme"]

    @pytest.mark.parametrize("example", **_named(EXAMPLES["refused"]))
    def test_refuses(self, example):
        with pytest.raises(ThemeError) as refused:
            parse_theme(_file(example))
        assert (refused.value.code, refused.value.path) == (example["code"], example["path"])

    @pytest.mark.parametrize(
        ("raw", "code"),
        [
            (b"x" * (THEME_BYTES_MAX + 1), "too-large"),
            (b"[" * THEME_BYTES_MAX, "not-json"),
            (b"\xff\xfe", "not-json"),
        ],
    )
    def test_refuses_what_is_not_a_small_json_file(self, raw, code):
        with pytest.raises(ThemeError) as refused:
            parse_theme(raw)
        assert refused.value.code == code

    @pytest.mark.parametrize("number", ["NaN", "Infinity", "-Infinity", "1e400"])
    def test_refuses_numbers_that_are_none(self, number):
        raw = json.dumps({**THEME, "shape": {"radius": 7}}).replace(": 7", f": {number}")
        with pytest.raises(ThemeError):
            parse_theme(raw.encode())

    def test_writes_the_lowest_version_that_covers_what_is_in_it(self, monkeypatch):
        monkeypatch.setitem(SCHEMA, "version", 3)
        monkeypatch.setitem(SCHEMA, "newIn", {"shape.shadow": 2, "colors.overlay": 3})
        assert check_theme({**THEME, "version": 3})["version"] == 1
        shadow = {**THEME, "version": 3, "shape": {"shadow": "none"}}
        assert check_theme(shadow)["version"] == 2
        dark = {"base": "original", "colors": {"overlay": "#000000"}}
        assert check_theme({**THEME, "variants": {"dark": dark}})["version"] == 3


class TestMigration:
    async def test_can_run_twice_and_keeps_the_rows(self):
        async with aiosqlite.connect(":memory:") as conn:
            await migrate(conn)
            await conn.execute("INSERT INTO made_themes VALUES ('a', '{}', 1, 1)")
            await migrate(conn)
            row = await (await conn.execute("SELECT COUNT(*) FROM made_themes")).fetchone()
            assert row[0] == 1


@pytest.fixture
def events(monkeypatch):
    sent: list[tuple[str, dict]] = []

    def note(kind: str, data: dict) -> None:
        sent.append((kind, data))

    monkeypatch.setattr("app.websocket.broadcast_event", note)
    monkeypatch.setattr(router, "broadcast_event", note)
    return sent


class TestApi:
    async def test_round_trip(self, test_db, client, events):
        made = (await client.post(URL, json=THEME)).json()
        assert made["theme"] == THEME
        renamed = {**THEME, "name": "Two"}
        assert (await client.put(f"{URL}/{made['id']}", json=renamed)).json()["theme"] == renamed
        assert [t["theme"]["name"] for t in (await client.get(URL)).json()] == ["Two"]
        assert (await client.delete(f"{URL}/{made['id']}")).json() == {"deleted": True}
        assert (await client.get(URL)).json() == []
        assert events == [("made_themes", {})] * 3

    async def test_unknown_ids(self, test_db, client, events):
        assert (await client.put(f"{URL}/nope", json=THEME)).status_code == 404
        assert (await client.delete(f"{URL}/nope")).status_code == 404
        assert events == []

    async def test_a_bad_file_is_refused_and_not_stored(self, test_db, client):
        bad = {**THEME, "fonts": {"sans": "https://evil.example/f.woff2"}}
        answer = await client.post(URL, json=bad)
        assert answer.status_code == 422
        assert "fonts.sans" in answer.json()["detail"]
        large = await client.post(URL, content=b"x" * (THEME_BYTES_MAX + 1))
        assert large.status_code == 413
        assert (await client.get(URL)).json() == []

    async def test_only_what_was_checked_is_stored(self, test_db, client):
        made = (await client.post(URL, json={**THEME, "css": "body{display:none}"})).json()
        assert made["theme"] == THEME
        assert "css" not in json.dumps((await client.get(URL)).json())

    async def test_limit(self, test_db, client, monkeypatch):
        monkeypatch.setattr(router, "MADE_THEME_MAX", 1)
        assert (await client.post(URL, json=THEME)).status_code == 200
        assert (await client.post(URL, json=THEME)).status_code == 409

    async def test_a_row_changed_by_hand_is_checked_again(self, test_db, client):
        made = (await client.post(URL, json=THEME)).json()
        bad = json.dumps({**THEME, "shape": {"shadow": "url(x)"}})
        async with test_db.tx() as conn:
            await conn.execute("UPDATE made_themes SET theme = ?", (bad,))
        assert (await client.get(URL)).json() == []
        assert await MadeThemeRepository.get(made["id"]) is None
        # It can still be thrown away.
        assert (await client.delete(f"{URL}/{made['id']}")).status_code == 200

    async def test_a_name_of_a_built_in_theme(self, test_db, client):
        taken = {**THEME, "name": "Original"}
        answer = await client.post(URL, json=taken)
        assert answer.status_code == 422
        assert "reserved-name" in answer.json()["detail"]
        # A stored one stays when a built-in theme gets its name later.
        made = (await client.post(URL, json=THEME)).json()
        async with test_db.tx() as conn:
            await conn.execute("UPDATE made_themes SET theme = ?", (json.dumps(taken),))
        assert [t["id"] for t in (await client.get(URL)).json()] == [made["id"]]

    async def test_deleting_the_shared_theme_leaves_its_base(self, test_db, client, events):
        theme = {**THEME, "variants": {"dark": {"base": "mceu-dark", "colors": {}}}}
        made = (await client.post(URL, json=theme)).json()
        await AppSettingsRepository.update(
            interface_settings=InterfaceSettings(theme=f"made:{made['id']}", buddy="richard")
        )
        await client.delete(f"{URL}/{made['id']}")
        look = (await AppSettingsRepository.get()).interface_settings
        assert (look.theme, look.buddy) == ("mceu-dark", "richard")
        assert [kind for kind, _ in events] == ["made_themes", "shared_settings", "made_themes"]


class TestPageValue:
    async def test_carries_the_shared_made_theme(self, test_db):
        theme = check_theme({**THEME, "author": "Somebody", "description": "Mine"})
        made = await MadeThemeRepository.create(theme, 1)
        assert made is not None
        choice = f"made:{made.id}"
        await AppSettingsRepository.update(interface_settings=InterfaceSettings(theme=choice))

        look = json.loads(await shared_look.shared_look_json())
        assert look["made_theme"] == {"id": choice, "theme": theme}
        # The wardrive page has no login: not who made it, nor its name.
        page = await shared_look.shared_look_json(shared_look.WARDRIVE_FIELDS)
        assert "Somebody" not in page and "Mine" not in page and THEME["name"] not in page
        assert json.loads(page)["made_theme"]["theme"]["variants"] == theme["variants"]

    @pytest.mark.parametrize("choice", ["ios", "made:gone", None])
    async def test_says_nothing_about_other_themes(self, test_db, choice):
        await AppSettingsRepository.update(interface_settings=InterfaceSettings(theme=choice))
        assert "made_theme" not in json.loads(await shared_look.shared_look_json())
