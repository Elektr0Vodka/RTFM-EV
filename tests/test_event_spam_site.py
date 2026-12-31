"""The optional importer for spam wave history from a spam site (plan 49 phase 3).

Off until switched on, plain data only, and a download that says nothing about
the install. All data here is made up.
"""

import asyncio
import json
import socket
import ssl
import sys
import time
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest

from app import event_transfer
from app.event_sources import sources, spam_site
from app.outbound_guard import LanDataRefused, handling_lan_data, reset_refusals
from app.repository.event_marks import EventMarkRepository
from app.repository.event_sources import EventSourceRepository
from app.routers import event_marks as event_marks_router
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


def steps_in_spam_site(run) -> int:
    """How many lines of spam_site.py ``run`` executes, each pass of a loop anew.

    What the work costs, without a clock: a busy machine does not change it.
    """
    steps = 0

    def step(frame, event, arg):
        nonlocal steps
        steps += event == "line"
        return step

    def enter(frame, event, arg):
        return step if frame.f_code.co_filename == spam_site.__file__ else None

    before = sys.gettrace()
    sys.settrace(enter)
    try:
        run()
    finally:
        sys.settrace(before)
    return steps


def serve(monkeypatch, handler) -> list[httpx.Request]:
    seen: list[httpx.Request] = []

    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    monkeypatch.setattr(spam_site_fetch, "TRANSPORT", httpx.MockTransport(handle))
    return seen


def ok(rows=ROWS):
    return lambda _request: httpx.Response(200, content=data(rows).encode())


async def _import(client, content: str, **params):
    """Send a data file the way the app does: the file is the body."""
    return await client.post(
        f"{SOURCE}/import",
        content=content.encode(),
        headers={"content-type": "application/json"},
        params=params,
    )


def every_other_day(first: str = "2024-01-01", **counts) -> list[dict]:
    """Every second day from ``first`` up to today: the most waves a file can give."""
    start, today = date.fromisoformat(first), datetime.now(UTC).date()
    return [
        day((start + timedelta(days=n)).isoformat(), **counts)
        for n in range(0, (today - start).days + 1, 2)
    ]


