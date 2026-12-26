"""Tests for saved cockpits: the file check, the repository and /api/cockpits/made."""

import json
from pathlib import Path

import pytest

from app.cockpit_documents import (
    COCKPIT_BYTES_MAX,
    SCHEMA,
    CockpitError,
    check_cockpit,
    parse_cockpit,
)
from app.repository.made_cockpits import MadeCockpitRepository
from app.routers.made_cockpits import MADE_COCKPIT_MAX

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = json.loads(
    (ROOT / "tests" / "fixtures" / "cockpit_documents.json").read_text(encoding="utf-8")
)
COCKPIT = {"format": "rtfm-ev-cockpit", "version": 1, "name": "Night shift"}


def _raw(example: dict) -> bytes:
    if "text" in example:
        return example["text"].encode("utf-8")
    return json.dumps(example["doc"]).encode("utf-8")


class TestFile:
    @pytest.mark.parametrize("example", FIXTURES["accepted"], ids=lambda e: e["name"])
    def test_accepted(self, example):
        assert parse_cockpit(_raw(example)) == example["cockpit"]

    @pytest.mark.parametrize("example", FIXTURES["refused"], ids=lambda e: e["name"])
    def test_refused(self, example):
        with pytest.raises(CockpitError) as refused:
            parse_cockpit(_raw(example))
        assert (refused.value.code, refused.value.path) == (example["code"], example["path"])

    def test_the_schema_is_the_frontends(self):
        frontend = ROOT / "frontend" / "src" / "cockpit" / "setup" / "cockpitSchema.json"
        assert json.loads(frontend.read_text(encoding="utf-8")) == SCHEMA

    def test_what_comes_out_is_rebuilt_not_passed_on(self):
        doc = {**COCKPIT, "slots": {"centre": {"instruments": ["scope"]}}}
        checked = check_cockpit(doc)
        assert checked == doc
        assert checked is not doc
        assert checked["slots"] is not doc["slots"]
        assert (
            checked["slots"]["centre"]["instruments"] is not doc["slots"]["centre"]["instruments"]
        )

    def test_checking_twice_gives_the_same(self):
        for example in FIXTURES["accepted"]:
            assert check_cockpit(example["cockpit"]) == example["cockpit"]

    def test_no_accepted_file_holds_anything_but_short_typed_values(self):
        # Whatever a stranger writes, what is stored is made of names from the
        # schema, six-digit colours, small whole numbers and short clean texts.
        names = {
            *SCHEMA["slots"],
            *SCHEMA["instruments"],
            *SCHEMA["hulls"],
            *SCHEMA["colors"],
            *SCHEMA["warp"]["styles"],
            *SCHEMA["trinkets"],
            *SCHEMA["zones"],
            SCHEMA["format"],
        }
        free_text = {"name", "author", "description", "text"}

        def walk(value, key=""):
            if isinstance(value, dict):
                for inner_key, inner in value.items():
                    walk(inner, inner_key)
            elif isinstance(value, list):
                for inner in value:
                    walk(inner, key)
            elif isinstance(value, str):
                if key in free_text:
                    assert len(value) <= 200
                    assert "\n" not in value and "\x00" not in value
                else:
                    assert value in names or (len(value) == 7 and value.startswith("#"))
            else:
                assert isinstance(value, int) and not isinstance(value, bool)
                assert 0 <= value <= 120

        for example in FIXTURES["accepted"]:
            walk(example["cockpit"])

    def test_deep_nesting_is_refused_before_it_is_read(self):
        for depth in (9, 400, 4000):
            with pytest.raises(CockpitError) as refused:
                parse_cockpit(b"[" * depth + b"]" * depth)
            assert refused.value.code == "too-deep"
        # Brackets inside a text are text.
        text = json.dumps({**COCKPIT, "description": "[" * 150}).encode()
        assert parse_cockpit(text)["description"] == "[" * 150

    @pytest.mark.parametrize("number", ["1e999", "-1e999", "9" * 5000, "1e400", "Infinity", "NaN"])
    def test_no_number_crashes_the_reader(self, number):
        for field in ('"version":%s', '"version":1,"warp":{"intensity":%s}', '"version":1,"x":%s'):
            raw = ('{"format":"rtfm-ev-cockpit","name":"n",' + field % number + "}").encode()
            try:
                parse_cockpit(raw)
            except CockpitError as refused:
                assert refused.code in {"bad-value", "not-json"}

    def test_a_file_is_written_with_the_lowest_version_that_covers_it(self, monkeypatch):
        doc = {**COCKPIT, "hull": "pod", "warp": {"style": "field"}}
        assert check_cockpit(doc)["version"] == 1
        # A later app: version 3 exists, and one hull and one warp style came with 2 and 3.
        monkeypatch.setitem(SCHEMA, "version", 3)
        monkeypatch.setitem(SCHEMA, "newIn", {"hull.pod": 2, "warp.field": 3})
        assert check_cockpit({**COCKPIT, "version": 3})["version"] == 1
        assert check_cockpit({**COCKPIT, "version": 3, "hull": "pod"})["version"] == 2
        assert check_cockpit({**doc, "version": 1})["version"] == 3
        assert check_cockpit({**COCKPIT, "version": 3, "hull": "dart"})["version"] == 1

    def test_bytes_that_are_not_text(self):
        with pytest.raises(CockpitError) as refused:
            parse_cockpit(b"\xff\xfe\x00{")
        assert refused.value.code == "not-json"


