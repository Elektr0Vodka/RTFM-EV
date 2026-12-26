"""The optional importer for spam wave history from a spam site (plan 49 phase 3).

Off until switched on, plain data only, and a download that says nothing about
the install. All data here is made up.
"""

import json
import socket
import time
from types import SimpleNamespace

import httpx
import pytest

from app.event_sources import sources, spam_site
from app.outbound_guard import LanDataRefused, handling_lan_data, reset_refusals
from app.repository.event_marks import EventMarkRepository
from app.repository.event_sources import EventSourceRepository
from app.services import event_collector as event_collector_module
from app.services import spam_site_fetch, url_safety
from app.services.event_collector import event_collector

URL = "/api/event-marks"
SOURCE = f"{URL}/sources/spam_site"
SITE = "https://site.example/data/data.json"
DAY = 86_400
# 2026-06-05 00:00 UTC.
JUNE_5 = 1_780_617_600
NOW = int(time.time())

ADDRESSES = {
    "site.example": "93.184.216.34",
    "other.example": "93.184.216.35",
    "rebound.example": "192.168.1.5",
    "127.0.0.1": "127.0.0.1",
    "192.168.1.5": "192.168.1.5",
    "nas.lan": "192.168.1.6",
    "169.254.169.254": "169.254.169.254",
}


def day(d: str, **counts) -> dict:
    return {
        "d": d,
        "src": "main",
        "f1": 0,
        "f1s": 0,
        "echo": 0,
        "random": 0,
        "chatter": 0,
        "personas": 0,
        "dm2": 0,
        "req": 0,
        "adv": 0,
        **counts,
    }


ROWS = [
    day("2026-06-05", f1=900, f1s=3),
    day("2026-06-06", f1=600, f1s=2),
    day("2026-06-10", echo=4),
    day("2026-06-12", echo=40),
    day("2026-06-14", chatter=30, personas=6, random=4),
    day("2026-06-16", dm2=5000),
    day("2026-06-18", adv=200),
    day("2026-06-20", req=7000),
]


def data(rows=ROWS, **extra) -> str:
    return json.dumps({"core": {"timeline": rows, **extra}, "minutes": {"floodHours": []}})


@pytest.fixture(autouse=True)
def _quiet_network(monkeypatch):
    """No test reaches a real host; names resolve as listed above."""

    def lookup(host, port, *args, **kwargs):
        if host not in ADDRESSES:
            raise socket.gaierror(host)
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ADDRESSES[host], port))]

    monkeypatch.setattr(
        url_safety, "socket", SimpleNamespace(getaddrinfo=lookup, gaierror=socket.gaierror)
    )

    def refuse(request):
        raise AssertionError(f"unexpected request to {request.url}")

    monkeypatch.setattr(spam_site_fetch, "TRANSPORT", httpx.MockTransport(refuse))
    spam_site_fetch.forget()
    reset_refusals()
    yield
    spam_site_fetch.forget()
    reset_refusals()


def serve(monkeypatch, handler) -> list[httpx.Request]:
    seen: list[httpx.Request] = []

    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    monkeypatch.setattr(spam_site_fetch, "TRANSPORT", httpx.MockTransport(handle))
    return seen


def ok(rows=ROWS):
    return lambda _request: httpx.Response(200, content=data(rows).encode())


async def _events() -> list:
    page = await EventMarkRepository.list(limit=1000, oldest_first=True)
    return [e for e in page.items if e.source == "auto:spam_site"]


async def _on(url: str = SITE, *, now: int = NOW, **options):
    await event_collector.configure(
        "spam_site", enabled=True, url=url, lang=options.pop("lang", "en"), now=now, **options
    )


async def _listed(client) -> dict:
    rows = (await client.get(f"{URL}/sources")).json()
    return next(row for row in rows if row["id"] == "spam_site")


async def _error() -> str | None:
    return (await EventSourceRepository.get("spam_site")).last_error


