"""Event log: events, categories, their API, and the view choices in the shared settings."""

import asyncio
import csv
import io
import json
import threading
from datetime import datetime
from random import Random
from zoneinfo import ZoneInfo

import pytest

from app import event_transfer
from app.repository.event_marks import (
    EventCategoryRepository,
    time_range_filter,
)

URL = "/api/event-marks"
T0 = 1_760_000_000
HOUR = 3600
NODE = "ab" * 32
OTHER = "cd" * 32
CHANNEL = "AB" * 16


@pytest.fixture
async def ids(test_db) -> dict[str, int]:
    """Category ids by built-in key."""
    return {c.builtin: c.id for c in await EventCategoryRepository.list() if c.builtin}


async def _create(client, ids, **fields) -> dict:
    body = {"category_id": ids["note"], "title": "Event", "starts_at": T0, **fields}
    response = await client.post(URL, json=body)
    assert response.status_code == 200, response.text
    return response.json()


async def _titles(client, **params) -> list[str]:
    response = await client.get(URL, params=params)
    assert response.status_code == 200, response.text
    return [item["title"] for item in response.json()["items"]]


async def _automatic(db, category_id: int, ref: str) -> int:
    """An event as a later source of the app would store it."""
    async with db.tx() as conn:
        async with conn.execute(
            "INSERT INTO event_marks (category_id, title, note, starts_at, ends_at, subject_type, "
            "subject_key, kind, source, source_ref, created_at, updated_at) "
            "VALUES (?, 'Found', 'text', ?, ?, 'contact', ?, 'k', 'auto:test', ?, 1, 1)",
            (category_id, T0, T0 + 60, NODE, ref),
        ) as cursor:
            return cursor.lastrowid


class TestFreshInstall:
    async def test_no_event_and_the_built_in_categories(self, test_db, client):
        assert (await client.get(URL)).json() == {"items": [], "total": 0}
        categories = (await client.get(f"{URL}/categories")).json()
        assert [c["name"] for c in categories] == [
            "Firmware",
            "Radio settings",
            "Hardware",
            "Spam",
            "Outage",
            "App update",
            "Note",
        ]
        assert len({c["shape"] for c in categories}) == 7
        assert all(c["event_count"] == 0 and not c["hidden"] for c in categories)

    async def test_nothing_is_chosen_for_the_graphs(self, test_db, client):
        look = (await client.get("/api/settings")).json()["interface_settings"]
        assert look["event_marks"] == {"enabled": None, "all_graphs": None, "graphs": None}


class TestEvents:
    async def test_create_read_edit_delete(self, client, ids):
        event = await _create(
            client, ids, title="  New\n antenna ", note="  higher  ", ends_at=T0 + HOUR
        )
        assert (event["title"], event["note"]) == ("New antenna", "  higher")
        assert (event["source"], event["edited"], event["hidden"]) == ("manual", False, False)
        assert (await client.get(f"{URL}/{event['id']}")).json() == event

        changed = await client.patch(
            f"{URL}/{event['id']}", json={"title": "Antenna", "ends_at": None, "note": ""}
        )
        assert changed.status_code == 200
        assert changed.json()["title"] == "Antenna"
        assert changed.json()["note"] is None
        assert changed.json()["ends_at"] is None
        assert changed.json()["starts_at"] == T0

        assert (await client.delete(f"{URL}/{event['id']}")).json() == {"deleted": True}
        assert (await client.delete(f"{URL}/{event['id']}")).status_code == 404
        assert (await client.get(f"{URL}/{event['id']}")).status_code == 404
        assert (await client.patch(f"{URL}/{event['id']}", json={})).status_code == 404

    @pytest.mark.parametrize(
        "fields",
        [
            {"title": "   "},
            {"title": "x" * 121},
            {"note": "x" * 10001},
            {"ends_at": T0},
            {"ends_at": T0 - 1},
            {"starts_at": T0 * 1000},
            {"starts_at": 5},
            {"starts_at": None},
            {"subject_type": "contact"},
            {"subject_type": "contact", "subject_key": "ab"},
            {"subject_type": "contact", "subject_key": "zz" * 32},
            {"subject_type": "channel", "subject_key": NODE},
            {"subject_type": "region", "subject_key": "nl"},
            {"subject_type": "group", "subject_key": NODE},
        ],
    )
    async def test_bad_values_are_refused(self, client, ids, fields):
        body = {"category_id": ids["note"], "title": "Event", "starts_at": T0, **fields}
        assert (await client.post(URL, json=body)).status_code == 422
        event = await _create(client, ids)
        response = await client.patch(f"{URL}/{event['id']}", json=fields)
        assert response.status_code == 422
        assert (await client.get(f"{URL}/{event['id']}")).json() == event

    async def test_unknown_category(self, client, ids):
        body = {"category_id": 999, "title": "Event", "starts_at": T0}
        assert (await client.post(URL, json=body)).status_code == 404
        event = await _create(client, ids)
        response = await client.patch(f"{URL}/{event['id']}", json={"category_id": 999})
        assert response.status_code == 404

    @pytest.mark.parametrize("number", [2**63, -(2**63) - 1, 10**20])
    async def test_numbers_the_database_cannot_hold_are_refused(self, client, ids, number):
        for name in ("start_ts", "end_ts", "category_id", "offset"):
            response = await client.get(URL, params={name: number})
            assert response.status_code == 422, name
        for path in (f"{URL}/{number}", f"{URL}/categories/{number}"):
            assert (await client.patch(path, json={"hidden": True})).status_code == 422
            assert (await client.delete(path)).status_code == 422
        assert (await client.get(f"{URL}/{number}")).status_code == 422
        body = {"category_id": number, "title": "Event", "starts_at": T0}
        assert (await client.post(URL, json=body)).status_code == 422
        event = await _create(client, ids)
        response = await client.patch(f"{URL}/{event['id']}", json={"category_id": number})
        assert response.status_code == 422
        # The largest that fits is an answer, not an error.
        assert (await client.get(URL, params={"end_ts": 2**63 - 1})).json()["total"] == 1

    async def test_changes_at_the_same_time_all_stay(self, client, ids):
        event = await _create(client, ids)
        url = f"{URL}/{event['id']}"
        fields = {"title": "New", "note": "why", "hidden": True, "ends_at": T0 + HOUR}
        await asyncio.gather(*(client.patch(url, json={k: v}) for k, v in fields.items()))
        stored = (await client.get(url)).json()
        assert {name: stored[name] for name in fields} == fields

    async def test_a_change_writes_only_what_was_sent(self, test_db, client, ids):
        """A value written in between by something else is not put back."""
        event = await _create(client, ids, note="old")
        written: list[str] = []
        await test_db.conn.set_trace_callback(written.append)
        await client.patch(f"{URL}/{event['id']}", json={"title": "New"})
        await test_db.conn.set_trace_callback(None)
        update = next(sql for sql in written if sql.startswith("UPDATE event_marks"))
        assert "title" in update and "note" not in update and "category_id" not in update

    async def test_texts_come_back_as_they_were_typed(self, client, ids):
        text = '<img src=x onerror="alert(1)">'
        event = await _create(client, ids, title=text, note=text)
        assert (event["title"], event["note"]) == (text, text)

    async def test_subject_names_are_looked_up_when_read(self, test_db, client, ids):
        async with test_db.tx() as conn:
            await conn.execute(
                "INSERT INTO contacts (public_key, name, type) VALUES (?, 'Roof', 2)", (NODE,)
            )
            await conn.execute("INSERT INTO channels (key, name) VALUES (?, '#test')", (CHANNEL,))
        node = await _create(client, ids, subject_type="contact", subject_key=NODE.upper())
        assert (node["subject_key"], node["subject_name"]) == (NODE, "Roof")
        channel = await _create(client, ids, subject_type="channel", subject_key=CHANNEL.lower())
        assert (channel["subject_key"], channel["subject_name"]) == (CHANNEL, "#test")
        radio = await _create(client, ids, subject_type="radio", subject_key=OTHER)
        assert radio["subject_name"] is None

        async with test_db.tx() as conn:
            await conn.execute("UPDATE contacts SET nickname = 'My roof'")
        stored = (await client.get(f"{URL}/{node['id']}")).json()
        assert stored["subject_name"] == "My roof"

        # The event outlives the contact.
        async with test_db.tx() as conn:
            await conn.execute("DELETE FROM contacts")
        stored = (await client.get(f"{URL}/{node['id']}")).json()
        assert (stored["subject_key"], stored["subject_name"]) == (NODE, None)

        # A key left behind by another subject is dropped.
        response = await client.patch(f"{URL}/{node['id']}", json={"subject_type": "install"})
        assert response.json()["subject_key"] is None

    async def test_open_browsers_are_told(self, client, ids, monkeypatch):
        events: list[str] = []
        monkeypatch.setattr(
            "app.routers.event_marks.broadcast_event", lambda kind, data: events.append(kind)
        )
        event = await _create(client, ids)
        await client.patch(f"{URL}/{event['id']}", json={"hidden": True})
        await client.delete(f"{URL}/{event['id']}")
        await client.get(URL)
        assert events == ["event_marks"] * 3