class TestRepository:
    @pytest.mark.asyncio
    async def test_empty(self, test_db):
        assert await MadeCockpitRepository.list() == []
        assert await MadeCockpitRepository.get("nope") is None

    @pytest.mark.asyncio
    async def test_create_update_delete(self, test_db):
        first = await MadeCockpitRepository.create(COCKPIT, 40)
        second = await MadeCockpitRepository.create({**COCKPIT, "name": "Second"}, 40)
        assert first and second and first.id != second.id
        assert [c.cockpit["name"] for c in await MadeCockpitRepository.list()] == [
            "Night shift",
            "Second",
        ]
        assert first.revision == 1
        updated = await MadeCockpitRepository.update(first.id, {**COCKPIT, "name": "Day shift"}, 1)
        assert updated and updated.cockpit["name"] == "Day shift" and updated.revision == 2
        fetched = await MadeCockpitRepository.get(first.id)
        assert fetched and fetched.cockpit["name"] == "Day shift"
        assert await MadeCockpitRepository.update("nope", COCKPIT, 1) is None
        assert await MadeCockpitRepository.delete(first.id) is True
        assert await MadeCockpitRepository.delete(first.id) is False
        assert [c.cockpit["name"] for c in await MadeCockpitRepository.list()] == ["Second"]

    @pytest.mark.asyncio
    async def test_a_save_names_the_revision_it_changes(self, test_db):
        made = await MadeCockpitRepository.create(COCKPIT, 40)
        assert made is not None
        # Two browsers have revision 1 open. The first one saves.
        first = await MadeCockpitRepository.update(made.id, {**COCKPIT, "name": "First"}, 1)
        assert first is not None and first.revision == 2
        # The second one still names revision 1: nothing is written.
        assert await MadeCockpitRepository.update(made.id, {**COCKPIT, "name": "Second"}, 1) is None
        stored = await MadeCockpitRepository.get(made.id)
        assert stored is not None
        assert (stored.cockpit["name"], stored.revision) == ("First", 2)
        # With the revision it has now seen, it saves.
        third = await MadeCockpitRepository.update(made.id, {**COCKPIT, "name": "Second"}, 2)
        assert third is not None and third.revision == 3

    @pytest.mark.asyncio
    async def test_the_limit_is_kept_in_one_statement(self, test_db):
        assert await MadeCockpitRepository.create(COCKPIT, 1) is not None
        assert await MadeCockpitRepository.create(COCKPIT, 1) is None
        assert len(await MadeCockpitRepository.list()) == 1

    @pytest.mark.asyncio
    async def test_a_row_changed_by_hand_is_checked_again_and_left_out(self, test_db):
        kept = await MadeCockpitRepository.create(COCKPIT, 40)
        async with test_db.tx() as conn:
            await conn.executemany(
                "INSERT INTO made_cockpits (id, cockpit, created_at, updated_at) VALUES (?, ?, 5, 5)",
                [
                    ("not-json", "{not json"),
                    ("not-a-cockpit", json.dumps({"format": "something else"})),
                    (
                        "markup",
                        json.dumps({**COCKPIT, "colors": {"hull": "url(https://example.invalid)"}}),
                    ),
                    (
                        "extra",
                        json.dumps({**COCKPIT, "name": "Extra", "onload": "alert(1)"}),
                    ),
                ],
            )
        listed = {c.id: c.cockpit for c in await MadeCockpitRepository.list()}
        assert kept is not None
        # Every row is listed; one that does not read as a cockpit has none, so it can be deleted.
        assert sorted(listed) == sorted([kept.id, "not-json", "not-a-cockpit", "markup", "extra"])
        assert listed[kept.id] == COCKPIT
        assert listed["not-json"] is None
        assert listed["not-a-cockpit"] is None
        assert listed["markup"] is None
        # What it does not know is not passed on.
        assert listed["extra"] == {**COCKPIT, "name": "Extra"}
        made = await MadeCockpitRepository.get("markup")
        assert made is not None and made.cockpit is None
        assert await MadeCockpitRepository.delete("markup") is True

    @pytest.mark.asyncio
    async def test_no_stored_row_can_break_the_list(self, test_db):
        rows = [
            ("huge-version", '{"format":"rtfm-ev-cockpit","version":1e999,"name":"n"}'),
            ("infinity", '{"format":"rtfm-ev-cockpit","version":Infinity,"name":"n"}'),
            ("digits", '{"format":"rtfm-ev-cockpit","version":' + "9" * 5000 + ',"name":"n"}'),
            ("deep", "[" * 5000 + "]" * 5000),
            ("empty", ""),
            ("long", json.dumps({**COCKPIT, "description": "d" * 20_000})),
        ]
        async with test_db.tx() as conn:
            await conn.executemany(
                "INSERT INTO made_cockpits (id, cockpit, created_at, updated_at) VALUES (?, ?, 5, 5)",
                rows,
            )
            # Text that is not UTF-8, and a value that is not text at all: reading
            # such a row as text fails in the driver, before any check of ours.
            await conn.execute(
                "INSERT INTO made_cockpits (id, cockpit, created_at, updated_at) "
                "VALUES ('not-utf8', CAST(x'7bff' AS TEXT), 6, 6)"
            )
            await conn.execute(
                "INSERT INTO made_cockpits (id, cockpit, created_at, updated_at) "
                "VALUES ('blob', x'00ff00', 7, 7)"
            )
            await conn.execute(
                "INSERT INTO made_cockpits (id, cockpit, created_at, updated_at) "
                "VALUES ('number', 12, 8, 8)"
            )
        kept = await MadeCockpitRepository.create(COCKPIT, 40)
        listed = await MadeCockpitRepository.list()
        ids = [row[0] for row in rows] + ["not-utf8", "blob", "number"]
        assert [c.id for c in listed] == [*ids, kept.id]
        assert [c.cockpit for c in listed] == [None] * len(ids) + [COCKPIT]
        # Each of them can be read on its own and deleted.
        for bad in ids:
            one = await MadeCockpitRepository.get(bad)
            assert one is not None and one.cockpit is None
            assert await MadeCockpitRepository.delete(bad) is True
        assert [c.id for c in await MadeCockpitRepository.list()] == [kept.id]

    @pytest.mark.asyncio
    async def test_a_cockpit_full_of_text_outside_ascii_reads_back(self, test_db):
        rocket = "\U0001f680"
        full = {
            **COCKPIT,
            "name": rocket * 40,
            "author": rocket * 40,
            "description": rocket * 200,
            "slots": {
                name: {"instruments": ["text"], "text": rocket * 48} for name in SCHEMA["slots"]
            },
            "trinkets": [{"kind": "note", "zone": "shelf", "text": rocket * 60}] * 8,
        }
        assert len(json.dumps(full, ensure_ascii=False).encode()) <= COCKPIT_BYTES_MAX
        made = await MadeCockpitRepository.create(check_cockpit(full), 40)
        assert made is not None
        again = await MadeCockpitRepository.get(made.id)
        assert again is not None and again.cockpit == full