class TestReading:
    def test_one_period_per_run_of_days_and_kind(self):
        found = spam_site.events(spam_site.read(data()), kinds=spam_site.KINDS, lang="en")
        assert [(e.kind, e.starts_at - JUNE_5, e.ends_at - JUNE_5) for e in found] == [
            ("packet_flood", 0, 2 * DAY),
            # Four copies on a day are not a wave.
            ("copies", 7 * DAY, 8 * DAY),
            ("chatter", 9 * DAY, 10 * DAY),
            ("direct_flood", 11 * DAY, 12 * DAY),
            ("new_nodes", 13 * DAY, 14 * DAY),
        ]
        assert {(e.category, e.subject_type, e.subject_key) for e in found} == {
            ("spam", "region", "nl")
        }
        assert found[0].ref == "packet_flood:2026-06-05"
        assert "5 " in found[0].note and "1500" in found[0].note

    def test_only_the_chosen_kinds_and_days(self):
        found = spam_site.events(
            spam_site.read(data()),
            kinds=["packet_flood", "new_nodes"],
            lang="en",
            from_day="2026-06-06",
        )
        # A period that reaches the chosen day is taken whole.
        assert [(e.kind, e.starts_at - JUNE_5) for e in found] == [
            ("packet_flood", 0),
            ("new_nodes", 13 * DAY),
        ]

    def test_nothing_but_days_and_counts_is_taken(self):
        rows = [day("2026-06-05", echo=40, name="<b>Somebody</b>", text="a message")]
        found = spam_site.events(
            spam_site.read(data(rows, topSenders=["Somebody"])), kinds=spam_site.KINDS, lang="en"
        )
        text = f"{found[0].title} {found[0].note}"
        assert "Somebody" not in text and "a message" not in text

    @pytest.mark.parametrize(
        "content",
        [
            "not json",
            "[1]",
            '{"core": {}}',
            '{"core": {"timeline": "x"}}',
            data([{"d": "yesterday", "echo": 1}]),
            data([day("2026-06-05", echo="40")]),
            data([day("2026-06-05", echo=-1)]),
            data([day("2026-06-05", echo=10**12)]),
            data([day("9999-12-31", echo=40)]),
            data([day("2026-06-05")] * 5001),
            "[" * 200_000,
            data() + " " * spam_site.MAX_BYTES,
        ],
        ids=lambda value: value[:40],
    )
    def test_anything_else_is_refused_whole(self, content):
        with pytest.raises(spam_site.SpamSiteError):
            spam_site.read(content)


class TestSwitch:
    async def test_off_and_without_an_address_on_a_fresh_install(self, test_db, client):
        row = await _listed(client)
        assert (row["enabled"], row["events"]) == (False, 0)
        assert row["site"] == {"url": "", "kinds": list(spam_site.KINDS), "from_day": None}

    async def test_nothing_is_fetched_while_it_is_off(self, test_db, client, monkeypatch):
        requests = serve(monkeypatch, ok())
        response = await client.put(SOURCE, json={"url": SITE})
        assert response.status_code == 200
        await event_collector.run_once(now=NOW + 2 * DAY)
        response = await client.post(f"{SOURCE}/preview", json={})
        assert response.json() == {"count": 0, "items": []}
        assert (requests, await _events()) == ([], [])

    async def test_it_needs_an_address_to_be_switched_on(self, test_db, client):
        response = await client.put(SOURCE, json={"enabled": True})
        assert response.status_code == 422
        assert (await _listed(client))["enabled"] is False

    @pytest.mark.parametrize(
        "url",
        [
            "ftp://site.example/data.json",
            "https://",
            "https://user:pass@site.example/data.json",
            "https://site.example/" + "a" * 3000,
            "file:///etc/passwd",
        ],
        ids=lambda value: value[:30],
    )
    async def test_an_address_that_cannot_be_fetched_is_refused(self, test_db, client, url):
        response = await client.put(SOURCE, json={"url": url})
        assert response.status_code == 422

    async def test_switching_on_adds_the_events_and_off_removes_none(
        self, test_db, client, monkeypatch
    ):
        serve(monkeypatch, ok())
        body = {"enabled": True, "url": SITE, "lang": "nl", "from_day": ""}
        response = await client.put(SOURCE, json=body)
        assert response.json()["last_error"] is None
        assert response.json()["site"]["from_day"] is None
        assert response.json()["events"] == 5
        events = await _events()
        assert events[0].title.startswith("Piek in pakketten")
        assert (events[0].subject_type, events[0].subject_key, events[0].kind) == (
            "region",
            "nl",
            "packet_flood",
        )
        await client.put(SOURCE, json={"enabled": False})
        assert len(await _events()) == 5

    async def test_the_request_says_nothing_about_the_install(self, test_db, monkeypatch):
        requests = serve(monkeypatch, ok())
        await _on()
        (request,) = requests
        assert (request.method, request.content) == ("GET", b"")
        assert str(request.url) == "https://93.184.216.34/data/data.json"
        assert dict(request.headers) == {
            "host": "site.example",
            "user-agent": "RTFM-EV",
            "accept": "application/json",
            "accept-encoding": "identity",
            "connection": "keep-alive",
        }

    async def test_it_is_fetched_once_a_day(self, test_db, monkeypatch):
        requests = serve(monkeypatch, ok())
        await _on()
        await event_collector.run_once(now=NOW + 3600)
        assert len(requests) == 1
        spam_site_fetch.forget()
        await event_collector.run_once(now=NOW + DAY + 60)
        assert len(requests) == 2
        assert len(await _events()) == 5

    async def test_changes_close_together_do_not_fetch_again(self, test_db, monkeypatch):
        requests = serve(monkeypatch, ok())
        await _on()
        await event_collector.configure("spam_site", kinds=["packet_flood"], now=NOW + 1)
        await event_collector.configure("spam_site", enabled=False, now=NOW + 2)
        await event_collector.configure("spam_site", enabled=True, now=NOW + 3)
        assert len(requests) == 1

    async def test_a_deleted_event_stays_deleted_and_an_edited_one_keeps_its_title(
        self, test_db, client, monkeypatch
    ):
        serve(monkeypatch, ok())
        await _on()
        first, second = (await _events())[:2]
        await client.delete(f"{URL}/{first.id}")
        await client.patch(f"{URL}/{second.id}", json={"title": "Mine"})
        spam_site_fetch.forget()
        await event_collector.run_once(now=NOW + DAY + 60)
        events = await _events()
        assert len(events) == 4
        assert events[0].title == "Mine"

    async def test_the_last_period_grows_with_the_data(self, test_db, monkeypatch):
        rows = [day("2026-06-05", echo=40)]
        serve(monkeypatch, ok(rows))
        await _on()
        spam_site_fetch.forget()
        serve(monkeypatch, ok([*rows, day("2026-06-06", echo=40)]))
        await event_collector.run_once(now=NOW + DAY + 60)
        (event,) = await _events()
        assert (event.starts_at, event.ends_at) == (JUNE_5, JUNE_5 + 2 * DAY)

    async def test_the_daily_limit_holds(self, test_db, client, monkeypatch):
        monkeypatch.setattr(event_collector_module, "DAY_CAP", 1)
        serve(monkeypatch, ok([day("2026-06-05", echo=40, adv=50)]))
        await _on()
        assert len(await _events()) == 1
        assert (await _listed(client))["capped"] is True


