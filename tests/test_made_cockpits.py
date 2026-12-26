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

    def test_deep_nesting_is_not_json_not_a_crash(self):
        with pytest.raises(CockpitError) as refused:
            parse_cockpit(b"[" * 4000 + b"]" * 4000)
        assert refused.value.code in {"not-json", "not-a-cockpit"}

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
        second = await MadeCockpitRepository.create({**COCKPIT, "name": "Hauler"}, 40)
        assert first and second and first.id != second.id
        assert [c.cockpit["name"] for c in await MadeCockpitRepository.list()] == [
            "Night shift",
            "Hauler",
        ]
        updated = await MadeCockpitRepository.update(first.id, {**COCKPIT, "name": "Day shift"})
        assert updated and updated.cockpit["name"] == "Day shift"
        fetched = await MadeCockpitRepository.get(first.id)
        assert fetched and fetched.cockpit["name"] == "Day shift"
        assert await MadeCockpitRepository.update("nope", COCKPIT) is None
        assert await MadeCockpitRepository.delete(first.id) is True
        assert await MadeCockpitRepository.delete(first.id) is False
        assert [c.cockpit["name"] for c in await MadeCockpitRepository.list()] == ["Hauler"]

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
        listed = await MadeCockpitRepository.list()
        assert kept is not None
        assert sorted(c.id for c in listed) == sorted([kept.id, "extra"])
        # What it does not know is not passed on.
        extra = next(c for c in listed if c.id == "extra")
        assert extra.cockpit == {**COCKPIT, "name": "Extra"}
        assert await MadeCockpitRepository.get("markup") is None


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

            resp = await client.put(
                f"/api/cockpits/made/{made['id']}", json={**COCKPIT, "name": "Day shift"}
            )
            assert resp.status_code == 200
            assert resp.json()["cockpit"]["name"] == "Day shift"

            resp = await client.get("/api/cockpits/made")
            assert [c["cockpit"]["name"] for c in resp.json()] == ["Day shift"]

            resp = await client.delete(f"/api/cockpits/made/{made['id']}")
            assert resp.json() == {"deleted": True}
            assert (await client.delete(f"/api/cockpits/made/{made['id']}")).status_code == 404
            resp = await client.put(f"/api/cockpits/made/{made['id']}", json=COCKPIT)
            assert resp.status_code == 404

    @pytest.mark.asyncio
    async def test_a_file_that_is_refused_is_422_and_stores_nothing(self, test_db, client):
        async with client:
            for example in FIXTURES["refused"]:
                if example["code"] == "too-large":
                    continue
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
    async def test_limit_is_409(self, test_db, client):
        for _ in range(MADE_COCKPIT_MAX):
            assert await MadeCockpitRepository.create(COCKPIT, MADE_COCKPIT_MAX) is not None
        async with client:
            resp = await client.post("/api/cockpits/made", json=COCKPIT)
            assert resp.status_code == 409