class TestRouter:
    @pytest.mark.asyncio
    async def test_crud_flow(self, test_db, client):
        async with client:
            resp = await client.get("/api/cockpits/made")
            assert resp.status_code == 200
            assert resp.json() == []

            body = {**COCKPIT, "name": "  Night shift ", "hull": "pod", "future": [1, 2, 3]}
            resp = await client.post("/api/cockpits/made", json=body)
            assert resp.status_code == 200
            made = resp.json()
            assert made["cockpit"] == {**COCKPIT, "hull": "pod"}

            assert made["revision"] == 1
            resp = await client.put(
                f"/api/cockpits/made/{made['id']}?revision=1", json={**COCKPIT, "name": "Day shift"}
            )
            assert resp.status_code == 200
            assert resp.json()["cockpit"]["name"] == "Day shift"
            assert resp.json()["revision"] == 2

            resp = await client.get("/api/cockpits/made")
            assert [c["cockpit"]["name"] for c in resp.json()] == ["Day shift"]

            resp = await client.delete(f"/api/cockpits/made/{made['id']}")
            assert resp.json() == {"deleted": True}
            assert (await client.delete(f"/api/cockpits/made/{made['id']}")).status_code == 404
            resp = await client.put(f"/api/cockpits/made/{made['id']}?revision=2", json=COCKPIT)
            assert resp.status_code == 404

    @pytest.mark.asyncio
    async def test_a_file_that_is_refused_is_422_and_stores_nothing(self, test_db, client):
        async with client:
            for example in FIXTURES["refused"]:
                if example["code"] == "too-large":
                    continue  # 413, in the test below
                resp = await client.post(
                    "/api/cockpits/made",
                    content=_raw(example),
                    headers={"content-type": "application/json"},
                )
                assert resp.status_code == 422, example["name"]
            assert (await client.get("/api/cockpits/made")).json() == []

    @pytest.mark.asyncio
    async def test_too_large_is_413_before_it_is_read_as_json(self, test_db, client):
        async with client:
            resp = await client.post(
                "/api/cockpits/made",
                content=b"x" * (COCKPIT_BYTES_MAX + 1),
                headers={"content-type": "application/json"},
            )
            assert resp.status_code == 413
            resp = await client.post(
                "/api/cockpits/made",
                content=json.dumps({**COCKPIT, "description": "d" * COCKPIT_BYTES_MAX}).encode(),
                headers={"content-type": "application/json"},
            )
            assert resp.status_code == 413
            assert (await client.get("/api/cockpits/made")).json() == []

    @pytest.mark.asyncio
    async def test_a_version_beyond_every_number_is_422_not_a_crash(self, test_db, client):
        async with client:
            for version in ("1e999", "-1e999", "Infinity", "9" * 5000):
                resp = await client.post(
                    "/api/cockpits/made",
                    content=f'{{"format":"rtfm-ev-cockpit","version":{version},"name":"n"}}'.encode(),
                    headers={"content-type": "application/json"},
                )
                assert resp.status_code == 422, version
            assert (await client.get("/api/cockpits/made")).json() == []

    @pytest.mark.asyncio
    async def test_only_json_is_taken(self, test_db, client):
        body = json.dumps(COCKPIT).encode()
        async with client:
            for kind in (
                "text/plain",
                "application/x-www-form-urlencoded",
                "multipart/form-data",
                "",
            ):
                headers = {"content-type": kind, "origin": "https://example.invalid"}
                resp = await client.post("/api/cockpits/made", content=body, headers=headers)
                assert resp.status_code == 415, kind
            assert (await client.get("/api/cockpits/made")).json() == []
            resp = await client.post(
                "/api/cockpits/made",
                content=body,
                headers={"content-type": "application/json; charset=utf-8"},
            )
            assert resp.status_code == 200
            made = resp.json()
            resp = await client.put(
                f"/api/cockpits/made/{made['id']}?revision=1",
                content=body,
                headers={"content-type": "text/plain"},
            )
            assert resp.status_code == 415

    @pytest.mark.asyncio
    async def test_rows_that_cannot_be_read_are_listed_and_can_be_deleted(self, test_db, client):
        async with test_db.tx() as conn:
            await conn.executemany(
                "INSERT INTO made_cockpits (id, cockpit, created_at, updated_at) VALUES (?, ?, 5, 5)",
                [(f"bad{i}", "{not json") for i in range(MADE_COCKPIT_MAX)],
            )
        async with client:
            listed = (await client.get("/api/cockpits/made")).json()
            assert len(listed) == MADE_COCKPIT_MAX
            assert all(each["cockpit"] is None for each in listed)
            # Full of rows nobody can use: saving says so, and deleting one makes room.
            assert (await client.post("/api/cockpits/made", json=COCKPIT)).status_code == 409
            assert (await client.delete("/api/cockpits/made/bad0")).json() == {"deleted": True}
            assert (await client.post("/api/cockpits/made", json=COCKPIT)).status_code == 200

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "revision", ["0", "-1", "9007199254740992", "9223372036854775808", "x"]
    )
    async def test_a_revision_that_cannot_be_is_422_not_a_crash(self, test_db, client, revision):
        async with client:
            made = (await client.post("/api/cockpits/made", json=COCKPIT)).json()
            url = f"/api/cockpits/made/{made['id']}"
            answer = await client.put(f"{url}?revision={revision}", json=COCKPIT)
            assert answer.status_code == 422
            # The largest one that can be is only stale.
            last = await client.put(f"{url}?revision=9007199254740991", json=COCKPIT)
            assert last.status_code == 409

    @pytest.mark.asyncio
    async def test_a_stale_save_is_409_and_changes_nothing(self, test_db, client):
        async with client:
            made = (await client.post("/api/cockpits/made", json=COCKPIT)).json()
            url = f"/api/cockpits/made/{made['id']}"
            first = await client.put(f"{url}?revision=1", json={**COCKPIT, "name": "First"})
            assert first.status_code == 200
            stale = await client.put(f"{url}?revision=1", json={**COCKPIT, "name": "Second"})
            assert stale.status_code == 409
            assert (await client.get("/api/cockpits/made")).json()[0]["cockpit"]["name"] == "First"
            # A save has to say which revision it changes.
            assert (await client.put(url, json=COCKPIT)).status_code == 422
            assert (await client.put(f"{url}?revision=x", json=COCKPIT)).status_code == 422

    @pytest.mark.asyncio
    async def test_every_change_tells_the_open_browsers_and_carries_nothing(
        self, test_db, client, monkeypatch
    ):
        events: list[tuple[str, dict]] = []
        monkeypatch.setattr(
            "app.routers.made_cockpits.broadcast_event",
            lambda kind, data: events.append((kind, data)),
        )
        async with client:
            made = (await client.post("/api/cockpits/made", json=COCKPIT)).json()
            url = f"/api/cockpits/made/{made['id']}"
            await client.put(f"{url}?revision=1", json=COCKPIT)
            # What changes nothing tells nobody.
            await client.put(f"{url}?revision=1", json=COCKPIT)
            await client.get("/api/cockpits/made")
            await client.post(
                "/api/cockpits/made", content=b"{", headers={"content-type": "application/json"}
            )
            await client.delete(url)
            await client.delete(url)
        assert events == [("made_cockpits", {})] * 3

    @pytest.mark.asyncio
    async def test_limit_is_409(self, test_db, client):
        for _ in range(MADE_COCKPIT_MAX):
            assert await MadeCockpitRepository.create(COCKPIT, MADE_COCKPIT_MAX) is not None
        async with client:
            resp = await client.post("/api/cockpits/made", json=COCKPIT)
            assert resp.status_code == 409
