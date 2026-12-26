"""A fresh install starts with the MCEU theme; an existing one is left alone."""

import aiosqlite

from app.config import settings
from app.database import FRESH_INSTALL_THEME, Database


async def _shared_theme(db: Database) -> str | None:
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT json_extract(interface_settings, '$.theme') FROM app_settings"
        ) as cursor:
            return (await cursor.fetchone())[0]


async def _start(path: str) -> str | None:
    db = Database(path)
    await db.connect()
    try:
        return await _shared_theme(db)
    finally:
        await db.disconnect()


async def test_new_database_shares_the_mceu_theme(tmp_path):
    assert FRESH_INSTALL_THEME == "mceu-follow-os"
    assert await _start(str(tmp_path / "new.db")) == FRESH_INSTALL_THEME


async def test_an_existing_database_keeps_having_no_theme(tmp_path):
    """One that was there before this rule, and where nobody ever chose."""
    path = str(tmp_path / "old.db")
    await _start(path)
    async with aiosqlite.connect(path) as conn:
        await conn.execute("UPDATE app_settings SET interface_settings = NULL")
        await conn.commit()
    assert await _start(path) is None


async def test_an_old_schema_is_not_taken_for_a_new_install(tmp_path):
    """A database from before app_settings existed has tables, so it is in use."""
    path = str(tmp_path / "legacy.db")
    async with aiosqlite.connect(path) as conn:
        await conn.execute("CREATE TABLE something_older (id INTEGER PRIMARY KEY)")
        await conn.commit()
    assert await _start(path) is None


async def test_a_cleared_theme_is_not_set_again(tmp_path):
    path = str(tmp_path / "cleared.db")
    await _start(path)
    async with aiosqlite.connect(path) as conn:
        await conn.execute("""UPDATE app_settings SET interface_settings = '{"theme":null}'""")
        await conn.commit()
    assert await _start(path) is None


async def test_a_radio_added_to_an_install_keeps_the_old_default(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "added_radio", True)
    assert await _start(str(tmp_path / "second.db")) is None
