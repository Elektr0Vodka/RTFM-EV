"""CPU-bound map and analysis handlers run their pure work in a worker thread.

Each test feeds the handler a seeded synthetic data set through stubbed
repositories, then checks two things: the pure part went through
``asyncio.to_thread``, and the response is exactly what the same inputs gave
when the work ran inline on the event loop (the reference below repeats the
pre-change code).
"""

import asyncio
import random

import pytest

from app.models import Message
from app.repository.link_edges import WindowEdge
from app.routers import packets as packets_router
from app.routers import partial_resolution as pr_router
from app.services import shared_locations
from app.services.advert_links import (
    AdvertPathRow,
    LocatedNode,
    haversine_km,
    resolve_advert_edges,
)
from app.services.partial_resolution import Candidate, compute_preview


def _dataset(seed: int = 11):
    rnd = random.Random(seed)

    def pk() -> str:
        return "".join(rnd.choice("0123456789abcdef") for _ in range(64))

    # Few distinct 1-byte prefixes so hops are ambiguous and the nearest-node
    # rule decides.
    located = [
        LocatedNode(pk(), 51 + rnd.random() * 2, 4 + rnd.random() * 2, "external")
        for _ in range(400)
    ]
    rows = []
    for i in range(300):
        width = rnd.choice([1, 1, 2, 3])
        n_hops = rnd.randint(0, 5)
        hops = "".join(rnd.choice(located).pubkey[: width * 2] for _ in range(n_hops))
        rows.append(
            AdvertPathRow(
                public_key=rnd.choice(located).pubkey,
                path_hex=hops,
                hop_width=width if hops else None,
                min_path_len=n_hops,
                first_seen=1_700_000_000 + i,
            )
        )
    return located, rows


class _ThreadSpy:
    def __init__(self, monkeypatch, module):
        self.calls: list[str] = []
        real = asyncio.to_thread

        async def spy(func, /, *args, **kwargs):
            self.calls.append(func.__name__)
            return await real(func, *args, **kwargs)

        monkeypatch.setattr(module.asyncio, "to_thread", spy)


def _no_radio(monkeypatch):
    monkeypatch.setattr(packets_router, "_self_located_node", lambda: None)


@pytest.mark.asyncio
async def test_advert_links_offloaded_and_unchanged(monkeypatch):
    located, rows = _dataset()
    confirmed = {located[0].pubkey[:2]: located[0].pubkey}

    async def recent_events(**_k):
        return rows

    async def located_nodes(**_k):
        return located

    class _Res:
        def __init__(self, prefix, pubkey):
            self.prefix_hex, self.resolved_pubkey = prefix, pubkey

    async def list_all():
        return [_Res(p, k) for p, k in confirmed.items()]

    monkeypatch.setattr(
        packets_router.AdvertLinksRepository, "recent_events", staticmethod(recent_events)
    )
    monkeypatch.setattr(
        packets_router.AdvertLinksRepository, "located_nodes", staticmethod(located_nodes)
    )
    monkeypatch.setattr(packets_router.PartialResolutionRepository, "list_all", list_all)
    _no_radio(monkeypatch)
    spy = _ThreadSpy(monkeypatch, packets_router)

    for max_km in (None, 40.0):
        got = await packets_router.get_advert_links(
            limit=5000, heard_only=False, max_km=max_km, since=None, until=None
        )
        # Reference: the pre-change inline code.
        node_by_pk = {n.pubkey: n for n in located}
        edges = resolve_advert_edges(rows, located, None, confirmed=confirmed, max_edge_km=max_km)
        want = [
            (
                (e.a_pubkey, node_by_pk[e.a_pubkey].lat, node_by_pk[e.a_pubkey].lon),
                (e.b_pubkey, node_by_pk[e.b_pubkey].lat, node_by_pk[e.b_pubkey].lon),
                e.hop_width,
                e.count,
                e.last_seen,
                e.ambiguous,
            )
            for e in edges
        ]
        assert want, "data set must produce edges"
        assert [
            ((g.a.pubkey, g.a.lat, g.a.lon), (g.b.pubkey, g.b.lat, g.b.lon))
            + (g.hop_width, g.count, g.last_seen, g.ambiguous)
            for g in got
        ] == want
    assert spy.calls == ["_build_advert_links", "_build_advert_links"]