class TestList:
    async def test_range_takes_every_event_that_touches_it(self, client, ids):
        await _create(client, ids, title="before", starts_at=T0 - 10)
        await _create(client, ids, title="over", starts_at=T0 - 10, ends_at=T0 + 5000)
        await _create(client, ids, title="into", starts_at=T0 - 9, ends_at=T0)
        await _create(client, ids, title="ended", starts_at=T0 - 8, ends_at=T0 - 1)
        await _create(client, ids, title="first", starts_at=T0)
        await _create(client, ids, title="last", starts_at=T0 + 100, ends_at=T0 + 900)
        await _create(client, ids, title="after", starts_at=T0 + 101)
        assert await _titles(client, start_ts=T0, end_ts=T0 + 100) == [
            "last",
            "first",
            "into",
            "over",
        ]
        assert await _titles(client, start_ts=T0 + 100) == ["after", "last", "over"]
        assert await _titles(client, end_ts=T0 - 9) == ["into", "over", "before"]
        assert len(await _titles(client)) == 7

    async def test_oldest_first_across_categories_and_pages(self, client, ids):
        for i, category in enumerate(["note", "firmware", "note", "firmware"]):
            await _create(client, ids, title=f"e{i}", category_id=ids[category], starts_at=T0 + i)
        assert await _titles(client) == ["e3", "e2", "e1", "e0"]
        assert await _titles(client, order="asc") == ["e0", "e1", "e2", "e3"]
        assert await _titles(client, order="asc", limit=2, offset=2) == ["e2", "e3"]

    async def test_a_long_note_keeps_its_layout(self, client, ids):
        table = "  SG1 - Channel messages               : 1448\n\nSG2 - DMs       :   12"
        event = await _create(client, ids, note=f"\n{table}  \n\n")
        assert event["note"] == table
        assert len((await _create(client, ids, note="x" * 10000))["note"]) == 10000

    async def test_filters_and_pages(self, client, ids):
        for i in range(5):
            await _create(
                client, ids, title=f"fw{i}", category_id=ids["firmware"], starts_at=T0 + i
            )
        await _create(client, ids, title="node", subject_type="contact", subject_key=NODE)
        await _create(client, ids, title="other", subject_type="contact", subject_key=OTHER)
        await _create(client, ids, title="hidden", hidden=True, starts_at=T0 + 50)

        assert await _titles(client, subject_type="contact") == ["other", "node"]
        assert await _titles(client, subject_type="contact", subject_key=NODE.upper()) == ["node"]
        assert len(await _titles(client, category_id=[ids["firmware"], ids["spam"]])) == 5
        assert "hidden" in await _titles(client)
        assert "hidden" not in await _titles(client, include_hidden=False)

        page = (await client.get(URL, params={"limit": 2, "category_id": ids["firmware"]})).json()
        assert ([e["title"] for e in page["items"]], page["total"]) == (["fw4", "fw3"], 5)
        page = (
            await client.get(URL, params={"limit": 2, "offset": 4, "category_id": ids["firmware"]})
        ).json()
        assert ([e["title"] for e in page["items"]], page["total"]) == (["fw0"], 5)
        page = (await client.get(URL, params={"limit": 2, "offset": 40})).json()
        assert (page["items"], page["total"]) == ([], 8)
        assert (await client.get(URL, params={"limit": 1001})).status_code == 422

    async def test_the_range_query_uses_the_indexes(self, test_db):
        condition, values = time_range_filter(T0, T0 + HOUR)
        async with test_db.readonly() as conn:
            async with conn.execute(
                f"EXPLAIN QUERY PLAN SELECT * FROM event_marks e WHERE {condition}", values
            ) as cursor:
                plan = [row["detail"] for row in await cursor.fetchall()]
        assert not any(step.startswith("SCAN") for step in plan), plan
        assert any("idx_event_marks_starts_at" in step for step in plan), plan
        assert any("idx_event_marks_ends_at" in step for step in plan), plan
        assert any("idx_event_marks_ongoing" in step for step in plan), plan


