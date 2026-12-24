"""Tests for buddies made in the character editor: models, repository and /api/buddies/made."""

import pytest
from pydantic import ValidationError

from app.models import MADE_BUDDY_CODE_MAX, MADE_BUDDY_MAX, MADE_BUDDY_NAME_MAX, MadeBuddyWrite
from app.repository.made_buddies import MadeBuddyRepository

CODE = "ev1.eyJiIjoicmljaGFyZCIsIm4iOiJSaWNoYXJkIiwibyI6e319"


class TestValidation:
    def test_name_and_code_are_trimmed(self):
        body = MadeBuddyWrite(name="  Nachtuil \n", code=f"  {CODE}\n")
        assert body.name == "Nachtuil"
        assert body.code == CODE

    def test_name_loses_control_characters(self):
        assert MadeBuddyWrite(name="Na\x00cht\x07uil", code=CODE).name == "Nachtuil"

    @pytest.mark.parametrize("name", ["", "   ", "\x00", "x" * (MADE_BUDDY_NAME_MAX + 1)])
    def test_rejects_bad_names(self, name):
        with pytest.raises(ValidationError):
            MadeBuddyWrite(name=name, code=CODE)

    @pytest.mark.parametrize(
        "code",
        [
            "",
            "ev1.",
            "ev2.abc",
            "abc",
            "ev1.abc def",
            "ev1.<script>",
            "ev1.abc/../x",
            "ev1." + "A" * MADE_BUDDY_CODE_MAX,
        ],
    )
    def test_rejects_what_is_not_a_buddy_code(self, code):
        with pytest.raises(ValidationError):
            MadeBuddyWrite(name="X", code=code)

    def test_accepts_any_script_in_a_name(self):
        assert MadeBuddyWrite(name="Grüße 你好", code=CODE).name == "Grüße 你好"


class TestRepository:
    @pytest.mark.asyncio
    async def test_starts_empty(self, test_db):
        assert await MadeBuddyRepository.list() == []
        assert await MadeBuddyRepository.count() == 0
        assert await MadeBuddyRepository.get("nope") is None

    @pytest.mark.asyncio
    async def test_create_update_delete_round_trip(self, test_db):
        first = await MadeBuddyRepository.create("Nachtuil", CODE)
        second = await MadeBuddyRepository.create("Opa", CODE + "x")
        assert first.id != second.id
        assert [b.name for b in await MadeBuddyRepository.list()] == ["Nachtuil", "Opa"]
        assert await MadeBuddyRepository.count() == 2

        updated = await MadeBuddyRepository.update(first.id, "Uil", CODE + "y")
        assert updated is not None
        assert (updated.name, updated.code) == ("Uil", CODE + "y")
        fetched = await MadeBuddyRepository.get(first.id)
        assert fetched is not None
        assert fetched.name == "Uil"
        assert await MadeBuddyRepository.update("nope", "X", CODE) is None

        assert await MadeBuddyRepository.delete(first.id) is True
        assert await MadeBuddyRepository.delete(first.id) is False
        assert [b.name for b in await MadeBuddyRepository.list()] == ["Opa"]


class TestRouter:
    @pytest.mark.asyncio
    async def test_crud_flow(self, test_db, client):
        async with client:
            resp = await client.get("/api/buddies/made")
            assert resp.status_code == 200
            assert resp.json() == []

            resp = await client.post("/api/buddies/made", json={"name": " Nachtuil ", "code": CODE})
            assert resp.status_code == 200
            made = resp.json()
            assert made["name"] == "Nachtuil"
            assert made["code"] == CODE

            resp = await client.put(
                f"/api/buddies/made/{made['id']}", json={"name": "Uil", "code": CODE}
            )
            assert resp.status_code == 200
            assert resp.json()["name"] == "Uil"

            resp = await client.get("/api/buddies/made")
            assert [b["name"] for b in resp.json()] == ["Uil"]

            resp = await client.delete(f"/api/buddies/made/{made['id']}")
            assert resp.status_code == 200
            assert resp.json() == {"deleted": True}
            resp = await client.delete(f"/api/buddies/made/{made['id']}")
            assert resp.status_code == 404
            resp = await client.put(
                f"/api/buddies/made/{made['id']}", json={"name": "Uil", "code": CODE}
            )
            assert resp.status_code == 404

    @pytest.mark.asyncio
    async def test_bad_input_is_422_and_stores_nothing(self, test_db, client):
        async with client:
            for body in (
                {"name": "", "code": CODE},
                {"name": "X", "code": "not a code"},
                {"name": "X"},
                {"code": CODE},
            ):
                resp = await client.post("/api/buddies/made", json=body)
                assert resp.status_code == 422
            assert (await client.get("/api/buddies/made")).json() == []

    @pytest.mark.asyncio
    async def test_limit_is_409(self, test_db, client):
        for i in range(MADE_BUDDY_MAX):
            await MadeBuddyRepository.create(f"B{i}", CODE)
        async with client:
            resp = await client.post("/api/buddies/made", json={"name": "One more", "code": CODE})
            assert resp.status_code == 409