@pytest.mark.asyncio
async def test_traffic_links_offloaded_and_unchanged(monkeypatch):
    located, _rows = _dataset()
    rnd = random.Random(3)
    unlocated = "ff" * 32
    window = []
    for _ in range(200):
        keys = [n.pubkey for n in located] + [unlocated]
        a, b = sorted((rnd.choice(located).pubkey, rnd.choice(keys)))
        window.append(
            WindowEdge(
                a_pubkey=a,
                b_pubkey=b,
                hop_width=rnd.choice([1, 2, 3]),
                count=rnd.randint(1, 9),
                first_seen=1,
                last_seen=2,
                confident=rnd.random() > 0.5,
            )
        )
    window.append(WindowEdge(unlocated, located[0].pubkey, 1, 1, 1, 2, True))

    async def window_edges(_since, _until):
        return window

    async def located_nodes(**_k):
        return located

    monkeypatch.setattr(
        packets_router.LinkEdgesRepository, "window_edges", staticmethod(window_edges)
    )
    monkeypatch.setattr(
        packets_router.AdvertLinksRepository, "located_nodes", staticmethod(located_nodes)
    )
    _no_radio(monkeypatch)
    spy = _ThreadSpy(monkeypatch, packets_router)

    by_pk = {n.pubkey: n for n in located}
    for max_km in (None, 60.0):
        got = await packets_router.get_traffic_links(
            since=None, until=None, heard_only=False, max_km=max_km
        )
        want = []
        for r in window:
            a, b = by_pk.get(r.a_pubkey), by_pk.get(r.b_pubkey)
            if a is None or b is None:
                continue
            if max_km is not None and haversine_km(a.lat, a.lon, b.lat, b.lon) > max_km:
                continue
            want.append((a.pubkey, b.pubkey, r.hop_width, r.count, not r.confident))
        assert want
        assert [(g.a.pubkey, g.b.pubkey, g.hop_width, g.count, g.ambiguous) for g in got] == want
    assert spy.calls == ["_build_traffic_links", "_build_traffic_links"]


@pytest.mark.asyncio
async def test_partial_resolution_preview_offloaded_and_unchanged(monkeypatch):
    located, rows = _dataset()
    external_ids = [(n.pubkey, f"n{i}", n.lat, n.lon) for i, n in enumerate(located[:250])]
    placeholders = [located[300].pubkey[:2], "zz"]

    async def all_identities():
        return external_ids

    async def prefix_only_keys():
        return placeholders

    async def full_key_identities():
        return [(located[10].pubkey, "x", None, None)]

    async def recent_events(**_k):
        return rows

    async def located_nodes(**_k):
        return located

    monkeypatch.setattr(pr_router.ExternalMapRepository, "all_identities", all_identities)
    monkeypatch.setattr(pr_router.ContactRepository, "prefix_only_keys", prefix_only_keys)
    monkeypatch.setattr(pr_router.ContactRepository, "full_key_identities", full_key_identities)
    monkeypatch.setattr(
        pr_router.AdvertLinksRepository, "recent_events", staticmethod(recent_events)
    )
    monkeypatch.setattr(
        pr_router.AdvertLinksRepository, "located_nodes", staticmethod(located_nodes)
    )
    spy = _ThreadSpy(monkeypatch, pr_router)

    got = await pr_router.preview()

    want = compute_preview(
        placeholder_prefixes=placeholders,
        path_rows=rows,
        located=located,
        external=[Candidate(pubkey=p, name=n, lat=la, lon=lo) for p, n, la, lo in external_ids],
        full_contact_pubkeys={located[10].pubkey},
    )
    assert want.resolutions
    assert got.unmatched == want.unmatched
    assert [
        (
            r.prefix_hex,
            r.seen_as,
            r.candidate_count,
            [(c.pubkey, c.confidence) for c in r.candidates],
        )
        for r in got.resolutions
    ] == [
        (
            r.prefix_hex,
            r.seen_as,
            r.candidate_count,
            [(c.pubkey, c.confidence) for c in r.candidates],
        )
        for r in want.resolutions
    ]
    assert spy.calls == ["compute_preview"]


@pytest.mark.asyncio
async def test_shared_locations_offloaded_and_unchanged(monkeypatch):
    texts = [
        "Alice: m:52.090700,5.121400|Dom|poi",
        "Bob: at 31U FT 45332 73249",
        "Carol: 52.123456, 4.654321",
        "Dave: S:🚑:2:52.1,4.3:help",
        "Erin: nothing here 12.5, 3.5",
        "Alice: 51.000001, 4.000001",
    ]
    rows = [
        (
            Message(
                id=i,
                type="CHAN",
                conversation_key="ab" * 16,
                text=texts[i % len(texts)],
                received_at=1000 - i,
                sender_key=None,
            ),
            "#test",
        )
        for i in range(30)
    ]

    async def get_received_window(**k):
        return rows[: k["limit"]]

    class _Settings:
        pass

    async def settings_get():
        return _Settings()

    async def hidden_senders(_s):
        return [], []

    async def count_received_window(**_k):
        return 26

    monkeypatch.setattr(
        shared_locations.MessageRepository, "get_received_window", get_received_window
    )
    monkeypatch.setattr(
        shared_locations.MessageRepository, "count_received_window", count_received_window
    )
    monkeypatch.setattr(shared_locations.AppSettingsRepository, "get", settings_get)
    monkeypatch.setattr(shared_locations.bot_lists, "hidden_senders", hidden_senders)
    spy = _ThreadSpy(monkeypatch, shared_locations)

    for latest in (True, False):
        got = await shared_locations.collect_shared_locations(None, None, latest, scan_limit=25)
        # Reference: the pre-change inline loop.
        want = []
        seen: set[str] = set()
        for msg, name in rows[:25]:
            loc = shared_locations._to_shared_location(msg, name)
            if loc is None:
                continue
            if latest:
                ident = shared_locations.sender_identity(msg, loc.sender_name)
                if ident in seen:
                    continue
                seen.add(ident)
            want.append(loc)
        assert want
        assert got.locations == want
        assert got.scanned == 25 and got.truncated is True
    assert spy.calls == ["_collect", "_collect"]