class TestAutomaticEvents:
    """No source exists yet; the rows are what a later one would store."""

    async def test_a_deleted_one_cannot_come_back(self, test_db, client, ids):
        event_id = await _automatic(test_db, ids["spam"], "wave-1")
        assert await _titles(client) == ["Found"]
        assert (await client.delete(f"{URL}/{event_id}")).status_code == 200
        assert (await client.get(URL)).json() == {"items": [], "total": 0}
        assert (await client.delete(f"{URL}/{event_id}")).status_code == 404
        assert (await client.patch(f"{URL}/{event_id}", json={"title": "x"})).status_code == 404
        counts = {c.id: c.event_count for c in await EventCategoryRepository.list()}
        assert counts[ids["spam"]] == 0

        async with test_db.readonly() as conn:
            async with conn.execute("SELECT * FROM event_marks") as cursor:
                row = dict(await cursor.fetchone())
        assert (row["source"], row["source_ref"], row["deleted"]) == ("auto:test", "wave-1", 1)
        assert (row["title"], row["note"], row["subject_key"], row["kind"]) == (
            "",
            None,
            None,
            None,
        )
        async with test_db.tx() as conn:
            async with conn.execute(
                "INSERT OR IGNORE INTO event_marks (category_id, title, starts_at, source, "
                "source_ref, created_at, updated_at) VALUES (?, 'x', 1, 'auto:test', 'wave-1', 1, 1)",
                (ids["spam"],),
            ) as cursor:
                assert cursor.rowcount == 0

    async def test_only_a_real_change_marks_it_as_edited(self, test_db, client, ids):
        event_id = await _automatic(test_db, ids["spam"], "wave-1")
        hidden = (await client.patch(f"{URL}/{event_id}", json={"hidden": True})).json()
        assert (hidden["hidden"], hidden["edited"]) == (True, False)
        renamed = (await client.patch(f"{URL}/{event_id}", json={"note": "mine"})).json()
        assert (renamed["edited"], renamed["source"], renamed["kind"]) == (True, "auto:test", "k")
        shown = (await client.patch(f"{URL}/{event_id}", json={"hidden": False})).json()
        assert (shown["hidden"], shown["edited"]) == (False, True)

    async def test_an_event_of_a_region_can_be_hidden(self, test_db, client, ids):
        event_id = await _automatic(test_db, ids["spam"], "r")
        async with test_db.tx() as conn:
            await conn.execute("UPDATE event_marks SET subject_type = 'region', subject_key = 'nl'")
        hidden = await client.patch(f"{URL}/{event_id}", json={"hidden": True})
        assert hidden.status_code == 200
        assert (hidden.json()["subject_type"], hidden.json()["edited"]) == ("region", False)


class TestCategories:
    async def test_own_category(self, client, ids):
        body = {"name": " Weather ", "colour": "#A1B2C3", "shape": "circle"}
        created = await client.post(f"{URL}/categories", json=body)
        assert created.status_code == 200
        category = created.json()
        assert (category["name"], category["colour"]) == ("Weather", "#a1b2c3")
        assert (category["builtin"], category["shown_by_default"]) == (None, True)
        assert (await client.get(f"{URL}/categories")).json()[-1] == category

        url = f"{URL}/categories/{category['id']}"
        patched = await client.patch(url, json={"name": "Storm", "colour": "sky"})
        assert (patched.json()["name"], patched.json()["shape"]) == ("Storm", "circle")

        event = await _create(client, ids, category_id=category["id"])
        assert (await client.delete(url)).json() == {"deleted": True}
        moved = (await client.get(f"{URL}/{event['id']}")).json()
        assert moved["category_id"] == ids["note"]
        assert (await client.delete(url)).status_code == 404

    async def test_built_in_can_be_recoloured_and_hidden_only(self, client, ids):
        url = f"{URL}/categories/{ids['spam']}"
        changed = await client.patch(
            url, json={"colour": "pink", "shape": "hexagon", "hidden": True}
        )
        assert changed.status_code == 200
        assert (changed.json()["colour"], changed.json()["hidden"]) == ("pink", True)
        assert (await client.patch(url, json={"name": "Other"})).status_code == 409
        assert (await client.delete(url)).status_code == 409
        event = await _create(client, ids, category_id=ids["spam"])
        await client.delete(url)
        assert (await client.get(f"{URL}/{event['id']}")).json()["category_id"] == ids["spam"]

    @pytest.mark.parametrize(
        "fields",
        [
            {"name": " "},
            {"name": "x" * 41},
            {"colour": "red;background:url(x)"},
            {"colour": "#12345"},
            {"colour": "mauve"},
            {"shape": "skull"},
            {"shape": None},
        ],
    )
    async def test_bad_values_are_refused(self, client, ids, fields):
        good = {"name": "Weather", "colour": "sky", "shape": "circle"}
        assert (await client.post(f"{URL}/categories", json=good | fields)).status_code == 422
        category = (await client.post(f"{URL}/categories", json=good)).json()
        response = await client.patch(f"{URL}/categories/{category['id']}", json=fields)
        assert response.status_code == 422

    async def test_limit(self, client, ids, monkeypatch):
        monkeypatch.setattr("app.routers.event_marks.EVENT_CATEGORY_MAX", 8)
        body = {"name": "Weather", "colour": "sky", "shape": "circle"}
        assert (await client.post(f"{URL}/categories", json=body)).status_code == 200
        assert (await client.post(f"{URL}/categories", json=body)).status_code == 409