def waves(content: str, **options):
    return spam_site.events(
        spam_site.read(content),
        kinds=options.pop("kinds", spam_site.KINDS),
        lang="en",
        periods=options.pop("periods", {}),
        **options,
    )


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
        found = waves(data())
        assert [(e.kind, e.starts_at - JUNE_5, e.ends_at - JUNE_5) for e in found] == [
            ("packet_flood", 0, 2 * DAY),
            # Four copies on a day are not a wave.
            ("copies", 7 * DAY, 8 * DAY),
            ("chatter", 9 * DAY, 10 * DAY),
            ("direct_flood", 11 * DAY, 12 * DAY),
            ("new_nodes", 13 * DAY, 14 * DAY),
        ]
        assert {(e.category, e.subject_type, e.subject_key) for e in found} == {
            ("spam_site", "region", "nl")
        }
        assert found[0].ref == "packet_flood:2026-06-05"
        assert "5 " in found[0].note and "1500" in found[0].note

    def test_only_the_chosen_kinds_and_days(self):
        found = waves(data(), kinds=["packet_flood", "new_nodes"], from_day="2026-06-06")
        # A period that reaches the chosen day is taken whole.
        assert [(e.kind, e.starts_at - JUNE_5) for e in found] == [
            ("packet_flood", 0),
            ("new_nodes", 13 * DAY),
        ]

    def test_nothing_but_days_and_counts_is_taken(self):
        rows = [day("2026-06-05", echo=40, name="<b>Somebody</b>", text="a message")]
        found = waves(data(rows, topSenders=["Somebody"]))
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
            data([day("2026-06-05", echo=6), day("2026-06-05", echo=6)]),
            data([day("2023-12-31", echo=40)]),
            "[" * 200_000,
            data() + " " * spam_site.MAX_BYTES,
        ],
        ids=lambda value: value[:40],
    )
    def test_anything_else_is_refused_whole(self, content):
        with pytest.raises(spam_site.SpamSiteError):
            spam_site.read(content)

    def test_tomorrow_is_still_a_day(self):
        tomorrow = (datetime.now(UTC).date() + timedelta(days=1)).isoformat()
        assert len(spam_site.read(data([day(tomorrow, echo=40)]))) == 1

    def test_the_day_after_tomorrow_is_refused(self):
        # Worked out here, not in the list above: that one is made when the file loads.
        later = (datetime.now(UTC).date() + timedelta(days=2)).isoformat()
        with pytest.raises(spam_site.SpamSiteError):
            spam_site.read(data([day(later, echo=40)]))

    def test_a_file_over_one_megabyte_is_refused(self):
        content = data(padding="x" * (1024 * 1024))
        with pytest.raises(spam_site.SpamSiteError) as refused:
            spam_site.read(content)
        assert (refused.value.code, refused.value.value) == ("too_large", 1)

    async def test_a_file_of_the_largest_size_holds_the_loop_only_briefly(self):
        # Many tiny objects: parsing them keeps the interpreter lock.
        head, tail = '{"core":{"timeline":[]},"pad":[', "]}"
        count = (spam_site.MAX_BYTES - len(head) - len(tail)) // 3
        content = head + ",".join(["[]"] * count) + tail
        assert spam_site.MAX_BYTES - 10 < len(content) <= spam_site.MAX_BYTES

        async def longest_stall() -> float:
            longest, done = 0.0, False

            async def tick():
                nonlocal longest
                last = time.perf_counter()
                while not done:
                    await asyncio.sleep(0.001)
                    now = time.perf_counter()
                    longest, last = max(longest, now - last), now

            ticker = asyncio.create_task(tick())
            await asyncio.sleep(0.01)
            await asyncio.to_thread(spam_site.read, content)
            done = True
            await ticker
            return longest

        # The best of three, so a busy test machine does not count.
        assert min([await longest_stall() for _ in range(3)]) < 0.25

    def test_a_file_of_the_largest_size_with_too_many_waves_is_refused_quickly(self):
        rows = every_other_day(f1s=1, dm2=1, echo=99, chatter=99, adv=99)
        content = data(rows, padding="x" * (spam_site.MAX_BYTES - len(data(rows)) - 100))
        assert spam_site.MAX_BYTES - 200 < len(content) <= spam_site.MAX_BYTES
        started = time.perf_counter()
        with pytest.raises(spam_site.SpamSiteError) as refused:
            waves(content)
        assert refused.value.code == "too_many_events"
        assert time.perf_counter() - started < 5

    def test_the_most_waves_that_are_taken_match_a_full_memory_in_one_pass(self):
        def steps(part: int) -> int:
            rows = every_other_day(echo=99)[: spam_site.MAX_EVENTS // part]
            size = spam_site.MAX_PERIODS // part
            periods = {f"chatter:{n}": [n, n + 1] for n in range(size)}
            periods |= {e.ref: [e.starts_at, e.ends_at] for e in waves(data(rows))}
            found = []
            count = steps_in_spam_site(lambda: found.extend(waves(data(rows), periods=periods)))
            assert len(found) == len(rows)
            assert len(periods) == min(size + len(rows), spam_site.MAX_PERIODS)
            return count

        half, full = steps(2), steps(1)
        # Twice the waves and twice the memory: about twice the work in one pass,
        # and towards four times when every wave looks at every period.
        assert 0 < full < half * 2.5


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
        # NOW is from when this file loaded, and a test run can pass midnight UTC.
        monkeypatch.setattr(event_marks_router, "time", SimpleNamespace(time=lambda: NOW))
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
        # A code the app can say in the user's language.
        assert row["last_error"].startswith("spam_site:") and row["enabled"]
        assert len(await _events()) == 5

    async def test_a_certificate_that_does_not_check_says_so(self, test_db, monkeypatch):
        def refused(request):
            raise httpx.ConnectError("x", request=request) from ssl.SSLCertVerificationError()

        serve(monkeypatch, refused)
        await _on()
        assert await _error() == "spam_site:certificate"

    async def test_the_status_of_the_answer_is_kept(self, test_db, monkeypatch):
        serve(monkeypatch, lambda _r: httpx.Response(404))
        await _on()
        assert await _error() == "spam_site:status:404"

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

    async def test_a_cookie_is_never_sent_back(self, test_db, monkeypatch):
        """Against a real server on this machine: a stand-in transport keeps no cookies."""
        body, seen = data().encode(), []

        async def answer(reader, writer):
            head = await reader.readuntil(b"\r\n\r\n")
            seen.append(head.lower())
            if head.split(b" ")[1] == b"/a":
                writer.write(
                    b"HTTP/1.1 302 Found\r\nSet-Cookie: a=b\r\nLocation: /b\r\n"
                    b"Content-Length: 0\r\nConnection: close\r\n\r\n"
                )
            else:
                writer.write(
                    b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\nConnection: close\r\n\r\n"
                    % len(body)
                    + body
                )
            await writer.drain()
            writer.close()

        monkeypatch.setattr(spam_site_fetch, "TRANSPORT", None)
        server = await asyncio.start_server(answer, "127.0.0.1", 0)
        async with server:
            port = server.sockets[0].getsockname()[1]
            await _on(f"http://127.0.0.1:{port}/a")
        assert len(seen) == 2
        assert b"cookie" not in seen[1]
        assert len(await _events()) == 5

    async def test_the_address_is_kept_as_typed(self, test_db, client):
        response = await client.put(SOURCE, json={"url": " https://site.example "})
        assert response.json()["site"]["url"] == "https://site.example"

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
        response = await _import(client, data(), lang="de")
        assert response.json() == {"added": 5, "updated": 0, "unchanged": 0, "refused": 0}
        assert (await _events())[0].title.startswith("Paketspitze")
        assert (await _listed(client))["enabled"] is False
        response = await _import(client, data(), lang="de")
        assert response.json() == {"added": 0, "updated": 0, "unchanged": 5, "refused": 0}

    async def test_the_choice_of_kinds_and_days_counts(self, test_db, client):
        response = await _import(client, data(), kinds="copies", from_day="2026-06-01")
        assert response.json()["added"] == 1

    async def test_a_file_that_is_not_the_data_is_refused(self, test_db, client):
        response = await _import(client, "nonsense")
        assert response.status_code == 422
        assert response.json()["code"] == "not_data"
        assert await _events() == []

    async def test_an_event_log_file_is_recognised(self, test_db, client):
        """The site offers its runs as one too; it belongs in the other import."""
        response = await _import(client, event_transfer.export_json([], []))
        assert response.status_code == 422
        assert response.json()["code"] == "event_log_file"

    async def test_a_file_that_is_too_large_is_refused_while_it_arrives(self, test_db, client):
        sent = []

        async def body():
            for _ in range(64):
                sent.append(1)
                yield b" " * (1024 * 1024)

        response = await client.post(
            f"{SOURCE}/import", content=body(), headers={"content-type": "application/json"}
        )
        assert response.status_code == 413
        assert response.json()["code"] == "too_large"
        assert len(sent) < 8

    async def test_only_a_json_body_is_taken(self, test_db, client):
        # A page elsewhere can send text without asking first; JSON it cannot.
        response = await client.post(
            f"{SOURCE}/import", content=data(), headers={"content-type": "text/plain"}
        )
        assert response.status_code == 415
        assert await _events() == []

    async def test_a_deleted_wave_stays_deleted_when_its_start_moves(self, test_db, client):
        await _import(client, data([day("2026-06-06", echo=40)]))
        (event,) = await _events()
        await client.delete(f"{URL}/{event.id}")
        longer = data([day("2026-06-05", echo=40), day("2026-06-06", echo=40)])
        response = await _import(client, longer)
        assert response.json()["added"] == 0
        assert await _events() == []

    async def test_a_deleted_wave_stays_deleted_when_a_middle_day_is_taken_out(
        self, test_db, client
    ):
        three = [day(f"2026-06-0{n}", echo=40) for n in (5, 6, 7)]
        await _import(client, data(three))
        (event,) = await _events()
        await client.delete(f"{URL}/{event.id}")
        response = await _import(client, data([three[0], three[2]]))
        assert response.json()["added"] == 0
        assert await _events() == []

    async def test_two_waves_that_turn_out_to_be_one_become_one_event(self, test_db, client):
        two = [day("2026-06-05", echo=40), day("2026-06-07", echo=40)]
        await _import(client, data(two))
        assert len(await _events()) == 2
        await _import(client, data([two[0], day("2026-06-06", echo=40), two[1]]))
        (event,) = await _events()
        assert (event.starts_at, event.ends_at) == (JUNE_5, JUNE_5 + 3 * DAY)

    async def test_an_event_the_user_changed_stays_when_waves_become_one(self, test_db, client):
        two = [day("2026-06-05", echo=40), day("2026-06-07", echo=40)]
        await _import(client, data(two))
        later = (await _events())[1]
        await client.patch(f"{URL}/{later.id}", json={"title": "Mine"})
        await _import(client, data([two[0], day("2026-06-06", echo=40), two[1]]))
        assert [e.title for e in await _events()][1] == "Mine"

    async def test_a_wave_whose_start_moves_stays_one_event(self, test_db, client):
        await _import(client, data([day("2026-06-06", echo=40)]))
        longer = data([day("2026-06-05", echo=40), day("2026-06-06", echo=40)])
        await _import(client, longer)
        (event,) = await _events()
        assert (event.starts_at, event.ends_at) == (JUNE_5, JUNE_5 + 2 * DAY)

    async def test_imported_events_survive_export_and_import(self, test_db, client):
        await _import(client, data())
        exported = (await client.get(f"{URL}/export", params={"format": "json"})).text
        response = await client.post(f"{URL}/import", json={"format": "json", "content": exported})
        assert (response.json()["skipped"], response.json()["errors"]) == (5, [])


class TestMovedStarts:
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


class TestLimits:
    async def test_the_source_holds_only_so_many_events(self, test_db, client, monkeypatch):
        monkeypatch.setattr(spam_site, "MAX_EVENTS", 3)
        first = [day(f"2026-06-{n:02}", echo=40) for n in (1, 3, 5)]
        assert (await _import(client, data(first))).json()["added"] == 3
        assert (await _listed(client))["full"] is False
        more = [day(f"2026-07-{n:02}", echo=40) for n in (1, 3)]
        response = await _import(client, data(more))
        assert response.json() == {"added": 0, "updated": 0, "unchanged": 0, "refused": 2}
        row = await _listed(client)
        assert (row["events"], row["full"]) == (3, True)

    def test_the_memory_of_periods_is_bounded(self, monkeypatch):
        monkeypatch.setattr(spam_site, "MAX_PERIODS", 2)
        periods: dict = {}
        waves(data([day(f"2026-06-{n:02}", echo=40) for n in (1, 3, 5)]), periods=periods)
        assert sorted(periods) == ["copies:2026-06-03", "copies:2026-06-05"]


class TestFullNotice:
    async def test_it_goes_once_an_event_is_deleted(self, test_db, client, monkeypatch):
        monkeypatch.setattr(spam_site, "MAX_EVENTS", 3)
        await _import(client, data([day(f"2026-06-{n:02}", echo=40) for n in (1, 3, 5)]))
        await _import(client, data([day("2026-07-01", echo=40)]))
        assert (await _listed(client))["full"] is True
        await client.delete(f"{URL}/{(await _events())[0].id}")
        assert (await _listed(client))["full"] is False


class TestCategory:
    async def test_the_events_have_a_category_of_their_own(self, test_db, client):
        categories = (await client.get(f"{URL}/categories")).json()
        assert "spam_site" not in {c["builtin"] for c in categories}
        await _import(client, data())
        categories = (await client.get(f"{URL}/categories")).json()
        (own,) = [c for c in categories if c["builtin"] == "spam_site"]
        assert own["event_count"] == 5
        assert {e.category_id for e in await _events()} == {own["id"]}

    async def test_an_export_brought_to_a_fresh_install_uses_the_same_category(
        self, test_db, client
    ):
        exported = json.dumps(
            {
                "format": event_transfer.FORMAT,
                "version": event_transfer.VERSION,
                "events": [
                    {
                        "category": "Spam site",
                        "title": "A wave",
                        "starts_at": "2026-06-01T10:00:00+00:00",
                        "subject_type": "region",
                        "subject_key": "nl",
                    }
                ],
            }
        )
        response = await client.post(f"{URL}/import", json={"format": "json", "content": exported})
        assert (response.json()["added"], response.json()["categories_added"]) == (1, 0)
        await _import(client, data())
        categories = (await client.get(f"{URL}/categories")).json()
        (own,) = [c for c in categories if c["name"] == "Spam site"]
        assert (own["builtin"], own["event_count"]) == ("spam_site", 6)


class TestOwnCategoryOfTheSameName:
    """A user may have a category called "Spam site" of their own."""

    @staticmethod
    def _export(*rows: dict) -> dict:
        events = [
            {"category": "Spam site", "starts_at": "2026-06-01T10:00:00+00:00", **row}
            for row in rows
        ]
        content = json.dumps(
            {"format": event_transfer.FORMAT, "version": event_transfer.VERSION, "events": events}
        )
        return {"format": "json", "content": content}

    @staticmethod
    async def _named(client) -> list[tuple[str | None, int]]:
        categories = (await client.get(f"{URL}/categories")).json()
        return [(c["builtin"], c["event_count"]) for c in categories if c["name"] == "Spam site"]

    async def test_a_backup_of_their_events_makes_no_second_one(self, test_db, client):
        await client.post(
            f"{URL}/categories", json={"name": "Spam site", "colour": "blue", "shape": "star"}
        )
        response = await client.post(f"{URL}/import", json=self._export({"title": "Mine"}))
        assert (response.json()["added"], response.json()["categories_added"]) == (1, 0)
        assert await self._named(client) == [(None, 1)]

    async def test_without_an_event_of_the_importer_no_built_in_one_is_made(self, test_db, client):
        await client.post(f"{URL}/import", json=self._export({"title": "Mine"}))
        assert await self._named(client) == [(None, 1)]

    async def test_with_both_each_event_goes_to_its_own(self, test_db, client):
        await client.post(
            f"{URL}/categories", json={"name": "Spam site", "colour": "blue", "shape": "star"}
        )
        region = {"title": "A wave", "subject_type": "region", "subject_key": "nl"}
        await client.post(f"{URL}/import", json=self._export({"title": "Mine"}, region))
        assert sorted(await self._named(client), key=str) == [("spam_site", 1), (None, 1)]


class TestRemoveAll:
    async def test_every_event_of_the_source_goes_and_it_is_switched_off(
        self, test_db, client, monkeypatch
    ):
        serve(monkeypatch, ok())
        await _on()
        await client.post(URL, json={"category_id": 1, "title": "My own", "starts_at": NOW - 60})
        first = (await _events())[0]
        await client.delete(f"{URL}/{first.id}")
        response = await client.delete(f"{SOURCE}/events")
        assert response.json() == {"removed": 4}
        row = await _listed(client)
        assert (row["enabled"], row["events"], row["full"]) == (False, 0, False)
        assert (await client.get(URL)).json()["total"] == 1
        # Switched on again, they come back; the one deleted by itself does not.
        spam_site_fetch.forget()
        await _on(now=NOW + 120)
        assert len(await _events()) == 4

    async def test_it_works_for_every_automatic_source(self, test_db, client):
        response = await client.delete(f"{URL}/sources/app_update/events")
        assert response.json() == {"removed": 0}
        assert (await client.delete(f"{URL}/sources/nope/events")).status_code == 422


class TestWhenItFetches:
    async def test_one_request_a_minute_whatever_the_address(self, test_db, client, monkeypatch):
        requests = serve(monkeypatch, ok())
        await _on()
        await event_collector.configure("spam_site", url=SITE + "?again=1", now=NOW + 5)
        assert len(requests) == 1
        row = await _listed(client)
        # Not a failure, and still to be done.
        assert (row["last_error"], row["last_run_at"]) == (None, None)
        spam_site_fetch.forget()
        await event_collector.run_once(now=NOW + 120)
        assert len(requests) == 2
        assert (await _listed(client))["last_run_at"] == NOW + 120

    async def test_a_retry_right_after_a_failure_is_not_lost(self, test_db, client, monkeypatch):
        serve(monkeypatch, lambda _r: httpx.Response(500))
        await _on()
        await event_collector.configure("spam_site", enabled=False, now=NOW + 1)
        await _on(now=NOW + 2)
        assert (await _listed(client))["last_run_at"] is None
        spam_site_fetch.forget()
        serve(monkeypatch, ok())
        await event_collector.run_once(now=NOW + 120)
        assert len(await _events()) == 5

    async def test_fetch_now(self, test_db, client, monkeypatch):
        requests = serve(monkeypatch, ok())
        assert (await client.post(f"{SOURCE}/fetch")).status_code == 409
        await _on()
        response = await client.post(f"{SOURCE}/fetch")
        assert response.status_code == 429
        assert response.json()["code"] == "too_soon"
        spam_site_fetch.forget()
        response = await client.post(f"{SOURCE}/fetch")
        assert response.status_code == 200 and response.json()["events"] == 5
        assert len(requests) == 2

    async def test_other_sources_do_not_wait_for_a_slow_site(self, test_db, client, monkeypatch):
        arrived, release = asyncio.Event(), asyncio.Event()

        async def slow(request):
            arrived.set()
            await release.wait()
            return httpx.Response(200, content=data().encode())

        monkeypatch.setattr(spam_site_fetch, "TRANSPORT", httpx.MockTransport(slow))
        switching = asyncio.create_task(_on())
        await asyncio.wait_for(arrived.wait(), 5)
        await asyncio.wait_for(event_collector.configure("app_update", enabled=True, now=NOW), 2)
        release.set()
        await switching
        assert len(await _events()) == 5

    async def test_switched_off_while_it_downloads_nothing_is_stored(
        self, test_db, client, monkeypatch
    ):
        arrived, release = asyncio.Event(), asyncio.Event()

        async def slow(request):
            arrived.set()
            await release.wait()
            return httpx.Response(200, content=data().encode())

        monkeypatch.setattr(spam_site_fetch, "TRANSPORT", httpx.MockTransport(slow))
        switching = asyncio.create_task(_on())
        await asyncio.wait_for(arrived.wait(), 5)
        await asyncio.wait_for(event_collector.configure("spam_site", enabled=False, now=NOW), 2)
        release.set()
        await switching
        assert await _events() == []


def test_the_importer_is_a_source_of_its_own():
    source = sources.SOURCES["spam_site"]
    assert (source.every, source.imports) == (DAY, True)


class TestOwnCategory:
    async def test_the_standard_category_is_not_made_when_another_is_chosen(
        self, test_db, client, monkeypatch
    ):
        body = {"name": "Mine", "colour": "sky", "shape": "circle"}
        own = (await client.post(f"{URL}/categories", json=body)).json()["id"]
        response = await client.put(f"{SOURCE}/category", json={"category_id": own})
        assert response.status_code == 200, response.text

        await _import(client, data())

        events = await _events()
        assert events and {e.category_id for e in events} == {own}
        categories = (await client.get(f"{URL}/categories")).json()
        assert "spam_site" not in [c["builtin"] for c in categories]

        # Choosing the standard one again makes it, for the events that move there.
        await client.put(f"{SOURCE}/category", json={"category_id": None})
        categories = (await client.get(f"{URL}/categories")).json()
        standard = next(c["id"] for c in categories if c["builtin"] == "spam_site")
        assert {e.category_id for e in await _events()} == {standard}
