"""Look settings shared by all browsers: storage, validation, live event and page."""

import html
import json
import re
from pathlib import Path

import aiosqlite
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import frontend_static, shared_look
from app.database import FRESH_INSTALL_THEME
from app.migrations._202_add_interface_settings import migrate
from app.models import InterfaceSettings
from app.repository import AppSettingsRepository
from app.wardrive.static import register_wardrive_page_routes

PLACEHOLDER = '<meta name="rtfm-shared-settings" content="" />'


async def test_a_new_install_has_only_the_theme_chosen(test_db):
    settings = (await AppSettingsRepository.get()).interface_settings
    assert settings == InterfaceSettings(theme=FRESH_INSTALL_THEME)
    assert settings.winter.winter is None


async def test_patch_changes_only_the_given_fields(test_db, client):
    r = await client.patch(
        "/api/settings",
        json={"interface_settings": {"theme": "light", "crt": {"glow": True}}},
    )
    assert r.status_code == 200
    r = await client.patch(
        "/api/settings",
        json={"interface_settings": {"crt": {"flicker": False}, "winter": {"winter": False}}},
    )
    look = r.json()["interface_settings"]
    assert look["theme"] == "light"
    assert look["crt"] == {"scanlines": None, "glow": True, "curvature": None, "flicker": False}
    assert look["winter"]["winter"] is False

    # Null clears one value, and reading back gives what the answer said.
    r = await client.patch("/api/settings", json={"interface_settings": {"theme": None}})
    assert r.json()["interface_settings"]["theme"] is None
    assert r.json()["interface_settings"]["crt"]["glow"] is True
    r = await client.get("/api/settings")
    assert r.json()["interface_settings"]["crt"]["glow"] is True


async def test_unknown_theme_and_buddy_ids_are_kept(test_db, client):
    body = {"interface_settings": {"theme": "made:7f3a", "buddy": "made:abc_1"}}
    r = await client.patch("/api/settings", json=body)
    assert r.status_code == 200
    look = (await client.get("/api/settings")).json()["interface_settings"]
    assert (look["theme"], look["buddy"]) == ("made:7f3a", "made:abc_1")


@pytest.mark.parametrize(
    "look",
    [
        {"theme": ""},
        {"theme": "a" * 65},
        {"theme": '"><script>'},
        {"theme": "two words"},
        {"buddy": 'x" onload="y'},
        {"theme": 5},
        {"winter": {"frost": "arctic"}},
        {"winter": None},
    ],
)
async def test_bad_values_are_refused(test_db, client, look):
    r = await client.patch("/api/settings", json={"interface_settings": look})
    assert r.status_code == 422


async def test_unreadable_stored_value_counts_as_nothing_chosen(test_db):
    async with test_db.tx() as conn:
        await conn.execute("UPDATE app_settings SET interface_settings = '{oops'")
    from app.repository.settings import invalidate_settings_cache

    invalidate_settings_cache()
    assert (await AppSettingsRepository.get()).interface_settings == InterfaceSettings()


async def test_change_is_sent_to_open_browsers(test_db, client, monkeypatch):
    events: list[tuple[str, dict]] = []
    monkeypatch.setattr(
        "app.websocket.broadcast_event", lambda kind, data: events.append((kind, data))
    )

    await client.patch("/api/settings", json={"interface_settings": {"theme": "ios"}})
    await client.patch("/api/settings", json={"mention_sound_volume": 30})
    await client.patch("/api/settings", json={"brand_name": "Mesh"})

    assert [kind for kind, _ in events] == ["shared_settings", "shared_settings"]
    assert events[0][1]["interface_settings"]["theme"] == "ios"
    assert events[1][1]["mention_sound_volume"] == 30
    assert set(events[1][1]) == {
        "interface_settings",
        "sound_events",
        "mention_sound_volume",
        "mention_sound_custom",
    }


async def test_migration_adds_an_empty_column_and_can_run_twice():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)  # no table yet: nothing to do
        await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
        await conn.execute("INSERT INTO app_settings VALUES (1)")
        await migrate(conn)
        await migrate(conn)
        row = await (await conn.execute("SELECT interface_settings FROM app_settings")).fetchone()
        assert row[0] is None


def _look_in(page: str) -> dict | None:
    match = re.search(r'<meta name="rtfm-shared-settings" content="([^"]*)"', page)
    assert match is not None
    return json.loads(html.unescape(match.group(1))) if match.group(1) else None


async def test_page_value_is_read_from_the_settings(test_db):
    await AppSettingsRepository.update(interface_settings=InterfaceSettings(theme="ios"))
    look = json.loads(await shared_look.shared_look_json())
    assert look["theme"] == "ios"
    only = json.loads(await shared_look.shared_look_json(shared_look.WARDRIVE_FIELDS))
    assert set(only) == {"theme", "crt", "map_tint"}


def test_both_pages_carry_the_shared_look(tmp_path: Path, monkeypatch):
    async def fake(fields=None) -> str:
        return '{"theme":"ios"}' if fields is None else '{"theme":"light"}'

    monkeypatch.setattr(frontend_static, "shared_look_json", fake)
    monkeypatch.setattr("app.wardrive.static.shared_look_json", fake)
    (tmp_path / "wardrive").mkdir()
    page = f"<html><head>{PLACEHOLDER}</head></html>"
    (tmp_path / "index.html").write_text(page)
    (tmp_path / "wardrive" / "wardrive.html").write_text(page)
    app = FastAPI()
    register_wardrive_page_routes(app, [tmp_path])
    frontend_static.register_frontend_static_routes(app, tmp_path)
    with TestClient(app) as client:
        assert _look_in(client.get("/").text) == {"theme": "ios"}
        assert _look_in(client.get("/wardrive/").text) == {"theme": "light"}


def test_page_without_a_readable_database_leaves_the_placeholder_empty(tmp_path: Path):
    (tmp_path / "index.html").write_text(f"<html><head>{PLACEHOLDER}</head></html>")
    app = FastAPI()
    frontend_static.register_frontend_static_routes(app, tmp_path)
    with TestClient(app) as client:
        assert _look_in(client.get("/").text) is None


@pytest.mark.parametrize("name", ["index.html", "wardrive.html"])
def test_source_pages_have_the_placeholder(name: str):
    page = (Path(__file__).parent.parent / "frontend" / name).read_text(encoding="utf-8")
    filled = shared_look.insert_shared_look(page, '{"theme":"ios"}')
    assert _look_in(filled) == {"theme": "ios"}
