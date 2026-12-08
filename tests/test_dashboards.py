"""Tests for dashboards: models, repository and the /api/dashboards router."""

import pytest
from pydantic import ValidationError

from app.models import (
    DASHBOARD_MAX_CARDS,
    DashboardCreate,
    DashboardDoc,
    DashboardUpdate,
)
from app.repository import dashboards as dashboards_repo
from app.repository.dashboards import DashboardRepository

EMPTY_DOC = {
    "format": "rtfm-ev-dashboard",
    "version": 1,
    "time_range": {"window": "1h", "start": None, "end": None},
    "cards": [],
}


def _card(card_id="c1", **kw):
    return {"id": card_id, "type": "core.note", "x": 0, "y": 0, "w": 4, "h": 3, "config": {}, **kw}


def _doc(cards):
    return {
        "format": "rtfm-ev-dashboard",
        "version": 1,
        "time_range": {"window": "1h"},
        "cards": cards,
    }


class TestValidation:
    def test_valid_doc_round_trips_and_ignores_extra_fields(self):
        doc = DashboardDoc.model_validate({**_doc([_card()]), "name": "x", "future": 1})
        assert doc.cards[0].type == "core.note"
        dumped = doc.model_dump()
        assert "future" not in dumped
        assert "name" not in dumped
        assert dumped["time_range"] == {"window": "1h", "start": None, "end": None}
        assert DashboardDoc.model_validate(dumped) == doc

    def test_unknown_card_type_is_accepted(self):
        doc = DashboardDoc.model_validate(_doc([_card(type="entity.gauge_v9", config={"a": 1})]))
        assert doc.cards[0].type == "entity.gauge_v9"
        assert doc.cards[0].config == {"a": 1}

    def test_card_at_right_edge_is_accepted(self):
        DashboardDoc.model_validate(_doc([_card(x=8, w=4, y=10000, h=40)]))

    @pytest.mark.parametrize(
        "bad",
        [
            _card(x=9, w=4),
            _card(x=-1),
            _card(w=0),
            _card(w=13),
            _card(h=0),
            _card(h=41),
            _card(y=-1),
            _card(y=10001),
            _card(card_id="a b"),
            _card(card_id=""),
            _card(card_id="x" * 41),
            _card(type="Core.note"),
            _card(type="nodot"),
            _card(config={"blob": "x" * 9000}),
            _card(config={"n": float("nan")}),
        ],
    )
    def test_rejects_bad_cards(self, bad):
        with pytest.raises(ValidationError):
            DashboardDoc.model_validate(_doc([bad]))

    def test_config_size_counts_utf8_bytes_of_compact_json(self):
        # 8192 bytes exactly: {"t":"..."} is 8 bytes of envelope plus the text.
        DashboardDoc.model_validate(_doc([_card(config={"t": "x" * 8184})]))
        with pytest.raises(ValidationError):
            DashboardDoc.model_validate(_doc([_card(config={"t": "x" * 8185})]))

    def test_rejects_duplicate_ids_and_too_many_cards(self):
        with pytest.raises(ValidationError):
            DashboardDoc.model_validate(_doc([_card("c1"), _card("c1", y=3)]))
        many = [_card(f"c{i}", y=i) for i in range(DASHBOARD_MAX_CARDS + 1)]
        with pytest.raises(ValidationError):
            DashboardDoc.model_validate(_doc(many))
        DashboardDoc.model_validate(_doc(many[:DASHBOARD_MAX_CARDS]))

    def test_newer_version_refused_with_message(self):
        with pytest.raises(ValidationError, match="newer version of RTFM-EV"):
            DashboardDoc.model_validate({**_doc([]), "version": 2})

    def test_version_below_one_refused(self):
        with pytest.raises(ValidationError):
            DashboardDoc.model_validate({**_doc([]), "version": 0})

    def test_wrong_format_refused(self):
        with pytest.raises(ValidationError):
            DashboardDoc.model_validate({**_doc([]), "format": "something-else"})

    def test_time_range_window_bounds_and_default(self):
        doc = DashboardDoc.model_validate({**_doc([]), "time_range": {}})
        assert doc.time_range.window == "1h"
        for window in ("", "x" * 33):
            with pytest.raises(ValidationError):
                DashboardDoc.model_validate({**_doc([]), "time_range": {"window": window}})

    def test_empty_doc(self):
        doc = DashboardDoc.empty()
        assert doc.format == "rtfm-ev-dashboard"
        assert doc.version == 1
        assert doc.time_range.window == "1h"
        assert doc.cards == []

    def test_name_trimmed_and_bounded(self):
        assert DashboardCreate.model_validate({"name": "  Shack  "}).name == "Shack"
        assert DashboardCreate.model_validate({"name": "x" * 60}).name == "x" * 60
        for bad in ("", "   ", "x" * 61):
            with pytest.raises(ValidationError):
                DashboardCreate.model_validate({"name": bad})
            with pytest.raises(ValidationError):
                DashboardUpdate.model_validate({"name": bad, "doc": _doc([])})

    def test_create_doc_is_optional(self):
        assert DashboardCreate.model_validate({"name": "A"}).doc is None
        assert DashboardCreate.model_validate({"name": "A", "doc": None}).doc is None