class TestViewChoices:
    async def test_stored_with_the_shared_settings(self, test_db, client):
        async def patch(marks):
            response = await client.patch(
                "/api/settings", json={"interface_settings": {"event_marks": marks}}
            )
            assert response.status_code == 200, response.text
            return response.json()["interface_settings"]["event_marks"]

        await patch({"graphs": {"node-rssi": {"on": True}}})
        marks = await patch({"all_graphs": True})
        assert marks["graphs"] == {"node-rssi": {"on": True, "show": None, "hide": None}}
        marks = await patch({"graphs": {"node-rssi": {"on": False, "show": [1], "hide": [2]}}})
        assert marks["graphs"]["node-rssi"] == {"on": False, "show": [1], "hide": [2]}
        assert marks["all_graphs"] is True
        assert (await patch({"enabled": False}))["graphs"] is not None

    @pytest.mark.parametrize(
        "graphs",
        [
            {"Node RSSI": {"on": True}},
            {"a" * 41: {"on": True}},
            {"x": {"on": "maybe"}},
            {"x": {"show": list(range(51))}},
            {"x": {"hide": list(range(51))}},
            {f"g{i}": {"on": True} for i in range(101)},
        ],
    )
    async def test_bad_values_are_refused(self, test_db, client, graphs):
        body = {"interface_settings": {"event_marks": {"graphs": graphs}}}
        assert (await client.patch("/api/settings", json=body)).status_code == 422


async def _import(client, content, format="json") -> dict:
    response = await client.post(f"{URL}/import", json={"format": format, "content": content})
    assert response.status_code == 200, response.text
    return response.json()


class TestExportImport:
    async def _wipe(self, client):
        for item in (await client.get(URL, params={"limit": 1000})).json()["items"]:
            await client.delete(f"{URL}/{item['id']}")
        for category in (await client.get(f"{URL}/categories")).json():
            if category["builtin"] is None:
                await client.delete(f"{URL}/categories/{category['id']}")

    async def _seed(self, client, ids):
        storm = (
            await client.post(
                f"{URL}/categories",
                json={"name": "Storm", "colour": "#112233", "shape": "star"},
            )
        ).json()
        await _create(client, ids, title="Antenna", note="10 m, higher", ends_at=T0 + HOUR)
        await _create(
            client,
            ids,
            category_id=storm["id"],
            title='=HYPERLINK("x")',
            starts_at=T0 + 2 * HOUR,
            subject_type="contact",
            subject_key=NODE,
            hidden=True,
        )

    async def test_json_round_trip_restores_events_and_categories(self, client, ids):
        await self._seed(client, ids)
        response = await client.get(f"{URL}/export", params={"format": "json"})
        assert response.status_code == 200
        assert "attachment" in response.headers["content-disposition"]
        content = response.text
        await self._wipe(client)

        result = await _import(client, content)

        assert result == {
            "added": 2,
            "skipped": 0,
            "categories_added": 1,
            "errors": [],
            "moved_to_note": 0,
            "moved_categories": [],
            "errors_total": 0,
            "zone_unused": 0,
        }
        items = (await client.get(URL)).json()["items"]
        storm, antenna = items
        assert storm["title"] == '=HYPERLINK("x")'
        assert (storm["subject_type"], storm["subject_key"], storm["hidden"]) == (
            "contact",
            NODE,
            True,
        )
        assert (antenna["note"], antenna["ends_at"]) == ("10 m, higher", T0 + HOUR)
        assert antenna["category_id"] == ids["note"]
        categories = (await client.get(f"{URL}/categories")).json()
        new = next(c for c in categories if c["id"] == storm["category_id"])
        assert (new["name"], new["colour"], new["shape"]) == ("Storm", "#112233", "star")

    async def test_csv_round_trip_defuses_formulas(self, client, ids):
        await self._seed(client, ids)
        response = await client.get(f"{URL}/export", params={"format": "csv"})
        content = response.text
        assert content.splitlines()[0] == (
            '\ufeff"category","title","starts_at","ends_at","time_zone","about","note",'
            '"shown_on_graphs","subject_type","subject_key","ongoing","locations"'
        )
        assert "'=HYPERLINK" in content
        assert "2025-10-09T08:53:20+00:00" in content
        await self._wipe(client)

        result = await _import(client, content, "csv")

        assert (result["added"], result["errors"]) == (2, [])
        assert await _titles(client) == ['=HYPERLINK("x")', "Antenna"]
        items = (await client.get(URL)).json()["items"]
        assert [i["hidden"] for i in items] == [True, False]

    async def test_csv_gives_local_times_about_and_keeps_lines(self, client, ids):
        note = "a, b\n  c   d"
        await _create(client, ids, title="Antenna", note=note, ends_at=T0 + HOUR)
        response = await client.get(
            f"{URL}/export", params={"format": "csv", "tz": "Europe/Amsterdam"}
        )
        (row,) = csv.DictReader(io.StringIO(response.text.removeprefix("\ufeff")))
        assert (row["starts_at"], row["ends_at"], row["time_zone"]) == (
            "2025-10-09T10:53:20+02:00",
            "2025-10-09T11:53:20+02:00",
            "Europe/Amsterdam",
        )
        assert (row["about"], row["note"], row["shown_on_graphs"]) == ("Whole install", note, "yes")

    async def test_export_takes_the_filter_and_order_of_the_list(self, client, ids):
        for i, category in enumerate(["note", "firmware", "note"]):
            await _create(client, ids, title=f"e{i}", category_id=ids[category], starts_at=T0 + i)

        async def titles(**params):
            response = await client.get(f"{URL}/export", params=params)
            return [e["title"] for e in response.json()["events"]]

        assert await titles() == ["e0", "e1", "e2"]
        assert await titles(category_id=ids["note"], order="desc") == ["e2", "e0"]
        assert await titles(start_ts=T0 + 1, end_ts=T0 + 1) == ["e1"]

    async def test_markdown_shows_the_text_as_written(self, client, ids):
        await _create(client, ids, title="<b>x</b> *y*", note="```\n  SG1   : 1")
        response = await client.get(f"{URL}/export", params={"format": "md"})
        assert response.headers["content-type"].startswith("text/markdown")
        assert response.headers["content-disposition"].endswith('rtfm-ev-events.md"')
        assert "## \\<b\\>x\\</b\\> \\*y\\*" in response.text
        assert "About: Whole install" in response.text
        # The fence is longer than any run of backticks in the note.
        assert "````\n```\n  SG1   : 1\n````" in response.text

    async def test_importing_again_adds_nothing(self, client, ids):
        await self._seed(client, ids)
        content = (await client.get(f"{URL}/export", params={"format": "json"})).text
        result = await _import(client, content)
        assert result == {
            "added": 0,
            "skipped": 2,
            "categories_added": 0,
            "errors": [],
            "moved_to_note": 0,
            "moved_categories": [],
            "errors_total": 0,
            "zone_unused": 0,
        }

    async def test_semicolon_csv_with_bom_and_a_bad_row(self, client, ids):
        content = (
            "\ufeffcategory;title;starts_at\n"
            "Outage;Power cut;2026-01-02T10:00:00+01:00\n"
            "Outage;;2026-01-02T10:00:00Z\n"
            "Outage;Bad time;yesterday\n"
        )
        result = await _import(client, content, "csv")
        assert result["added"] == 1
        assert result["errors"] == [
            "row 2: title: title must not be empty",
            "row 3: not a time: yesterday",
        ]
        event = (await client.get(URL)).json()["items"][0]
        assert (event["category_id"], event["starts_at"]) == (ids["outage"], 1767344400)

    @pytest.mark.parametrize(
        ("format", "content"),
        [
            ("json", "not json"),
            ("json", '{"format": "something-else", "version": 1, "events": []}'),
            ("json", '{"format": "rtfm-ev-events", "version": 2, "events": []}'),
            ("json", "[" * 100000),
            ("csv", "a,b\n1,2\n"),
        ],
    )
    async def test_a_file_that_is_not_ours_is_refused(self, test_db, client, format, content):
        response = await client.post(f"{URL}/import", json={"format": format, "content": content})
        assert response.status_code == 422, response.text

    async def test_too_many_events_is_refused(self, test_db, client):
        rows = "category,title,starts_at\n" + "Note,x,1760000000\n" * (
            event_transfer.MAX_EVENTS + 1
        )
        response = await client.post(f"{URL}/import", json={"format": "csv", "content": rows})
        assert response.status_code == 422


