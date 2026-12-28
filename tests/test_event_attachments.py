"""Event log attachments: files in a folder next to the database, and locations."""

import csv
import errno
import io
import json
from urllib.parse import quote

import pytest

from app.repository.event_marks import EventCategoryRepository, EventMarkRepository
from app.repository.event_sources import EventSourceRepository, StoredSource
from app.services import event_files

URL = "/api/event-marks"
SETTINGS = f"{URL}/attachment-settings"
T0 = 1_760_000_000
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 20
SHARE = "\\\\nas\\mesh\\photos\\roof  2.jpg"


@pytest.fixture
def folder(tmp_path, monkeypatch):
    path = tmp_path / "meshcore.db.attachments"
    monkeypatch.setattr(event_files, "folder", lambda: path)
    return path


@pytest.fixture
async def note(test_db, folder) -> int:
    return next(c.id for c in await EventCategoryRepository.list() if c.builtin == "note")


async def _event(client, note, title="Event") -> int:
    response = await client.post(URL, json={"category_id": note, "title": title, "starts_at": T0})
    assert response.status_code == 200, response.text
    return response.json()["id"]


async def _upload(client, event_id, content=PNG, name="antenna.png"):
    return await client.post(
        f"{URL}/{event_id}/attachments/file",
        content=content,
        headers={"X-File-Name": quote(name)},
    )


async def _locate(client, event_id, location):
    return await client.post(f"{URL}/{event_id}/attachments/location", json={"location": location})


async def _attachments(client, event_id) -> list[dict]:
    return (await client.get(f"{URL}/{event_id}")).json()["attachments"]


def _files(folder) -> list[str]:
    return sorted(p.name for p in folder.iterdir()) if folder.exists() else []


async def _automatic(db, note) -> int:
    async with db.tx() as conn:
        async with conn.execute(
            "INSERT INTO event_marks (category_id, title, starts_at, source, source_ref, "
            "created_at, updated_at) VALUES (?, 'Found', ?, 'auto:app_update', 'r', 1, 1)",
            (note, T0),
        ) as cursor:
            return cursor.lastrowid


class TestAdd:
    async def test_an_event_has_none_at_first(self, client, note, folder):
        assert await _attachments(client, await _event(client, note)) == []
        assert not folder.exists()

    async def test_a_file_is_on_disk_and_comes_back(self, client, note, folder, test_db):
        event_id = await _event(client, note)
        stored = (await _upload(client, event_id)).json()
        assert (stored["kind"], stored["name"], stored["size"]) == ("file", "antenna.png", len(PNG))
        assert await _attachments(client, event_id) == [stored]
        assert (await client.get(URL)).json()["items"][0]["attachments"] == [stored]
        (on_disk,) = _files(folder)
        assert on_disk.endswith("-antenna.png") and (folder / on_disk).read_bytes() == PNG

        response = await client.get(f"{URL}/{event_id}/attachments/{stored['id']}")
        assert response.content == PNG
        assert response.headers["content-type"] == "image/png"
        assert response.headers["content-disposition"].startswith("inline")
        assert response.headers["x-content-type-options"] == "nosniff"

    async def test_a_location_is_kept_as_typed(self, client, note, folder):
        event_id = await _event(client, note)
        stored = (await _locate(client, event_id, f" {SHARE} ")).json()
        assert (stored["kind"], stored["name"], stored["size"]) == ("location", SHARE, None)
        assert not folder.exists()
        response = await client.get(f"{URL}/{event_id}/attachments/{stored['id']}")
        assert response.status_code == 404

    @pytest.mark.parametrize("bad", ["", "  ", "a\nb", "a\x00b", "x" * 2001])
    async def test_what_is_no_location(self, client, note, bad):
        assert (await _locate(client, await _event(client, note), bad)).status_code == 422

    async def test_an_event_that_is_not_there(self, client, note, folder):
        assert (await _upload(client, 99)).status_code == 404
        assert (await _locate(client, 99, "x")).status_code == 404
        assert _files(folder) == []

    async def test_an_attachment_belongs_to_one_event(self, client, note):
        first, second = await _event(client, note), await _event(client, note, "Two")
        stored = (await _upload(client, first)).json()["id"]
        assert (await client.get(f"{URL}/{second}/attachments/{stored}")).status_code == 404
        assert (await client.delete(f"{URL}/{second}/attachments/{stored}")).status_code == 404

    @pytest.mark.parametrize(
        ("name", "shown", "on_disk"),
        [
            ("../../etc/passwd", "passwd", "-passwd"),
            ("..\\..\\boot.ini", "boot.ini", "-boot.ini"),
            ("..", "file", "-file"),
            ("", "file", "-file"),
            ('a "b"\r\n.txt', 'a "b".txt', "-a__b_.txt"),
            ("Антенна.png", "Антенна.png", "-_______.png"),
        ],
    )
    async def test_a_name_stays_inside_the_folder(self, client, note, folder, name, shown, on_disk):
        event_id = await _event(client, note)
        stored = (await _upload(client, event_id, name=name)).json()
        assert stored["name"] == shown
        (found,) = _files(folder)
        assert found.endswith(on_disk)
        response = await client.get(f"{URL}/{event_id}/attachments/{stored['id']}")
        assert response.status_code == 200

    async def test_a_very_long_name(self, client, note, folder):
        event_id = await _event(client, note)
        stored = (await _upload(client, event_id, name="x" * 900 + ".png")).json()
        assert len(stored["name"]) == 200 and stored["name"].endswith(".png")
        assert len(_files(folder)[0]) < 130 and _files(folder)[0].endswith(".png")