class TestRepository:
    @pytest.mark.asyncio
    async def test_builtin_listed_first_with_null_doc(self, test_db):
        summaries = await DashboardRepository.list()
        assert [(s.id, s.name, s.builtin, s.position) for s in summaries] == [
            ("my-node", "My Node", "my_node", 0)
        ]
        builtin = await DashboardRepository.get("my-node")
        assert builtin is not None
        assert builtin.doc is None
        assert await DashboardRepository.get("nope") is None
        assert await DashboardRepository.count() == 1

    @pytest.mark.asyncio
    async def test_create_update_get_round_trip(self, test_db):
        created = await DashboardRepository.create("Shack", DashboardDoc.empty())
        assert len(created.id) == 32
        assert created.builtin is None
        assert created.position == 1
        assert created.doc == DashboardDoc.empty()
        second = await DashboardRepository.create("Roof", DashboardDoc.empty())
        assert second.position == 2

        doc = DashboardDoc.model_validate(_doc([_card(config={"text": "hi"})]))
        updated = await DashboardRepository.update(created.id, "Shack 2", doc)
        assert updated is not None
        assert updated.name == "Shack 2"
        fetched = await DashboardRepository.get(created.id)
        assert fetched is not None
        assert fetched.doc == doc
        assert [s.id for s in await DashboardRepository.list()] == [
            "my-node",
            created.id,
            second.id,
        ]
        assert await DashboardRepository.update("nope", "X", doc) is None

        assert await DashboardRepository.delete(created.id) is True
        assert await DashboardRepository.get(created.id) is None
        assert await DashboardRepository.delete(created.id) is False

    @pytest.mark.asyncio
    async def test_update_builtin_keeps_name(self, test_db):
        doc = DashboardDoc.model_validate(_doc([_card()]))
        updated = await DashboardRepository.update("my-node", "Renamed", doc)
        assert updated is not None
        assert updated.name == "My Node"
        assert updated.doc == doc

    @pytest.mark.asyncio
    async def test_delete_never_removes_builtin(self, test_db):
        assert await DashboardRepository.delete("my-node") is False
        assert await DashboardRepository.get("my-node") is not None

    @pytest.mark.asyncio
    async def test_reset_sets_doc_null(self, test_db):
        doc = DashboardDoc.model_validate(_doc([_card()]))
        await DashboardRepository.update("my-node", "My Node", doc)
        reset = await DashboardRepository.reset("my-node")
        assert reset is not None
        assert reset.doc is None
        assert await DashboardRepository.reset("nope") is None

    @pytest.mark.asyncio
    async def test_invalid_stored_doc_reads_as_none(self, test_db):
        created = await DashboardRepository.create("Shack", DashboardDoc.empty())
        conn_db = dashboards_repo.db  # the fixture's in-memory database
        async with conn_db.tx() as conn:
            await conn.execute("UPDATE dashboards SET doc = 'not json' WHERE id = ?", (created.id,))
        fetched = await DashboardRepository.get(created.id)
        assert fetched is not None
        assert fetched.doc is None
        async with conn_db.tx() as conn:
            await conn.execute(
                "UPDATE dashboards SET doc = ? WHERE id = ?",
                ('{"format": "rtfm-ev-dashboard", "version": 99}', created.id),
            )
        fetched = await DashboardRepository.get(created.id)
        assert fetched is not None
        assert fetched.doc is None

    @pytest.mark.asyncio
    async def test_set_order_rewrites_positions(self, test_db):
        a = await DashboardRepository.create("A", DashboardDoc.empty())
        b = await DashboardRepository.create("B", DashboardDoc.empty())
        ordered = await DashboardRepository.set_order([b.id, "my-node", a.id])
        assert [(s.id, s.position) for s in ordered] == [(b.id, 0), ("my-node", 1), (a.id, 2)]
        assert [s.id for s in await DashboardRepository.list()] == [b.id, "my-node", a.id]