class TestFailures:
    @pytest.mark.parametrize(
        "handler",
        [
            lambda _r: httpx.Response(500),
            lambda _r: httpx.Response(200, content=b"<html>"),
            lambda _r: httpx.Response(200, content=b" " * (spam_site.MAX_BYTES + 1)),
            lambda _r: httpx.Response(200, headers={"content-encoding": "gzip"}, content=b"x"),
        ],
        ids=["status", "not_data", "too_large", "compressed"],
    )
    async def test_a_failure_shows_on_the_source_and_keeps_the_events(
        self, test_db, client, monkeypatch, handler
    ):
        serve(monkeypatch, ok())
        await _on()
        spam_site_fetch.forget()
        serve(monkeypatch, handler)
        await event_collector.run_once(now=NOW + DAY + 60)
        row = await _listed(client)
        assert row["last_error"] and row["enabled"]
        assert len(await _events()) == 5

    async def test_a_timeout_shows_without_the_address(self, test_db, monkeypatch, caplog):
        def slow(request):
            raise httpx.ReadTimeout("timed out", request=request)

        serve(monkeypatch, slow)
        await _on(SITE + "?token=secret")
        assert await _error()
        assert "secret" not in await _error() and "secret" not in caplog.text


class TestWhereItMayGo:
    async def test_a_redirect_on_the_same_host_is_followed(self, test_db, monkeypatch):
        def moved(request):
            if request.url.path == "/data/data.json":
                return httpx.Response(302, headers={"location": "/new.json"})
            return httpx.Response(200, content=data().encode())

        requests = serve(monkeypatch, moved)
        await _on("http://site.example/data/data.json")
        assert [r.url.path for r in requests] == ["/data/data.json", "/new.json"]
        assert await _error() is None

    @pytest.mark.parametrize(
        "target",
        [
            "https://other.example/data.json",
            "http://127.0.0.1/data.json",
            "http://169.254.169.254/latest",
            "https://site.example:8443/data.json",
            "http://site.example/data.json",
        ],
    )
    async def test_a_redirect_elsewhere_is_refused(self, test_db, monkeypatch, target):
        requests = serve(monkeypatch, lambda _r: httpx.Response(302, headers={"location": target}))
        await _on()
        assert len(requests) == 1
        assert await _error()

    async def test_a_public_name_that_points_inside_is_refused(self, test_db, monkeypatch):
        requests = serve(monkeypatch, ok())
        await _on("https://rebound.example/data.json")
        assert requests == []
        assert await _error()

    @pytest.mark.parametrize("host", ["127.0.0.1", "192.168.1.5", "nas.lan"])
    async def test_an_address_of_the_own_network_the_user_typed_works(
        self, test_db, monkeypatch, host
    ):
        serve(monkeypatch, ok())
        await _on(f"http://{host}/data/data.json")
        assert await _error() is None
        assert len(await _events()) == 5

    async def test_a_link_local_address_is_refused_also_when_typed(self, test_db, monkeypatch):
        requests = serve(monkeypatch, ok())
        await _on("http://169.254.169.254/latest")
        assert requests == []
        assert await _error()

    async def test_nothing_is_fetched_while_lan_observer_data_is_handled(self, monkeypatch):
        requests = serve(monkeypatch, ok())
        with pytest.raises(LanDataRefused), handling_lan_data():
            await spam_site_fetch.fetch(SITE)
        assert requests == []