class TestTypes:
    @pytest.mark.parametrize(
        ("name", "content", "media_type", "how"),
        [
            ("a.jpg", b"\xff\xd8\xff\xe0rest", "image/jpeg", "inline"),
            ("a.gif", b"GIF89arest", "image/gif", "inline"),
            ("a.webp", b"RIFF\0\0\0\0WEBPrest", "image/webp", "inline"),
            ("a.pdf", b"%PDF-1.7 rest", "application/pdf", "inline"),
            ("a.txt", b"<script>1</script>", "text/plain; charset=utf-8", "inline"),
            ("a.txt", b"MZ\0\0", "application/octet-stream", "attachment"),
            ("photo.png", b"<html><script>1</script>", "application/octet-stream", "attachment"),
            ("a.html", b"<script>1</script>", "application/octet-stream", "attachment"),
            ("a.svg", b"<svg onload='1'/>", "application/octet-stream", "attachment"),
        ],
    )
    async def test_only_harmless_types_open(self, client, note, name, content, media_type, how):
        event_id = await _event(client, note)
        stored = (await _upload(client, event_id, content, name)).json()["id"]
        response = await client.get(f"{URL}/{event_id}/attachments/{stored}")
        assert response.headers["content-type"] == media_type
        assert response.headers["content-disposition"].startswith(how)