class TestExportImportReview:
    """What a review of the export and import found."""

    async def _wipe(self, client):
        for item in (await client.get(URL, params={"limit": 1000})).json()["items"]:
            await client.delete(f"{URL}/{item['id']}")

    @pytest.mark.parametrize("sep", ["comma", "semicolon"])
    async def test_no_formula_cell_whichever_separator_a_sheet_splits_on(self, client, ids, sep):
        title = 'x;=HYPERLINK("a");y,+1'
        note = "first\n=1+1;rest\n- item, -5;\t@x"
        await _create(client, ids, title=title, note=note)
        text = (await client.get(f"{URL}/export", params={"format": "csv", "sep": sep})).text
        mark = ";" if sep == "semicolon" else ","
        assert text.removeprefix("\ufeff").startswith(f'"category"{mark}"title"{mark}')
        for split_on in ",;":
            for row in csv.reader(io.StringIO(text.removeprefix("\ufeff")), delimiter=split_on):
                for cell in row:
                    assert not cell.startswith(("=", "+", "-", "@", "\t")), (split_on, cell)
        # And it comes back as typed.
        await self._wipe(client)
        assert (await _import(client, text, "csv"))["added"] == 1
        (item,) = (await client.get(URL)).json()["items"]
        assert (item["title"], item["note"]) == (title, note)

    async def test_a_text_that_looks_guarded_comes_back_as_typed(self, client, ids):
        await _create(client, ids, title="'=already", note="'-dash\n''+two")
        text = (await client.get(f"{URL}/export", params={"format": "csv"})).text
        assert (await _import(client, text, "csv"))["added"] == 0

    async def test_the_same_title_and_time_with_another_note_is_another_event(self, client, ids):
        await _create(client, ids, title="Antenna", note="one")
        await _create(client, ids, title="Antenna", note="two")
        text = (await client.get(f"{URL}/export")).text
        await self._wipe(client)
        assert (await _import(client, text))["added"] == 2
        assert (await _import(client, text))["added"] == 0

    async def test_says_what_was_moved_to_note_and_how_many_rows_failed(self, client, ids):
        rows = ["category,title,starts_at", f"{'L' * 41},Long name,{T0}"]
        rows += [f"Note,,{T0}"] * 25
        result = await _import(client, "\n".join(rows), "csv")
        assert result["added"] == 1
        assert (result["moved_to_note"], result["moved_categories"]) == (1, ["L" * 41])
        assert (result["errors_total"], len(result["errors"])) == (25, 20)

    async def test_a_lone_surrogate_in_the_file_does_not_break_the_answer(self, client, ids):
        content = (
            '{"format": "rtfm-ev-events", "version": 1, "events": ['
            f'{{"category": "Note", "title": "ok", "starts_at": {T0}}},'
            '{"category": "\\ud800", "title": "bad", "starts_at": "\\ud800"},'
            f'{{"category": "Note", "title": "t\\udfff", "starts_at": {T0}}}]}}'
        )
        result = await _import(client, content)
        assert result["added"] == 2
        assert result["errors_total"] == 1

    async def test_a_log_of_full_notes_imports_again(self, client, ids):
        events = [
            {"category": "Note", "title": f"e{i}", "starts_at": T0 + i, "note": "n" * 10_000}
            for i in range(1700)
        ]
        content = json.dumps({"format": "rtfm-ev-events", "version": 1, "events": events})
        assert len(content) > 16_000_000
        assert (await _import(client, content))["added"] == 1700

    async def test_a_file_too_large_is_refused_without_sending_it_back(self, client, monkeypatch):
        monkeypatch.setattr(event_transfer, "MAX_CHARS", 1000)
        response = await client.post(
            f"{URL}/import", json={"format": "json", "content": "x" * 1001}
        )
        assert response.status_code == 422
        assert "too large" in response.json()["detail"]
        assert len(response.content) < 300

    async def test_a_graph_asks_for_short_notes(self, client, ids):
        await _create(client, ids, title="long", note="n" * 500)
        await _create(client, ids, title="short", note="tiny")
        items = (await client.get(URL, params={"note_max": 100, "order": "asc"})).json()["items"]
        by_title = {e["title"]: e for e in items}
        assert by_title["long"]["note"] == "n" * 100 + "\u2026"
        assert by_title["long"]["note_truncated"] is True
        assert by_title["short"]["note"] == "tiny"
        assert by_title["short"]["note_truncated"] is False