class TestFileImport:
    async def test_a_chosen_file_is_imported_without_any_request(self, test_db, client):
        response = await client.post(f"{SOURCE}/import", json={"content": data(), "lang": "de"})
        assert response.json() == {"added": 5, "updated": 0, "unchanged": 0, "refused": 0}
        assert (await _events())[0].title.startswith("Paketspitze")
        assert (await _listed(client))["enabled"] is False
        response = await client.post(f"{SOURCE}/import", json={"content": data(), "lang": "de"})
        assert response.json() == {"added": 0, "updated": 0, "unchanged": 5, "refused": 0}

    async def test_the_choice_of_kinds_and_days_counts(self, test_db, client):
        response = await client.post(
            f"{SOURCE}/import",
            json={"content": data(), "kinds": ["copies"], "from_day": "2026-06-01"},
        )
        assert response.json()["added"] == 1

    @pytest.mark.parametrize("content", ["nonsense", " " * (spam_site.MAX_BYTES + 1)])
    async def test_a_file_that_is_not_the_data_is_refused(self, test_db, client, content):
        response = await client.post(f"{SOURCE}/import", json={"content": content})
        assert response.status_code == 422
        # The answer says why without sending the file back.
        assert len(response.text) < 500
        assert await _events() == []

    async def test_a_deleted_wave_stays_deleted_when_its_start_moves(self, test_db, client):
        route = f"{SOURCE}/import"
        await client.post(route, json={"content": data([day("2026-06-06", echo=40)])})
        (event,) = await _events()
        await client.delete(f"{URL}/{event.id}")
        longer = data([day("2026-06-05", echo=40), day("2026-06-06", echo=40)])
        response = await client.post(route, json={"content": longer})
        assert response.json()["added"] == 0
        assert await _events() == []

    async def test_a_deleted_wave_stays_deleted_when_the_first_day_is_withdrawn(
        self, test_db, client, monkeypatch
    ):
        serve(monkeypatch, ok([day("2026-06-05", echo=40), day("2026-06-06", echo=40)]))
        await _on()
        (event,) = await _events()
        await client.delete(f"{URL}/{event.id}")
        await client.put(SOURCE, json={"enabled": False})
        spam_site_fetch.forget()
        serve(monkeypatch, ok([day("2026-06-06", echo=40)]))
        await _on(now=NOW + DAY)
        assert await _events() == []

    async def test_a_wave_whose_start_moves_stays_one_event(self, test_db, client):
        route = f"{SOURCE}/import"
        await client.post(route, json={"content": data([day("2026-06-06", echo=40)])})
        longer = data([day("2026-06-05", echo=40), day("2026-06-06", echo=40)])
        await client.post(route, json={"content": longer})
        (event,) = await _events()
        assert (event.starts_at, event.ends_at) == (JUNE_5, JUNE_5 + 2 * DAY)

    async def test_imported_events_survive_export_and_import(self, test_db, client):
        await client.post(f"{SOURCE}/import", json={"content": data()})
        exported = (await client.get(f"{URL}/export", params={"format": "json"})).text
        response = await client.post(f"{URL}/import", json={"format": "json", "content": exported})
        assert (response.json()["skipped"], response.json()["errors"]) == (5, [])


def test_the_importer_is_a_source_of_its_own():
    source = sources.SOURCES["spam_site"]
    assert (source.every, source.imports) == (DAY, True)