class TestLimits:
    async def test_defaults(self, client, note, folder):
        assert (await client.get(SETTINGS)).json() == {
            "max_file_mb": 25,
            "max_per_event": 20,
            "delete_files": True,
            "files": 0,
            "bytes": 0,
            "folder": str(folder),
        }

    async def test_they_can_be_changed(self, client, note):
        event_id = await _event(client, note)
        await _upload(client, event_id)
        saved = {"max_file_mb": 100, "max_per_event": 2, "delete_files": False}
        response = await client.put(SETTINGS, json=saved)
        assert response.status_code == 200
        now = (await client.get(SETTINGS)).json()
        assert {name: now[name] for name in saved} == saved
        assert (now["files"], now["bytes"]) == (1, len(PNG))

    @pytest.mark.parametrize(
        "bad",
        [{"max_file_mb": 0}, {"max_file_mb": 1001}, {"max_per_event": 0}, {"max_per_event": 101}],
    )
    async def test_out_of_range(self, client, note, bad):
        body = {"max_file_mb": 25, "max_per_event": 20, "delete_files": True, **bad}
        assert (await client.put(SETTINGS, json=body)).status_code == 422

    async def test_a_file_that_is_too_large(self, client, note, folder):
        event_id = await _event(client, note)
        await client.put(
            SETTINGS, json={"max_file_mb": 1, "max_per_event": 20, "delete_files": True}
        )
        exact = b"x" * 1024 * 1024
        assert (await _upload(client, event_id, exact)).status_code == 200

        async def chunks():  # no Content-Length: only reading tells the size
            yield exact
            yield b"x"

        for content in (exact + b"x", chunks()):
            response = await _upload(client, event_id, content)
            assert response.status_code == 413
            assert (response.json()["code"], response.json()["params"]) == (
                "too_large",
                {"value": 1},
            )
        assert len(_files(folder)) == 1

    async def test_too_many(self, client, note, folder):
        event_id = await _event(client, note)
        await client.put(
            SETTINGS, json={"max_file_mb": 1, "max_per_event": 2, "delete_files": True}
        )
        await _upload(client, event_id)
        await _locate(client, event_id, "x")
        for response in (await _upload(client, event_id), await _locate(client, event_id, "y")):
            assert (response.status_code, response.json()["code"]) == (409, "too_many")
        assert len(_files(folder)) == 1

    async def test_the_last_place_goes_to_one_of_two(self, client, note, folder, monkeypatch):
        """Both looked while there was room; the second finds none when it is stored."""
        event_id = await _event(client, note)
        await client.put(
            SETTINGS, json={"max_file_mb": 1, "max_per_event": 1, "delete_files": True}
        )
        save = event_files.save

        async def slow(*args):
            stored = await save(*args)
            await _locate(client, event_id, "first")
            return stored

        monkeypatch.setattr(event_files, "save", slow)
        assert (await _upload(client, event_id)).status_code == 409
        assert _files(folder) == []

    async def test_an_empty_file(self, client, note, folder):
        response = await _upload(client, await _event(client, note), b"")
        assert (response.status_code, response.json()["code"]) == (422, "empty")
        assert _files(folder) == []

    async def test_a_full_disk(self, client, note, folder, monkeypatch):
        def full(*_):
            raise OSError(errno.ENOSPC, "No space left on device")

        monkeypatch.setattr(event_files, "_write", full)
        response = await _upload(client, await _event(client, note))
        assert (response.status_code, response.json()["code"]) == (507, "disk_full")
        assert _files(folder) == []

    async def test_a_broken_connection_leaves_nothing(self, note, folder):
        async def broken():
            yield b"half"
            raise ConnectionError

        with pytest.raises(ConnectionError):
            await event_files.save(broken(), "a.png", 1000)
        assert _files(folder) == []


class TestRemove:
    async def test_one_attachment(self, client, note, folder):
        event_id = await _event(client, note)
        stored = (await _upload(client, event_id)).json()["id"]
        kept = (await _locate(client, event_id, "x")).json()
        response = await client.delete(f"{URL}/{event_id}/attachments/{stored}")
        assert response.json() == {"deleted": True}
        assert await _attachments(client, event_id) == [kept]
        assert _files(folder) == []

    async def test_a_file_that_is_gone_from_the_disk(self, client, note, folder):
        event_id = await _event(client, note)
        stored = (await _upload(client, event_id)).json()
        assert stored["missing"] is False
        (folder / _files(folder)[0]).unlink()
        assert (await _attachments(client, event_id))[0]["missing"] is True
        path = f"{URL}/{event_id}/attachments/{stored['id']}"
        assert (await client.get(path)).status_code == 404
        assert (await client.delete(path)).status_code == 200

    async def test_with_its_event(self, client, note, folder, test_db):
        gone, stays = await _event(client, note), await _event(client, note, "Two")
        await _upload(client, gone)
        await _locate(client, gone, "x")
        await _upload(client, stays, name="stays.png")
        (folder / "not-ours.txt").write_text("x")
        assert (await client.delete(f"{URL}/{gone}")).status_code == 200
        assert {name.split("-", 1)[1] for name in _files(folder)} == {"stays.png", "ours.txt"}
        async with test_db.readonly() as conn:
            async with conn.execute("SELECT event_id FROM event_attachments") as cursor:
                assert [row[0] for row in await cursor.fetchall()] == [stays]

    async def test_files_stay_when_the_user_wants_that(self, client, note, folder):
        await client.put(
            SETTINGS, json={"max_file_mb": 25, "max_per_event": 20, "delete_files": False}
        )
        event_id = await _event(client, note)
        first = (await _upload(client, event_id)).json()["id"]
        await _upload(client, event_id, name="b.png")
        await client.delete(f"{URL}/{event_id}/attachments/{first}")
        await client.delete(f"{URL}/{event_id}")
        assert len(_files(folder)) == 2
        assert (await client.get(SETTINGS)).json()["files"] == 0

    async def test_with_an_event_the_app_found(self, client, note, folder, test_db):
        event_id = await _automatic(test_db, note)
        await _upload(client, event_id)
        await client.delete(f"{URL}/{event_id}")
        assert _files(folder) == []

    async def test_with_the_events_of_a_source(self, client, note, folder, test_db):
        await _upload(client, await _automatic(test_db, note))
        assert await EventSourceRepository.remove_events(StoredSource("app_update")) == 1
        assert _files(folder) == []

    async def test_with_an_import(self, client, note, folder):
        content = json.dumps(
            {
                "format": "rtfm-ev-events",
                "version": 1,
                "events": [{"category": "note", "title": "In", "starts_at": T0}],
            }
        )
        await client.post(f"{URL}/import", json={"format": "json", "content": content})
        ((imported),) = await EventMarkRepository.imports()
        event_id = (await client.get(URL)).json()["items"][0]["id"]
        await _upload(client, event_id)
        await client.delete(f"{URL}/imports/{imported.id}")
        assert _files(folder) == []


