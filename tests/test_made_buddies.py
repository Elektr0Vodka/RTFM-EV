"""Tests for buddies made in the character editor: models, repository and /api/buddies/made."""

import base64
import json

import pytest
from pydantic import ValidationError

from app.models import MADE_BUDDY_CODE_MAX, MADE_BUDDY_MAX, MADE_BUDDY_NAME_MAX, MadeBuddyWrite
from app.repository.made_buddies import MadeBuddyRepository


def _code(payload: object) -> str:
    raw = json.dumps(payload, separators=(",", ":")).encode()
    return "ev1." + base64.urlsafe_b64encode(raw).decode().rstrip("=")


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

    @pytest.mark.parametrize(
        "payload",
        [
            [1, 2],
            {"n": "No base"},
            {"b": "Richard"},
            {"b": "richard", "x": 1},
            {"b": "richard", "n": "N" * 25},
            {"b": "richard", "p": "$$$$"},
            {"b": "richard", "w": "caf\u00e9"},
            {"b": "richard", "o": []},
            {"b": "richard", "o": {"top": {"nested": 1}}},
            {"b": "richard", "o": {"top": ["hoodie"]}},
            {"b": "richard", "o": {"top": True}},
            {"b": "richard", "o": {"top": 1.5}},
            {"b": "richard", "o": {"topColour": 0x1000000}},
            {"b": "richard", "o": {"topColour": -1}},
            {"b": "richard", "o": {"chestText": "x" * 17}},
            {"b": "richard", "o": {"chestText": "line\nbreak"}},
            {"b": "richard", "o": {"bad key": "x"}},
            {"b": "richard", "o": {f"k{'a' * i}": "x" for i in range(41)}},
        ],
    )
    def test_rejects_a_code_that_holds_more_than_typed_values(self, payload):
        with pytest.raises(ValidationError):
            MadeBuddyWrite(name="x", code=_code(payload))

    def test_rejects_a_code_that_is_not_json(self):
        with pytest.raises(ValidationError):
            MadeBuddyWrite(name="x", code="ev1.bm90IGpzb24")

    def test_accepts_a_full_code(self):
        code = _code(
            {
                "b": "sarkasper",
                "n": "Kas 2",
                "o": {"topColour": 0x336699, "chestText": "</>", "headwear": "cap-forward"},
                "p": ">",
                "w": "AGAIN?",
            }
        )
        assert MadeBuddyWrite(name="Kas 2", code=code).code == code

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
    async def test_an_option_the_server_does_not_know_is_kept_as_it_is(self, test_db, client):
        # The server checks types and sizes only; which options exist is the frontend's
        # knowledge, so a newer editor's option is stored and returned unchanged.
        code = _code({"b": "richard", "n": "Cape", "o": {"cape": "red", "top": "armour"}})
        async with client:
            resp = await client.post("/api/buddies/made", json={"name": "Cape", "code": code})
            assert resp.status_code == 200
            resp = await client.get("/api/buddies/made")
            assert [b["code"] for b in resp.json()] == [code]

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
