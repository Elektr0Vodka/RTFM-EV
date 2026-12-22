"""The manual_location_first setting: which of a contact's two positions counts."""

import time

import aiosqlite
import pytest

from app.contact_location import effective_latlon, shown_latlon
from app.migrations import run_migrations, set_version
from app.migrations._193_add_manual_location_first import migrate
from app.models import Contact, ContactUpsert
from app.repository import (
    AdvertEventRepository,
    AppSettingsRepository,
    ContactAdvertPathRepository,
    ContactRepository,
)
from app.repository.advert_links import AdvertLinksRepository
from app.repository.link_edges import LinkEdgesRepository
from app.routers.packets import get_historical_stats
from app.routers.settings import AppSettingsUpdate, update_settings
from app.services import link_edges
from app.services.mesh_health import build_mesh_health
from app.tak_stream.events import contact_event
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION

KEY = "ab" * 32
ADVERT = (52.0, 5.0)
MANUAL = (51.5, 4.5)


async def _contact(lat=ADVERT[0], lon=ADVERT[1]) -> None:
    await ContactRepository.upsert(
        ContactUpsert(
            public_key=KEY,
            name="Both",
            type=2,
            lat=lat,
            lon=lon,
            manual_lat=MANUAL[0],
            manual_lon=MANUAL[1],
            last_seen=int(time.time()),
        )
    )


@pytest.mark.parametrize(
    ("advert", "manual", "manual_first", "shown", "effective"),
    [
        (ADVERT, MANUAL, False, ADVERT, ADVERT),
        (ADVERT, MANUAL, True, MANUAL, MANUAL),
        (ADVERT, (None, None), True, ADVERT, ADVERT),
        (ADVERT, (0.0, 0.0), True, ADVERT, ADVERT),
        ((0.0, 0.0), MANUAL, False, (0.0, 0.0), MANUAL),
        ((None, None), MANUAL, False, (None, None), MANUAL),
        ((None, None), (None, None), True, (None, None), None),
    ],
)
def test_which_position_counts(advert, manual, manual_first, shown, effective):
    assert shown_latlon(*advert, *manual, manual_first) == shown
    assert effective_latlon(*advert, *manual, manual_first) == effective


@pytest.mark.asyncio
async def test_off_by_default_and_switches_both_ways(test_db):
    assert (await AppSettingsRepository.get()).manual_location_first is False
    assert (await update_settings(AppSettingsUpdate(manual_location_first=True))).model_dump()[
        "manual_location_first"
    ]
    assert (await AppSettingsRepository.get()).manual_location_first is True
    await update_settings(AppSettingsUpdate(manual_location_first=False))
    assert (await AppSettingsRepository.get()).manual_location_first is False


@pytest.mark.asyncio
async def test_every_server_side_position_follows_the_switch(test_db):
    await _contact()
    now = int(time.time())
    await AdvertEventRepository.record(1, KEY, now, 0, "")
    await ContactAdvertPathRepository.record_observation(KEY, "", now, 0, rssi=-80)

    async def positions() -> dict[str, tuple]:
        [located] = await AdvertLinksRepository.located_nodes()
        [known] = await LinkEdgesRepository.known_nodes()
        _, _, *endpoint = await LinkEdgesRepository.endpoint_info(KEY)
        [health] = (await build_mesh_health(now - 60, now + 60)).contacts
        stats = await get_historical_stats(now - 60, now + 60)
        [by_count], [by_signal] = stats.neighbors_by_count, stats.neighbors_by_signal
        return {
            "located": (located.lat, located.lon),
            "known": (known.lat, known.lon),
            "endpoint": tuple(endpoint),
            "health": (health.lat, health.lon),
            "by_count": (by_count.lat, by_count.lon),
            "by_signal": (by_signal.lat, by_signal.lon),
        }

    assert set((await positions()).values()) == {ADVERT}
    await update_settings(AppSettingsUpdate(manual_location_first=True))
    assert set((await positions()).values()) == {MANUAL}
    # Only what is shown changes: the stored contact and the radio's copy do not.
    contact = await ContactRepository.get_by_key(KEY)
    assert contact is not None
    assert (contact.lat, contact.lon) == ADVERT
    assert contact.to_radio_dict()["adv_lat"] == ADVERT[0]
    await update_settings(AppSettingsUpdate(manual_location_first=False))
    assert set((await positions()).values()) == {ADVERT}


@pytest.mark.asyncio
async def test_switching_drops_the_cached_link_node_positions(test_db):
    await _contact()
    link_edges.reset_context()
    now = time.time()
    assert (await link_edges._get_context(now)).by_pubkey[KEY].lat == ADVERT[0]
    await update_settings(AppSettingsUpdate(manual_location_first=True))
    assert (await link_edges._get_context(now)).by_pubkey[KEY].lat == MANUAL[0]
    link_edges.reset_context()


def test_tak_stream_follows_the_switch():
    now = 1_700_000_000
    contact = Contact(
        public_key=KEY,
        name="Both",
        type=2,
        lat=ADVERT[0],
        lon=ADVERT[1],
        manual_lat=MANUAL[0],
        manual_lon=MANUAL[1],
        last_seen=now,
    )
    assert b'lat="52.0' in (contact_event(contact, now) or b"")
    assert b'lat="51.5' in (contact_event(contact, now, True) or b"")


@pytest.mark.asyncio
async def test_migration_193_adds_the_column_off():
    conn = await aiosqlite.connect(":memory:")
    conn.row_factory = aiosqlite.Row
    try:
        await migrate(conn)  # no table yet
        await set_version(conn, 192)
        await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
        await conn.execute("INSERT INTO app_settings VALUES (1)")
        assert await run_migrations(conn) == LATEST_SCHEMA_VERSION - 192
        await migrate(conn)
        row = await (
            await conn.execute("SELECT manual_location_first FROM app_settings")
        ).fetchone()
        assert row is not None and row[0] == 0
    finally:
        await conn.close()
