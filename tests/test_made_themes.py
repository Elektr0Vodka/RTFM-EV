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
            (b"[" * THEME_BYTES_MAX, "too-deep"),
            (b'{"a":' * 5000 + b"1" + b"}" * 5000, "too-deep"),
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
            await conn.execute("INSERT INTO made_themes VALUES ('a', '{}', 1, 1, 1)")
            await migrate(conn)
            row = await (await conn.execute("SELECT COUNT(*) FROM made_themes")).fetchone()
            assert row[0] == 1

    async def test_adds_the_revision_to_a_table_from_before_it(self):
        async with aiosqlite.connect(":memory:") as conn:
            await conn.execute(
                "CREATE TABLE made_themes (id TEXT PRIMARY KEY, theme TEXT NOT NULL,"
                " created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)"
            )
            await conn.execute("INSERT INTO made_themes VALUES ('a', '{}', 1, 1)")
            await migrate(conn)
            await migrate(conn)
            rows = await (await conn.execute("SELECT id, revision FROM made_themes")).fetchall()
            assert rows == [("a", 1)]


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
        answer = await client.put(f"{URL}/{made['id']}?revision=1", json=renamed)
        assert answer.json()["theme"] == renamed
        assert [t["theme"]["name"] for t in (await client.get(URL)).json()] == ["Two"]
        assert (await client.delete(f"{URL}/{made['id']}")).json() == {"deleted": True}
        assert (await client.get(URL)).json() == []
        assert events == [("made_themes", {})] * 3

    async def test_unknown_ids(self, test_db, client, events):
        assert (await client.put(f"{URL}/nope?revision=1", json=THEME)).status_code == 404
        assert (await client.delete(f"{URL}/nope")).status_code == 404
        assert events == []

    async def test_a_save_over_a_change_it_has_not_seen_is_refused(self, test_db, client, events):
        made = (await client.post(URL, json=THEME)).json()
        url = f"{URL}/{made['id']}"
        mine, yours = {**THEME, "name": "Mine"}, {**THEME, "name": "Yours"}
        first = await client.put(f"{url}?revision={made['revision']}", json=mine)
        events.clear()
        late = await client.put(f"{url}?revision={made['revision']}", json=yours)
        assert (first.json()["revision"], late.status_code) == (made["revision"] + 1, 409)
        assert events == []
        assert (await client.get(URL)).json() == [first.json()]
        # Without saying which one it changes, nothing is saved at all.
        assert (await client.put(url, json=yours)).status_code == 422

    @pytest.mark.parametrize(
        "kind", ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data", None]
    )
    async def test_only_json_is_taken(self, test_db, client, kind):
        """The other kinds need no permission when a page of another site sends them."""
        headers = {"Origin": "https://elsewhere.example"} | ({"Content-Type": kind} if kind else {})
        answer = await client.post(URL, content=json.dumps(THEME).encode(), headers=headers)
        assert answer.status_code == 415
        assert (await client.get(URL)).json() == []
        json_kind = {"Content-Type": "Application/JSON; charset=utf-8"}
        answer = await client.post(URL, content=json.dumps(THEME).encode(), headers=json_kind)
        assert answer.status_code == 200

    async def test_a_bad_file_is_refused_and_not_stored(self, test_db, client):
        bad = {**THEME, "fonts": {"sans": "https://evil.example/f.woff2"}}
        answer = await client.post(URL, json=bad)
        assert answer.status_code == 422
        assert "fonts.sans" in answer.json()["detail"]
        json_kind = {"Content-Type": "application/json"}
        large = await client.post(URL, content=b"x" * (THEME_BYTES_MAX + 1), headers=json_kind)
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
        choice = InterfaceSettings(theme=f"made:{made['id']}")
        await AppSettingsRepository.update(interface_settings=choice)
        bad = json.dumps({**THEME, "shape": {"shadow": "url(x)"}})
        async with test_db.tx() as conn:
            await conn.execute("UPDATE made_themes SET theme = ?", (bad,))
        # It is listed without its content, so that it can be thrown away.
        assert (await client.get(URL)).json() == [{**made, "theme": None}]
        assert "made_theme" not in json.loads(await shared_look.shared_look_json())
        assert (await client.delete(f"{URL}/{made['id']}")).status_code == 200
        assert (await AppSettingsRepository.get()).interface_settings.theme is None

    @pytest.mark.parametrize(
        "damage",
        [
            "theme = CAST(x'7bff' AS TEXT)",
            "theme = x'7bff'",
            "theme = ''",
            "id = CAST(x'ff2f' AS TEXT)",
            "id = x'6162'",
            "id = NULL",
            "id = 'a/b?c'",
            "revision = 'one'",
            "revision = 9223372036854775807",
            "updated_at = CAST(x'ff' AS TEXT)",
        ],
    )
    async def test_a_damaged_row_does_not_hide_the_others_and_can_go(self, test_db, client, damage):
        bad = (await client.post(URL, json=THEME)).json()
        good = (await client.post(URL, json=THEME)).json()
        async with test_db.tx() as conn:
            await conn.execute(f"UPDATE made_themes SET {damage} WHERE id = ?", (bad["id"],))
        first, second = (await client.get(URL)).json()
        assert second == good
        assert first["theme"] is None or damage.startswith("updated_at")
        assert (await client.delete(f"{URL}/{first['id']}")).status_code == 200
        assert (await client.get(URL)).json() == [good]

    @pytest.mark.parametrize(
        "revision", ["0", "-1", "9007199254740992", "9223372036854775808", "x"]
    )
    async def test_a_revision_that_cannot_be(self, test_db, client, revision):
        made = (await client.post(URL, json=THEME)).json()
        answer = await client.put(f"{URL}/{made['id']}?revision={revision}", json=THEME)
        assert answer.status_code == 422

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

    @pytest.mark.parametrize(
        ("light", "dark", "left"),
        [
            ("light", "cyberpunk", "follow-os"),
            ("mceu-light", "mceu-dark", "mceu-follow-os"),
            ("mceu-light", "original", "follow-os"),
            ("ios", "ios", "ios"),
            ("ios", None, "ios"),
        ],
    )
    async def test_deleting_a_shared_theme_with_two_versions_keeps_light_users_light(
        self, test_db, client, light, dark, left
    ):
        bases = {"light": light, "dark": dark}
        variants = {tone: {"base": b, "colors": {}} for tone, b in bases.items() if b}
        made = (await client.post(URL, json={**THEME, "variants": variants})).json()
        choice = InterfaceSettings(theme=f"made:{made['id']}")
        await AppSettingsRepository.update(interface_settings=choice)
        await client.delete(f"{URL}/{made['id']}")
        assert (await AppSettingsRepository.get()).interface_settings.theme == left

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
