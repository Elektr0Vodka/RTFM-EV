"""MeshDeck column set: validation, repository round trip, router."""

import pytest
from pydantic import ValidationError

from app.models import MESHDECK_MAX_COLUMNS, MeshDeckColumn, MeshDeckState
from app.repository import meshdeck as meshdeck_repo
from app.repository.meshdeck import MeshDeckRepository

CHAN_KEY = "ab" * 16
PUB_KEY = "CD" * 32


def _channel(column_id: str = "c1", **extra) -> dict:
    return {"id": column_id, "kind": "channel", "key": CHAN_KEY, **extra}


class TestValidation:
    def test_channel_key_is_uppercased_and_keyword_dropped(self):
        column = MeshDeckColumn.model_validate(_channel(keyword="ignored"))
        assert column.key == CHAN_KEY.upper()
        assert column.keyword is None
        assert column.filter.sender == ""
        assert column.filter.hide == []

    def test_contact_key_is_lowercased(self):
        column = MeshDeckColumn.model_validate({"id": "d", "kind": "contact", "key": PUB_KEY})
        assert column.key == PUB_KEY.lower()

    def test_keyword_is_trimmed_and_channel_scope_optional(self):
        whole = MeshDeckColumn.model_validate({"id": "k", "kind": "keyword", "keyword": "  rtfm "})
        assert whole.keyword == "rtfm"
        assert whole.key is None
        scoped = MeshDeckColumn.model_validate(
            {"id": "k", "kind": "keyword", "keyword": "x", "key": CHAN_KEY}
        )
        assert scoped.key == CHAN_KEY.upper()

    @pytest.mark.parametrize(
        "payload",
        [
            {"id": "a", "kind": "channel"},
            {"id": "a", "kind": "channel", "key": "zz" * 16},
            {"id": "a", "kind": "channel", "key": PUB_KEY},
            {"id": "a", "kind": "contact", "key": CHAN_KEY},
            {"id": "a", "kind": "keyword", "keyword": "   "},
            {"id": "a", "kind": "keyword", "keyword": "x", "key": "abc"},
            {"id": "a", "kind": "keyword", "keyword": "x" * 101},
            {"id": "a b", "kind": "keyword", "keyword": "x"},
            {"id": "a", "kind": "dm", "key": PUB_KEY},
            {"id": "a", "kind": "keyword", "keyword": "x", "filter": {"hide": ["everything"]}},
            {"id": "a", "kind": "keyword", "keyword": "x", "filter": {"sender": "s" * 65}},
        ],
    )
    def test_rejects_bad_columns(self, payload):
        with pytest.raises(ValidationError):
            MeshDeckColumn.model_validate(payload)

    def test_sort_defaults_to_newest_and_rejects_unknown(self):
        assert MeshDeckColumn.model_validate(_channel()).sort == "newest"
        assert MeshDeckColumn.model_validate(_channel(sort="hops")).sort == "hops"
        with pytest.raises(ValidationError):
            MeshDeckColumn.model_validate(_channel(sort="random"))

    def test_filter_sender_trimmed_and_hide_deduped(self):
        column = MeshDeckColumn.model_validate(
            _channel(filter={"sender": "  Bob ", "hide": ["spam", "bots", "spam"]})
        )
        assert column.filter.sender == "Bob"
        assert column.filter.hide == ["spam", "bots"]

    def test_state_rejects_duplicate_ids_and_too_many_columns(self):
        with pytest.raises(ValidationError):
            MeshDeckState.model_validate({"columns": [_channel("x"), _channel("x")]})
        too_many = [_channel(f"c{i}") for i in range(MESHDECK_MAX_COLUMNS + 1)]
        with pytest.raises(ValidationError):
            MeshDeckState.model_validate({"columns": too_many})


class TestRepository:
    @pytest.mark.asyncio
    async def test_empty_then_round_trip_in_order(self, test_db):
        assert await MeshDeckRepository.get() == []
        columns = MeshDeckState.model_validate(
            {
                "columns": [
                    {"id": "k", "kind": "keyword", "keyword": "rtfm"},
                    _channel("c", filter={"hide": ["spam"]}, sort="oldest"),
                ]
            }
        ).columns
        await MeshDeckRepository.set(columns)
        stored = await MeshDeckRepository.get()
        assert [c.id for c in stored] == ["k", "c"]
        assert stored[1].filter.hide == ["spam"]
        assert stored[1].sort == "oldest"
        assert stored[0].sort == "newest"

    @pytest.mark.asyncio
    async def test_invalid_stored_value_reads_as_empty(self, test_db):
        conn_db = meshdeck_repo.db  # the fixture's in-memory database
        async with conn_db.tx() as conn:
            await conn.execute("UPDATE app_settings SET meshdeck_columns = 'not json' WHERE id = 1")
        assert await MeshDeckRepository.get() == []
        async with conn_db.tx() as conn:
            await conn.execute(
                'UPDATE app_settings SET meshdeck_columns = \'[{"id": "x"}]\' WHERE id = 1'
            )
        assert await MeshDeckRepository.get() == []


class TestRouter:
    @pytest.mark.asyncio
    async def test_get_put_get(self, test_db, client):
        async with client:
            resp = await client.get("/api/meshdeck")
            assert resp.status_code == 200
            assert resp.json() == {"columns": []}

            body = {
                "columns": [
                    _channel("c1"),
                    {"id": "d1", "kind": "contact", "key": PUB_KEY},
                    {"id": "k1", "kind": "keyword", "keyword": "cornmeister.nl"},
                ]
            }
            resp = await client.put("/api/meshdeck", json=body)
            assert resp.status_code == 200
            saved = resp.json()["columns"]
            assert [c["id"] for c in saved] == ["c1", "d1", "k1"]
            assert saved[0]["key"] == CHAN_KEY.upper()
            assert saved[1]["key"] == PUB_KEY.lower()

            resp = await client.get("/api/meshdeck")
            assert resp.json()["columns"] == saved

    @pytest.mark.asyncio
    async def test_put_rejects_invalid_and_keeps_stored(self, test_db, client):
        async with client:
            await client.put("/api/meshdeck", json={"columns": [_channel("c1")]})
            resp = await client.put(
                "/api/meshdeck", json={"columns": [{"id": "x", "kind": "channel"}]}
            )
            assert resp.status_code == 422
            resp = await client.get("/api/meshdeck")
            assert [c["id"] for c in resp.json()["columns"]] == ["c1"]