class TestExportImportFollowUps:
    @pytest.mark.parametrize(("sep", "other"), [("comma", ";"), ("semicolon", ",")])
    async def test_no_formula_behind_a_quote_on_the_other_separator(self, client, ids, sep, other):
        title = f'x{other}"=1+1{other}y'
        note = 'first\n"=2+2\n\t"@x'
        await _create(client, ids, title=title, note=note)
        text = (await client.get(f"{URL}/export", params={"format": "csv", "sep": sep})).text
        for row in csv.reader(io.StringIO(text.removeprefix("\ufeff")), delimiter=other):
            for cell in row:
                assert not cell.startswith(("=", "+", "-", "@", "\t")), cell
        await TestExportImportReview()._wipe(client)
        assert (await _import(client, text, "csv"))["added"] == 1
        (item,) = (await client.get(URL)).json()["items"]
        assert (item["title"], item["note"]) == (title, note)

    def test_the_guard_is_undone_exactly(self):
        random = Random(1)
        for _ in range(20_000):
            text = "".join(random.choices(";,\t\n\"'=+-@a", k=random.randint(0, 9)))
            assert event_transfer._UNGUARD.sub(r"\1", event_transfer._guard(text)) == text, text

    @pytest.mark.parametrize(
        "body",
        [
            {"content": "SECRET" * 100},
            {"format": "xml", "content": "SECRET" * 100},
            {"format": "csv", "content": ["SECRET"] * 100},
            "SECRET" * 100,
        ],
    )
    async def test_a_refused_import_request_does_not_send_the_file_back(self, client, ids, body):
        response = await client.post(f"{URL}/import", json=body)
        assert response.status_code == 422
        assert "SECRET" not in response.text
        assert response.json()["detail"][0]["msg"]

    async def test_a_file_at_the_size_limit_is_read(self, client, ids):
        head = '{"format": "rtfm-ev-events", "version": 1, "events": [], "padding": "'
        content = head + "x" * (event_transfer.MAX_CHARS - len(head) - 2) + '"}'
        assert len(content) == event_transfer.MAX_CHARS
        assert (await _import(client, content))["added"] == 0

    @pytest.mark.parametrize("format", ["json", "csv", "md"])
    async def test_an_export_is_written_off_the_event_loop(self, client, ids, monkeypatch, format):
        name = {"json": "export_json", "csv": "export_csv", "md": "export_markdown"}[format]
        real = getattr(event_transfer, name)
        threads = []

        def spy(*args):
            threads.append(threading.current_thread())
            return real(*args)

        monkeypatch.setattr(event_transfer, name, spy)
        response = await client.get(f"{URL}/export", params={"format": format})
        assert response.status_code == 200
        assert threads[0] is not threading.current_thread()


class TestImportZone:
    """Times without an offset are in the zone the user says."""

    async def _starts(self, client, tz, *times, format="csv") -> list[int]:
        if format == "csv":
            content = "category,title,starts_at\n" + "".join(
                f"Note,{n},{when}\n" for n, when in enumerate(times)
            )
        else:
            rows = [
                {"category": "Note", "title": str(n), "starts_at": when}
                for n, when in enumerate(times)
            ]
            content = json.dumps({"format": "rtfm-ev-events", "version": 1, "events": rows})
        body = {"format": format, "content": content} | ({"tz": tz} if tz else {})
        response = await client.post(f"{URL}/import", json=body)
        assert response.status_code == 200, response.text
        assert response.json()["added"] == len(times), response.text
        items = (await client.get(URL)).json()["items"]
        return [e["starts_at"] for e in sorted(items, key=lambda e: int(e["title"]))]

    @pytest.mark.parametrize("format", ["csv", "json"])
    @pytest.mark.parametrize(
        ("tz", "winter", "summer"),
        [
            (None, 0, 0),
            ("UTC", 0, 0),
            ("Europe/Amsterdam", 1, 2),
            ("+02:00", 2, 2),
            ("-09:30", -9.5, -9.5),
            ("+14:00", 14, 14),
        ],
    )
    async def test_the_zone_of_times_without_an_offset(
        self, client, ids, format, tz, winter, summer
    ):
        # 2026-01-02 10:00 and 2026-07-02 10:00 UTC.
        starts = await self._starts(
            client, tz, "2026-01-02T10:00:00", "2026-07-02 10:00", format=format
        )
        assert starts == [1767348000 - winter * HOUR, 1782986400 - summer * HOUR]

    async def test_a_time_that_says_its_zone_keeps_it(self, client, ids):
        starts = await self._starts(
            client, "-05:00", "2026-01-02T10:00:00Z", "2026-01-02T10:00:00+01:00", "1767348000"
        )
        assert starts == [1767348000, 1767348000 - HOUR, 1767348000]

    async def test_the_end_is_read_in_the_same_zone(self, client, ids):
        content = "category,title,starts_at,ends_at\nNote,x,2026-01-02 10:00,2026-01-02 12:00\n"
        response = await client.post(
            f"{URL}/import", json={"format": "csv", "content": content, "tz": "+01:00"}
        )
        assert response.json()["added"] == 1
        event = (await client.get(URL)).json()["items"][0]
        assert (event["starts_at"], event["ends_at"]) == (1767344400, 1767351600)

    @pytest.mark.parametrize(
        "tz", ["Mars/Base", "", "+2", "+25:00", "+02:75", "+14:30", "../UTC", "Europe", "x" * 5000]
    )
    async def test_an_unknown_zone_is_refused_not_read_as_utc(self, client, ids, tz):
        content = "category,title,starts_at\nNote,x,2026-01-02 10:00\n"
        response = await client.post(
            f"{URL}/import", json={"format": "csv", "content": content, "tz": tz}
        )
        assert response.status_code == 422, response.text
        assert len(response.content) < 300
        assert (await client.get(URL)).json()["items"] == []

    async def _unused(self, client, content, format="csv") -> int:
        body = {"format": format, "content": content, "tz": "Europe/Amsterdam"}
        response = await client.post(f"{URL}/import", json=body)
        assert response.status_code == 200, response.text
        return response.json()["zone_unused"]

    async def test_rows_that_name_their_own_offset_are_counted(self, client, ids):
        # As a spreadsheet may save it: semicolons, no quotes, the formula guard,
        # and a time_zone column that disagrees with the offset.
        content = (
            "category;title;starts_at;ends_at;time_zone\n"
            "Note;'=a;2026-07-02T10:00:00+00:00;;Europe/Amsterdam\n"
            "Note;b;2026-07-02T10:00:00Z;;\n"
            "Note;c;1782986400;;\n"
            "Note;d;2026-07-02 10:00;2026-07-02T11:00:00+02:00;\n"
            "Note;e;2026-07-02 10:00;;UTC\n"
            "Note;f;not a time;;\n"
        )
        assert await self._unused(client, content) == 4
        # Importing again adds nothing, and still says so.
        assert await self._unused(client, content) == 4

    async def test_json_of_this_app_is_not_counted(self, client, ids):
        await _create(client, ids)
        exported = (await client.get(f"{URL}/export", params={"format": "json"})).text
        assert await self._unused(client, exported, "json") == 0

    async def test_an_offset_typed_into_json_is_counted(self, client, ids):
        rows = [{"category": "Note", "title": "a", "starts_at": "2026-07-02T10:00:00+02:00"}]
        content = json.dumps({"format": "rtfm-ev-events", "version": 1, "events": rows})
        assert await self._unused(client, content, "json") == 1