class TestRouter:
    @pytest.mark.asyncio
    async def test_crud_flow(self, test_db, client):
        async with client:
            resp = await client.post("/api/dashboards", json={"name": "Shack"})
            assert resp.status_code == 200
            created = resp.json()
            assert created["name"] == "Shack"
            assert created["builtin"] is None
            assert created["doc"] == EMPTY_DOC
            assert set(created) == {"id", "name", "position", "builtin", "updated_at", "doc"}
            dash_id = created["id"]

            resp = await client.get("/api/dashboards")
            assert resp.status_code == 200
            listed = resp.json()
            assert [d["id"] for d in listed] == ["my-node", dash_id]
            assert set(listed[0]) == {"id", "name", "position", "builtin", "updated_at"}
            assert listed[0]["builtin"] == "my_node"

            doc = _doc([_card(type="core.note", config={"text": "a\nb"})])
            resp = await client.put(f"/api/dashboards/{dash_id}", json={"name": "Shed", "doc": doc})
            assert resp.status_code == 200
            assert resp.json()["name"] == "Shed"

            resp = await client.get(f"/api/dashboards/{dash_id}")
            assert resp.status_code == 200
            assert resp.json()["doc"]["cards"] == [_card(type="core.note", config={"text": "a\nb"})]

            resp = await client.delete(f"/api/dashboards/{dash_id}")
            assert resp.status_code == 200
            assert resp.json() == {"deleted": True}
            resp = await client.get(f"/api/dashboards/{dash_id}")
            assert resp.status_code == 404

    @pytest.mark.asyncio
    async def test_create_with_imported_doc(self, test_db, client):
        async with client:
            doc = {**_doc([_card(type="entity.gauge_v9")]), "name": "Imported", "extra": 1}
            resp = await client.post("/api/dashboards", json={"name": "Imported", "doc": doc})
            assert resp.status_code == 200
            stored = resp.json()["doc"]
            assert stored["cards"][0]["type"] == "entity.gauge_v9"
            assert "extra" not in stored
            resp = await client.post("/api/dashboards", json={"name": "Blank", "doc": None})
            assert resp.json()["doc"] == EMPTY_DOC

    @pytest.mark.asyncio
    async def test_create_refuses_newer_version(self, test_db, client):
        async with client:
            resp = await client.post(
                "/api/dashboards", json={"name": "Future", "doc": {**_doc([]), "version": 2}}
            )
            assert resp.status_code == 422
            assert "newer version of RTFM-EV" in resp.text
            resp = await client.get("/api/dashboards")
            assert len(resp.json()) == 1

    @pytest.mark.asyncio
    async def test_unknown_ids_are_404(self, test_db, client):
        async with client:
            assert (await client.get("/api/dashboards/nope")).status_code == 404
            resp = await client.put("/api/dashboards/nope", json={"name": "X", "doc": _doc([])})
            assert resp.status_code == 404
            assert (await client.delete("/api/dashboards/nope")).status_code == 404
            assert (await client.post("/api/dashboards/nope/reset")).status_code == 404

    @pytest.mark.asyncio
    async def test_builtin_cannot_be_deleted_and_can_be_reset(self, test_db, client):
        async with client:
            resp = await client.delete("/api/dashboards/my-node")
            assert resp.status_code == 409
            resp = await client.put(
                "/api/dashboards/my-node", json={"name": "Mine", "doc": _doc([_card()])}
            )
            assert resp.status_code == 200
            assert resp.json()["name"] == "My Node"
            assert resp.json()["doc"]["cards"][0]["id"] == "c1"
            resp = await client.post("/api/dashboards/my-node/reset")
            assert resp.status_code == 200
            assert resp.json()["doc"] is None
            assert resp.json()["builtin"] == "my_node"
            resp = await client.get("/api/dashboards/my-node")
            assert resp.json()["doc"] is None

    @pytest.mark.asyncio
    async def test_reset_refused_for_user_dashboard(self, test_db, client):
        async with client:
            dash_id = (await client.post("/api/dashboards", json={"name": "A"})).json()["id"]
            resp = await client.post(f"/api/dashboards/{dash_id}/reset")
            assert resp.status_code == 409
            assert (await client.get(f"/api/dashboards/{dash_id}")).json()["doc"] == EMPTY_DOC

    @pytest.mark.asyncio
    async def test_order_requires_exact_id_set(self, test_db, client):
        async with client:
            a = (await client.post("/api/dashboards", json={"name": "A"})).json()["id"]
            b = (await client.post("/api/dashboards", json={"name": "B"})).json()["id"]
            for ids in (
                [a, b],
                [a, b, "my-node", "ghost"],
                [a, b, "nope"],
                [a, a, b, "my-node"],
                [],
            ):
                resp = await client.put("/api/dashboards/order", json={"ids": ids})
                assert resp.status_code == 422, ids
            resp = await client.put("/api/dashboards/order", json={"ids": [b, "my-node", a]})
            assert resp.status_code == 200
            assert [(d["id"], d["position"]) for d in resp.json()] == [
                (b, 0),
                ("my-node", 1),
                (a, 2),
            ]
            listed = (await client.get("/api/dashboards")).json()
            assert [d["id"] for d in listed] == [b, "my-node", a]

    @pytest.mark.asyncio
    async def test_create_refused_past_limit(self, test_db, client, monkeypatch):
        import app.routers.dashboards as dashboards_router

        monkeypatch.setattr(dashboards_router, "DASHBOARD_MAX", 2)
        async with client:
            assert (await client.post("/api/dashboards", json={"name": "A"})).status_code == 200
            resp = await client.post("/api/dashboards", json={"name": "B"})
            assert resp.status_code == 409
            assert len((await client.get("/api/dashboards")).json()) == 2

    @pytest.mark.asyncio
    async def test_put_invalid_doc_keeps_stored(self, test_db, client):
        async with client:
            dash_id = (await client.post("/api/dashboards", json={"name": "A"})).json()["id"]
            good = _doc([_card()])
            await client.put(f"/api/dashboards/{dash_id}", json={"name": "A", "doc": good})
            for bad in (
                _doc([_card(x=9, w=4)]),
                _doc([_card("c1"), _card("c1", y=5)]),
            ):
                resp = await client.put(
                    f"/api/dashboards/{dash_id}", json={"name": "B", "doc": bad}
                )
                assert resp.status_code == 422
            stored = (await client.get(f"/api/dashboards/{dash_id}")).json()
            assert stored["name"] == "A"
            assert stored["doc"]["cards"] == [_card()]