class TestAutomaticEvents:
    async def test_an_attachment_is_an_edit(self, client, note, test_db):
        event_id = await _automatic(test_db, note)
        stored = (await _locate(client, event_id, "x")).json()["id"]
        assert (await client.get(f"{URL}/{event_id}")).json()["edited"] is True
        mine = await _event(client, note)
        await _locate(client, mine, "x")
        assert (await client.get(f"{URL}/{mine}")).json()["edited"] is False
        async with test_db.tx() as conn:
            async with conn.execute("UPDATE event_marks SET edited = 0"):
                pass
        await client.delete(f"{URL}/{event_id}/attachments/{stored}")
        assert (await client.get(f"{URL}/{event_id}")).json()["edited"] is True


class TestTransfer:
    async def _filled(self, client, note) -> None:
        event_id = await _event(client, note)
        await _upload(client, event_id)
        await _locate(client, event_id, SHARE)
        await _locate(client, event_id, "=cmd()")
        await _event(client, note, "Bare")

    @pytest.mark.parametrize("fmt", ["json", "csv"])
    async def test_locations_travel_and_files_do_not(self, client, note, fmt):
        await self._filled(client, note)
        text = (await client.get(f"{URL}/export", params={"format": fmt})).text
        assert "antenna.png" not in text
        for event in (await client.get(URL)).json()["items"]:
            await client.delete(f"{URL}/{event['id']}")
        result = await client.post(f"{URL}/import", json={"format": fmt, "content": text})
        assert (result.json()["added"], result.json()["errors"]) == (2, [])
        items = {e["title"]: e for e in (await client.get(URL)).json()["items"]}
        assert [a["name"] for a in items["Event"]["attachments"]] == [SHARE, "=cmd()"]
        assert items["Bare"]["attachments"] == []
        # Attachments do not make it another event.
        again = await client.post(f"{URL}/import", json={"format": fmt, "content": text})
        assert again.json()["skipped"] == 2

    async def test_no_cell_reads_as_a_formula(self, client, note):
        await self._filled(client, note)
        text = (await client.get(f"{URL}/export", params={"format": "csv"})).text
        row = next(csv.DictReader(io.StringIO(text.removeprefix("\ufeff"))))
        assert row["locations"].split("\n") == [SHARE, "'=cmd()"]

    async def test_a_location_that_cannot_be_read_is_reported(self, client, note):
        rows = [
            {"category": "note", "title": "A", "starts_at": T0, "locations": ["x" * 2001]},
            {"category": "note", "title": "B", "starts_at": T0, "locations": "no list"},
            {"category": "note", "title": "C", "starts_at": T0, "locations": ["y"] * 101},
            {"category": "note", "title": "D", "starts_at": T0, "locations": None},
        ]
        content = json.dumps({"format": "rtfm-ev-events", "version": 1, "events": rows})
        result = await client.post(f"{URL}/import", json={"format": "json", "content": content})
        assert (result.json()["added"], result.json()["errors_total"]) == (1, 3)

    async def test_markdown_names_them_all(self, client, note):
        await self._filled(client, note)
        text = (await client.get(f"{URL}/export", params={"format": "md"})).text
        assert "- antenna.png (file)" in text
        assert "roof 2.jpg" in text