class TestOrigin:
    """Who or what added an event: the user, a file, or the app."""

    def _file(self, *titles) -> str:
        rows = [{"category": "Note", "title": t, "starts_at": T0} for t in titles]
        return json.dumps({"format": "rtfm-ev-events", "version": 1, "events": rows})

    async def _titles(self, client, **params) -> set[str]:
        response = await client.get(URL, params=params)
        assert response.status_code == 200, response.text
        return {item["title"] for item in response.json()["items"]}

    async def _imports(self, client) -> list[dict]:
        return (await client.get(f"{URL}/imports")).json()

    async def _seed(self, db, client, ids):
        await _create(client, ids, title="Typed")
        async with db.tx() as conn:
            await conn.execute(
                "INSERT INTO event_marks (category_id, title, starts_at, source, source_ref, "
                "created_at, updated_at) VALUES (?, 'Wave', ?, 'auto:spam_site', 'w', ?, ?)",
                (ids["note"], T0, T0, T0),
            )
        await _import(client, self._file("A", "B"))
        await _import(client, self._file("C"))

    async def test_events_are_filtered_by_what_added_them(self, test_db, client, ids):
        await self._seed(test_db, client, ids)
        # Two imports in the same second are still two.
        latest, first = await self._imports(client)
        assert (latest["events"], first["events"]) == (1, 2)

        assert await self._titles(client, source="manual") == {"Typed"}
        assert await self._titles(client, source="import") == {"A", "B", "C"}
        assert await self._titles(client, source=f"import:{first['id']}") == {"A", "B"}
        assert await self._titles(client, source="auto") == {"Wave"}
        assert await self._titles(client, source="auto:spam_site") == {"Wave"}
        assert await self._titles(client) == {"Typed", "Wave", "A", "B", "C"}
        exported = await client.get(f"{URL}/export", params={"source": "manual"})
        assert [e["title"] for e in exported.json()["events"]] == ["Typed"]

    @pytest.mark.parametrize("source", ["", "x", "import:", "import:%", "auto:%", "manual' OR 1"])
    async def test_an_unknown_origin_is_refused(self, client, ids, source):
        assert (await client.get(URL, params={"source": source})).status_code == 422

    async def test_removing_an_import_leaves_everything_else(self, test_db, client, ids):
        await self._seed(test_db, client, ids)
        latest, first = await self._imports(client)
        changed = (await client.get(URL, params={"source": "import"})).json()["items"]
        event = next(e for e in changed if e["title"] == "A")
        edited = (await client.patch(f"{URL}/{event['id']}", json={"title": "A2"})).json()
        # Still of that import, and not taken for one the app found.
        assert (edited["source"], edited["edited"]) == (f"import:{first['id']}", False)

        response = await client.delete(f"{URL}/imports/{first['id']}")
        assert response.json() == {"removed": 2}

        assert await self._titles(client) == {"Typed", "Wave", "C"}
        assert [i["id"] for i in await self._imports(client)] == [latest["id"]]
        assert (await client.delete(f"{URL}/imports/{first['id']}")).status_code == 404
        # The same file can go in again.
        assert (await _import(client, self._file("A", "B")))["added"] == 2

    async def test_one_deleted_imported_event_leaves_no_trace(self, test_db, client, ids):
        await _import(client, self._file("A"))
        event = (await client.get(URL)).json()["items"][0]
        await client.delete(f"{URL}/{event['id']}")
        async with test_db.readonly() as conn:
            async with conn.execute("SELECT COUNT(*) FROM event_marks") as cursor:
                assert (await cursor.fetchone())[0] == 0
        assert await self._imports(client) == []

    async def test_a_file_with_nothing_new_is_not_an_import(self, client, ids):
        content = self._file("A")
        await _import(client, content)
        await _import(client, content)
        assert len(await self._imports(client)) == 1


class TestDays:
    """``GET /event-marks/days``: the list's events per local day, for its jump rail."""

    # 2026-03-29 and 2026-10-25 are the clock changes in Amsterdam.
    ZONE = "Europe/Amsterdam"

    @staticmethod
    def _at(text: str) -> int:
        return int(datetime.fromisoformat(text).timestamp())

    async def _days(self, client, **params) -> list[tuple[str, int]]:
        response = await client.get(f"{URL}/days", params={"tz": self.ZONE, **params})
        assert response.status_code == 200, response.text
        zone = ZoneInfo(params.get("tz", self.ZONE))
        return [
            (datetime.fromtimestamp(d["first_at"], zone).date().isoformat(), d["count"])
            for d in response.json()["days"]
        ]

    async def test_empty_log(self, client, ids):
        assert await self._days(client) == []

    async def test_local_midnight_and_clock_changes(self, client, ids):
        for text in (
            "2026-03-28T23:59:59+01:00",
            "2026-03-29T00:00:00+01:00",
            "2026-03-29T23:59:59+02:00",
            "2026-03-30T00:00:00+02:00",
            "2026-10-25T00:00:00+02:00",
            "2026-10-25T23:59:59+01:00",
            "2026-10-26T00:00:00+01:00",
        ):
            await _create(client, ids, starts_at=self._at(text))
        assert await self._days(client) == [
            ("2026-03-28", 1),
            ("2026-03-29", 2),
            ("2026-03-30", 1),
            ("2026-10-25", 2),
            ("2026-10-26", 1),
        ]

    async def test_unknown_zone_counts_in_utc(self, client, ids):
        await _create(client, ids, starts_at=self._at("2026-05-02T00:30:00+02:00"))
        response = await client.get(f"{URL}/days", params={"tz": "Nowhere/Town"})
        assert response.json()["days"] == [
            {"first_at": self._at("2026-05-01T22:30:00+00:00"), "count": 1}
        ]

    @pytest.mark.parametrize(
        "params",
        [
            {},
            {"category_id": "hardware"},
            {"subject_type": "contact"},
            {"subject_type": "contact", "subject_key": NODE.upper()},
            {"subject_type": "channel", "subject_key": CHANNEL.lower()},
            {"source": "manual"},
            {"source": "auto"},
            {"source": "auto:test"},
            {"include_hidden": "false"},
            {"start_ts": T0 + 2 * 86_400},
            {"end_ts": T0 + 2 * 86_400},
            {"start_ts": T0 + 86_400, "end_ts": T0 + 3 * 86_400},
        ],
    )
    async def test_counts_add_up_to_the_list_in_both_orders(self, test_db, client, ids, params):
        day = 86_400
        for i in range(8):
            await _create(
                client,
                ids,
                category_id=ids["hardware" if i % 2 else "note"],
                starts_at=T0 + i * day // 2,
                hidden=i == 5,
                subject_type=("contact", "channel", "install")[i % 3],
                subject_key=(NODE, CHANNEL, None)[i % 3],
            )
        # A period that began long before, one still going on, and a found one.
        await _create(client, ids, starts_at=T0 - 9 * day, ends_at=T0 + 9 * day)
        running = await _create(client, ids, starts_at=T0 - 5 * day)
        async with test_db.tx() as conn:
            await conn.execute("UPDATE event_marks SET ongoing = 1 WHERE id = ?", (running["id"],))
        await _automatic(test_db, ids["spam"], "a")
        if params.get("category_id"):
            params = {**params, "category_id": ids[params["category_id"]]}

        days = await self._days(client, **params)
        zone = ZoneInfo(self.ZONE)
        for order in ("asc", "desc"):
            page = (await client.get(URL, params={**params, "order": order, "limit": 1000})).json()
            assert sum(count for _, count in days) == page["total"] > 0
            listed = [
                datetime.fromtimestamp(e["starts_at"], zone).date().isoformat()
                for e in page["items"]
            ]
            shown = days if order == "asc" else days[::-1]
            assert listed == [d for d, count in shown for _ in range(count)]

    async def test_a_deleted_event_is_not_counted(self, client, ids):
        event = await _create(client, ids)
        await client.delete(f"{URL}/{event['id']}")
        assert await self._days(client) == []


class TestTimeline:
    """``GET /event-marks/timeline``: what the overview chart draws."""

    async def _events(self, client, **params) -> list[dict]:
        response = await client.get(f"{URL}/timeline", params=params)
        assert response.status_code == 200, response.text
        return response.json()["events"]

    async def test_empty_log(self, client, ids):
        assert await self._events(client) == []

    async def test_only_what_the_chart_draws_oldest_first(self, client, ids):
        await _create(client, ids, title="Later", starts_at=T0 + HOUR, note="x" * 5000)
        event = await _create(
            client, ids, title="First", ends_at=T0 + 60, subject_type="contact", subject_key=NODE
        )
        events = await self._events(client)
        assert [e["title"] for e in events] == ["First", "Later"]
        assert events[0] == {
            "id": event["id"],
            "category_id": ids["note"],
            "title": "First",
            "starts_at": T0,
            "ends_at": T0 + 60,
            "ongoing": False,
            "hidden": False,
            "subject_type": "contact",
            "subject_key": NODE,
            "subject_name": None,
        }

    async def test_hidden_events_and_hidden_categories_are_in_it(self, client, ids):
        await _create(client, ids, title="Hidden", hidden=True)
        await _create(client, ids, title="Quiet", category_id=ids["hardware"])
        response = await client.patch(f"{URL}/categories/{ids['hardware']}", json={"hidden": True})
        assert response.json()["hidden"] is True
        assert [(e["title"], e["hidden"]) for e in await self._events(client)] == [
            ("Hidden", True),
            ("Quiet", False),
        ]

    async def test_the_range_takes_the_same_events_as_the_list(self, test_db, client, ids):
        day = 86_400
        for i in range(6):
            await _create(client, ids, title=f"E{i}", starts_at=T0 + i * day)
        await _create(client, ids, title="Long", starts_at=T0 - 9 * day, ends_at=T0 + 3 * day)
        running = await _create(client, ids, title="Running", starts_at=T0 - 5 * day)
        gone = await _automatic(test_db, ids["spam"], "gone")
        await client.delete(f"{URL}/{gone}")
        async with test_db.tx() as conn:
            await conn.execute("UPDATE event_marks SET ongoing = 1 WHERE id = ?", (running["id"],))
        params = {"start_ts": T0 + 2 * day, "end_ts": T0 + 4 * day}
        titles = [e["title"] for e in await self._events(client, **params)]
        assert titles == ["Long", "Running", "E2", "E3", "E4"]
        assert titles == await _titles(client, **params, order="asc")
        everything = [e["title"] for e in await self._events(client)]
        assert everything == await _titles(client, order="asc")
