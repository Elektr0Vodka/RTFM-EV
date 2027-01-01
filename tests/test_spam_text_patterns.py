"""RichGuard pattern blocks: a regular expression on the message text (issue #709).

A pattern is a text block for spam without a fixed text. It stops only names
RichGuard does not know, lasts at most a week unless the user chose to keep
it, and is refused when it could take long or is too broad. ``matches`` on the
host engine, ``matches_regex`` on an OpenHop node that has it.
"""

import json
import re

import httpx
import pytest
from fastapi import HTTPException

from app.pattern_guard import slow_pattern_reason
from app.repository import ChannelRepository, MessageRepository, RawPacketRepository
from app.routers import spam as router_module
from app.services import spam_guard as spam_guard_module
from app.services.host_repeater import HostRepeaterRuntime
from app.services.host_repeater_policy import evaluate_layers
from app.services.host_repeater_settings import PolicyConfig, PolicyRule
from app.services.messages import create_message_from_decrypted, create_outgoing_channel_message
from app.services.openhop_api import OpenHopClient
from app.services.policy_verdict import NodePolicy
from app.services.spam_backend_host import HostBackend
from app.services.spam_backend_openhop import OpenHopBackend
from app.services.spam_guard import SpamGuardRuntime
from app.spam.detector import SpamDetector
from app.spam.patterns import MAX_PATTERN_LENGTH, clean_text_pattern
from app.spam.rules import render
from app.spam.settings import SpamConfig
from tests.test_policy_verdict import group_text
from tests.test_spam_backend_openhop import USER_A, FakeNode

PUBLIC = "8B3387E9C5CDEA6AC9E5EDBAA115CD72"
OTHER = "AA" * 16
BOTS = "BB" * 16
WEEK = 7 * 86400
RANDOM = "⛥ż⛮ψ☣"
PATTERN = r"[⛥⛮☣]{1,5}"


class Clock:
    def __init__(self) -> None:
        self.now = 1_800_000_000.0

    def __call__(self) -> float:
        return self.now


def make(mode="protect", **config):
    clock = Clock()
    config.setdefault(
        "channels",
        [
            {"key": PUBLIC, "name": "Public"},
            {"key": OTHER, "name": "Other", "share_key": True},
            {"key": BOTS, "name": "Bots", "detect": False, "share_key": True},
        ],
    )
    return SpamDetector(SpamConfig(mode=mode, **config), clock=clock), clock


def say(det, clock, sender, text, channel=PUBLIC, path=("27", "B1")):
    clock.now += 5
    return det.ingest(ts=clock.now, path=path, sender=sender, text=text, channel=channel)


def host_verdict(det, event) -> str:
    from tests.test_spam_rules import fields

    rules = render(det, "host")
    before = [PolicyRule.model_validate(r) for r in rules.before]
    after = [PolicyRule.model_validate(r) for r in rules.after]
    return evaluate_layers(before, PolicyConfig(), after, fields(event)).action


class TestCheckedOnSave:
    @pytest.mark.parametrize(
        ("pattern", "why"),
        [
            ("", "Enter a pattern"),
            ("   ", "Enter a pattern"),
            ("(unclosed", "Invalid pattern"),
            ("a" * (MAX_PATTERN_LENGTH + 1), "at most"),
            (r"(a+)+x", "very long"),
            (r".*.*.*x", "very long"),
            (r"x*", "empty"),
            (r"a|", "empty"),
            (r".*", "empty"),
        ],
    )
    def test_refused(self, pattern, why):
        with pytest.raises(ValueError, match=why):
            clean_text_pattern(pattern)

    @pytest.mark.parametrize("pattern", [PATTERN, r"^\S{3,8}$", r"buy.*now.*x", r"(?s)a.b"])
    def test_accepted(self, pattern):
        assert clean_text_pattern(pattern) == pattern

    @pytest.mark.parametrize("pattern", [r" {2,}$", "cheap ", " radio"])
    def test_spaces_at_the_ends_are_part_of_the_pattern(self, pattern):
        assert clean_text_pattern(pattern) == pattern

    def test_the_other_patterns_keep_their_own_limit(self):
        assert slow_pattern_reason(r".*.*.*x") is None
        assert slow_pattern_reason(r".*.*.*x", open_repeats=2) is not None


class TestDetector:
    def test_stops_and_marks_a_match_from_an_unknown_name(self):
        det, clock = make()
        key = det.action("block_pattern", pattern=PATTERN, channel=PUBLIC)["key"]
        event = say(det, clock, "Fastpixel82", RANDOM)
        assert event.matched == key and event.spam
        assert say(det, clock, "Fastpixel83", "good morning").matched is None

    def test_ignores_case_and_searches_anywhere(self):
        det, clock = make()
        key = det.action("block_pattern", pattern=r"cheap\s+radio", channel=PUBLIC)["key"]
        assert say(det, clock, "New", "very CHEAP  Radios here").matched == key

    def test_never_stops_a_name_it_knows(self):
        det, clock = make(allow_senders=["Dave"])
        det.action("block_pattern", pattern=PATTERN, channel=PUBLIC)
        assert say(det, clock, "Dave", RANDOM).matched is None

    def test_one_channel_or_every_channel(self):
        det, clock = make()
        one = det.action("block_pattern", pattern=PATTERN, channel=PUBLIC)["key"]
        assert say(det, clock, "A", RANDOM, channel=OTHER).matched is None
        every = det.action("block_pattern", pattern=PATTERN)["key"]
        assert one != every
        assert say(det, clock, "B", RANDOM, channel=OTHER).matched == every

    @pytest.mark.parametrize("channel", ["CC" * 16, BOTS])
    def test_a_channel_spam_guard_does_not_read_is_refused(self, channel):
        det, _ = make()
        with pytest.raises(ValueError, match="not protected"):
            det.action("block_pattern", pattern=PATTERN, channel=channel)

    def test_lasts_at_most_a_week_unless_kept(self):
        det, clock = make()
        key = det.action("block_pattern", pattern=PATTERN, ttl_seconds=99 * 86400)["key"]
        assert det.week_at_most(det.blocks[key])
        assert det.blocks[key].expires <= clock.now + WEEK
        det.action("extend", key=key, permanent=True)
        assert det.blocks[key].kept and det.blocks[key].expires > clock.now + WEEK

    def test_can_be_kept_when_asked_and_survives_a_restart(self):
        det, clock = make()
        key = det.action("block_pattern", pattern=PATTERN, keep=True)["key"]
        clock.now += 60 * 86400
        det.decide()
        fresh, fresh_clock = make()
        fresh_clock.now = clock.now
        fresh.load(json.loads(json.dumps(det.dump())))
        assert fresh.blocks[key].kept and not fresh.week_at_most(fresh.blocks[key])
        assert fresh.blocks[key].expires > clock.now + WEEK
        assert say(fresh, fresh_clock, "New", RANDOM).matched == key

    def test_saving_it_again_without_keep_brings_the_week_back(self):
        det, clock = make()
        det.action("block_pattern", pattern=PATTERN, keep=True)
        key = det.action("block_pattern", pattern=PATTERN)["key"]
        assert len(det.blocks) == 1 and det.blocks[key].expires <= clock.now + WEEK

    @pytest.mark.parametrize("bad", ["(broken", r"(a+)+x", 7])
    def test_a_stored_pattern_that_would_be_refused_is_dropped_on_load(self, bad):
        det, _ = make()
        key = det.action("block_pattern", pattern=PATTERN)["key"]
        state = det.dump()
        state["blocks"][key]["value"] = bad
        fresh, _ = make()
        fresh.load(state)
        assert not fresh.blocks

    def test_an_allowed_text_wins(self):
        det, _ = make()
        det.action("block_pattern", pattern=r"antenna\w*")
        det.action("allow_text", text="antennas for sale")
        assert not det.blocks
        with pytest.raises(ValueError, match="allowed text"):
            det.action("block_pattern", pattern=r"antenna\w*")

    def test_not_spam_trusts_the_sender_and_leaves_the_pattern(self):
        det, clock = make()
        key = det.action("block_pattern", pattern=PATTERN)["key"]
        say(det, clock, "Newcomer", RANDOM)
        result = det.action("not_spam", sender="Newcomer", matched=key)
        assert result["removed"] is False and key in det.blocks
        assert say(det, clock, "Newcomer", RANDOM).matched is None


class TestRules:
    def rules(self, dialect, **args):
        det, _ = make()
        det.action("block_pattern", pattern=PATTERN, **args)
        return render(det, dialect)

    def drops(self, rules):
        return [r for r in rules.rules if r["then"]["action"] == "drop"]

    @pytest.mark.parametrize(("dialect", "op"), [("host", "matches"), ("openhop", "matches_regex")])
    def test_operator_per_dialect_behind_the_known_people(self, dialect, op):
        rules = self.rules(dialect, channel=PUBLIC)
        assert rules.before == []
        assert [r["then"]["action"] for r in rules.after] == ["allow", "drop"]
        (drop,) = self.drops(rules)
        assert {
            "field": "channel_message_body",
            "op": op,
            "value": f"(?i){PATTERN}",
        } in drop["if"]["all"]
        assert drop["name"].endswith("(yours)")

    def test_every_channel_means_those_spam_guard_reads(self):
        rules = self.rules("openhop")
        assert [
            c["value"] for r in rules.after for c in r["if"]["all"] if c["field"] == "channel_hash"
        ] == [PUBLIC.lower(), OTHER.lower(), [PUBLIC.lower(), OTHER.lower()]]

    def test_the_host_document_accepts_the_longest_pattern(self):
        det, _ = make()
        det.action("block_pattern", pattern="a" * MAX_PATTERN_LENGTH)
        for rule in render(det, "host").rules:
            PolicyRule.model_validate(rule)

    @pytest.mark.parametrize("text", ["hello  ", "hello ", "hello", "cheap radio", "cheapradio"])
    @pytest.mark.parametrize("pattern", [r" {2,}$", r"\s{2,}$", "cheap "])
    def test_detector_and_host_agree_on_spaces(self, pattern, text):
        det, clock = make()
        det.action("block_pattern", pattern=pattern)
        event = say(det, clock, "Newcomer", text)
        assert bool(event.matched) == (re.search(pattern, text) is not None)
        assert host_verdict(det, event) == ("drop" if event.matched else "allow")

    @pytest.mark.parametrize("known", [False, True])
    @pytest.mark.parametrize(
        "text", [RANDOM, "good morning", "x⛮", "line one\nline ⛥ two", "BUY now", "buy it NOW"]
    )
    @pytest.mark.parametrize("pattern", [PATTERN, r"^buy\b.*now$", r"\w+\s⛥"])
    def test_detector_host_and_node_agree(self, pattern, text, known):
        det, clock = make(allow_senders=["Dave"] if known else [])
        det.action("block_pattern", pattern=pattern)
        event = say(det, clock, "Dave", text)
        expected = "drop" if event.matched else "allow"
        assert host_verdict(det, event) == expected
        rules = render(det, "openhop")
        node = NodePolicy(
            {
                "enabled": True,
                "rules": rules.rules,
                "objects": {"rtfmspam": {"known_senders": rules.known_senders}},
            }
        )
        verdict = node.evaluate(group_text("Dave", text), rssi=-90, snr=5.0)
        assert (verdict or {"action": "allow"})["action"] == expected


class TestNodeVerdict:
    def verdict(self, op, value):
        rule = {
            "id": 1,
            "name": "r",
            "if": {
                "all": [
                    {"field": "channel_hash", "op": "equals", "value": PUBLIC.lower()},
                    {"field": "channel_message_body", "op": op, "value": value},
                ]
            },
            "then": {"action": "drop"},
        }
        return NodePolicy({"enabled": True, "rules": [rule]}).evaluate(
            group_text("Dave", "hello there"), rssi=-90, snr=5.0
        )

    def test_both_operators(self):
        assert self.verdict("matches_regex", "h.llo")["action"] == "drop"
        assert self.verdict("matches_regex", "bye") is None
        assert self.verdict("not_matches_regex", "bye")["action"] == "drop"
        assert self.verdict("not_matches_regex", "h.llo") is None

    @pytest.mark.parametrize("op", ["matches_regex", "not_matches_regex"])
    def test_a_broken_pattern_never_matches(self, op):
        assert self.verdict(op, "(broken") is None

    def test_a_pattern_that_could_take_long_gives_no_verdict(self):
        # The node cuts it off after 5 ms; here nothing would.
        assert self.verdict("matches_regex", r"(l+)+x") is None


class RegexNode(FakeNode):
    """A node with the policy check calls.

    ``regex`` says whether it knows the operator. ``preview`` says whether it has
    ``policy_preview`` (by default when it knows the operator). Like OpenHop,
    ``policy_validate`` logs a refusal as an error and ``policy_preview`` answers
    it without a log line, so ``logged`` is what shows up in the node's log.
    """

    def __init__(self, *args, regex: bool, preview: bool | None = None, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.regex = regex
        self.preview = preview
        self.validated = 0
        self.previewed = 0
        self.logged: list[str] = []
        self.refuse: str | None = None
        self.validate_fails = False
        self.preview_status: int | None = None

    def _refusal(self, rules: list) -> str | None:
        if not self.regex:
            return None
        for rule in rules:
            for cond in rule["if"]["all"]:
                if cond["op"] != "matches_regex":
                    continue
                name = f"Rule '{rule['name']}', field '{cond['field']}'"
                if cond["value"] == self.refuse:
                    return f"{name}: invalid regular expression: refused"
                try:
                    re.compile(cond["value"])
                except re.error as exc:
                    return f"{name}: invalid regular expression {cond['value']!r}: {exc}"
        return None

    async def preview_policy_rule(self, rule: dict) -> dict:
        self.previewed += 1
        status = self.preview_status
        if not (self.regex if self.preview is None else self.preview):
            status = status or 404
        if status:
            return {"success": False, "error": f"HTTP {status}"}
        if error := self._refusal([rule]):
            return {"success": False, "error": error}
        return {"success": True, "data": {"matched": 0}}

    async def validate_policy(self, body: dict) -> dict:
        self.validated += 1
        if self.validate_fails:
            raise RuntimeError("no such page")
        if error := self._refusal(body["policy_engine"]["rules"]):
            self.logged.append(f"Policy validation failed: {error}")
            return {"success": True, "data": {"valid": False, "error": error}}
        return {"success": True, "data": {"valid": True, "normalized": {}}}


class TestOpenHopNode:
    def backend(self, node):
        async def factory(*, known_node):
            return node

        return OpenHopBackend(client_factory=factory)

    def wanted(self):
        det, _ = make()
        det.action("block_text", text="cheap radios today", channel=PUBLIC)
        det.action("block_pattern", pattern=PATTERN)
        return render(det, "openhop")

    def names(self, node):
        return [r["name"] for r in node.engine["rules"]]

    @pytest.mark.asyncio
    async def test_a_node_that_knows_patterns_gets_them(self):
        node = RegexNode([USER_A], regex=True)
        backend = self.backend(node)
        backend.want(self.wanted())
        assert await backend.sync_once() == "written"
        assert any(n.startswith("rtfm-spam:pattern:") for n in self.names(node))
        assert backend.status()["patterns"] == "supported"
        assert await backend.sync_once() == "unchanged"

    @pytest.mark.asyncio
    @pytest.mark.parametrize("why", ["old", "refused", "error"])
    async def test_otherwise_only_the_pattern_rules_are_left_out(self, why):
        node = RegexNode([USER_A], regex=why != "old")
        node.refuse = f"(?i){PATTERN}" if why == "refused" else None
        node.validate_fails = why == "error"
        backend = self.backend(node)
        backend.want(self.wanted())
        assert await backend.sync_once() == "written"
        names = self.names(node)
        assert not any("pattern:" in n for n in names)
        assert any(n.startswith("rtfm-spam:text:") for n in names) and USER_A["name"] in names
        assert backend.status()["patterns"] == "unsupported"
        assert await backend.sync_once() == "unchanged"
        assert backend.status()["repairs"] == 0

    @pytest.mark.asyncio
    async def test_a_node_that_is_updated_gets_them_later(self):
        node = RegexNode(regex=False)
        backend = self.backend(node)
        backend.want(self.wanted())
        await backend.sync_once()
        node.regex = True
        assert await backend.sync_once() == "written"
        assert any("pattern:" in n for n in self.names(node))
        assert backend.status()["repairs"] == 0

    @pytest.mark.asyncio
    async def test_without_patterns_the_node_is_not_asked(self):
        node = RegexNode(regex=True)
        backend = self.backend(node)
        det, _ = make()
        det.action("block_text", text="cheap radios today", channel=PUBLIC)
        backend.want(render(det, "openhop"))
        await backend.sync_once()
        assert node.validated == node.previewed == 0
        assert backend.status()["patterns"] is None

    @pytest.mark.asyncio
    @pytest.mark.parametrize("regex", [True, False])
    async def test_the_check_leaves_no_line_in_the_log(self, regex):
        node = RegexNode(regex=regex)
        backend = self.backend(node)
        backend.want(self.wanted())
        for _ in range(4):
            await backend.sync_once()
        assert node.logged == []
        assert backend.status()["patterns"] == ("supported" if regex else "unsupported")

    @pytest.mark.asyncio
    @pytest.mark.parametrize("status", [None, 500])
    async def test_without_the_preview_the_one_line_explains_itself(self, status):
        node = RegexNode(regex=True, preview=status is not None)
        node.preview_status = status
        backend = self.backend(node)
        backend.want(self.wanted())
        await backend.sync_once()
        assert backend.status()["patterns"] == "supported"
        [line] = node.logged
        assert "support check, expected to fail" in line
        assert "this is only a support check" in line

    @pytest.mark.asyncio
    async def test_a_node_without_the_preview_is_an_answer_not_an_error(self):
        sent = []

        def node(request):
            sent.append((request.url.path, json.loads(request.content)))
            return httpx.Response(404)

        client = OpenHopClient("http://node", "token", transport=httpx.MockTransport(node))
        answer = await client.preview_policy_rule({"name": "x"})
        await client.aclose()
        assert answer == {"success": False, "error": "HTTP 404"}
        assert sent == [("/api/policy_preview", {"rule": {"name": "x"}, "hours": 1})]

    @pytest.mark.asyncio
    async def test_an_update_and_a_downgrade_are_both_noticed(self):
        node = RegexNode(regex=False)
        backend = self.backend(node)
        backend.want(self.wanted())
        seen = []
        for regex in (False, True, True, False, True):
            node.regex = regex
            await backend.sync_once()
            seen.append(any("pattern:" in n for n in self.names(node)))
        assert seen == [False, True, True, False, True]
        assert node.logged == []
        assert backend.status()["repairs"] == 0


@pytest.fixture
async def runtime(test_db, monkeypatch):
    rt = SpamGuardRuntime()
    rt.host = HostBackend(HostRepeaterRuntime())
    monkeypatch.setattr(router_module, "spam_guard", rt)
    monkeypatch.setattr(spam_guard_module, "broadcast_event", lambda *args, **kwargs: None)
    await ChannelRepository.upsert(key=PUBLIC, name="Public")
    await rt.load()
    await rt.set_enabled(True)
    yield rt
    await rt.stop()


async def store(sender, text, *, age=60, channel=PUBLIC, outgoing=False):
    at = int(spam_guard_module.time.time()) - age
    await MessageRepository.create(
        msg_type="CHAN",
        text=f"{sender}: {text}",
        received_at=at,
        conversation_key=channel,
        sender_timestamp=at,
        sender_name=sender,
        outgoing=outgoing,
    )


async def attempt(pattern, channel=None, everyone=False):
    return await router_module.try_spam_guard_pattern(
        router_module.SpamGuardPatternRequest(pattern=pattern, channel=channel, everyone=everyone)
    )


@pytest.mark.asyncio
class TestTryAndSave:
    async def test_try_counts_matches_and_shows_who_would_pass(self, runtime):
        runtime.detector.action("allow_sender", sender="Dave")
        await store("Spam1", RANDOM)
        await store("Dave", f"look {RANDOM}")
        await store("Sarah", "good morning")
        await store("Spam2", RANDOM, age=8 * 86400)
        await store("Me", RANDOM, outgoing=True)
        await store("Spam3", RANDOM, channel=OTHER)
        result = await attempt(PATTERN)
        assert (result["checked"], result["matched"], result["known"]) == (3, 2, 1)
        assert result["refusal"] is None and result["limited"] is False
        assert {(s["sender"], s["known"]) for s in result["samples"]} == {
            ("Spam1", False),
            ("Dave", True),
        }
        assert not runtime.detector.blocks

    async def test_the_sender_name_is_not_part_of_the_text(self, runtime):
        await store("Radio", "hello")
        assert (await attempt("radio"))["matched"] == 0
        assert (await attempt("^hello$"))["matched"] == 1

    async def test_a_pattern_that_is_refused_answers_400(self, runtime):
        with pytest.raises(HTTPException) as exc:
            await attempt("(broken")
        assert exc.value.status_code == 400

    async def test_three_known_people_make_it_too_broad(self, runtime):
        for name in ("Dave", "Sarah", "Kim"):
            runtime.detector.action("allow_sender", sender=name)
        for name in ("Dave", "Sarah", "Sarah"):
            await store(name, "good morning all")
        assert (await attempt("morning"))["refusal"] is None
        await store("Kim", "Morning!")
        result = await attempt("morning")
        assert result["refusal"] == "known_people" and result["known_people"] == 3
        with pytest.raises(ValueError, match="3 people"):
            await runtime.action("block_pattern", {"pattern": "morning"})
        assert not runtime.detector.blocks

    async def test_too_broad_can_be_blocked_anyway(self, runtime):
        for name in ("Dave", "Sarah", "Kim"):
            runtime.detector.action("allow_sender", sender=name)
            await store(name, "good morning all")
        body = {"pattern": "morning", "channel": PUBLIC}
        # Only a real yes counts, not any value that happens to be set.
        for no in (False, None, "false", 1):
            with pytest.raises(ValueError, match="3 people"):
                await runtime.action("block_pattern", {**body, "anyway": no})
        assert not runtime.detector.blocks
        await runtime.action("block_pattern", {**body, "anyway": True})
        (entry,) = runtime.detector.blocks.values()
        assert entry.kind == "pattern" and entry.kept is False

        async def spam(message_id, sender):
            verdict = await runtime.on_channel_message(
                message_id=message_id,
                channel_key=PUBLIC,
                sender=sender,
                text="morning folks",
                path="27b1",
                path_len=2,
                received_at=int(runtime._clock()),
            )
            return verdict.spam

        assert await spam(1, "Newcomer") is True
        assert await spam(2, "Dave") is False

    async def test_anyway_does_not_skip_the_other_checks(self, runtime):
        for pattern in ("(broken", r"(a+)+x", "x*"):
            with pytest.raises(ValueError):
                await runtime.action("block_pattern", {"pattern": pattern, "anyway": True})
        assert not runtime.detector.blocks

    async def test_saving_blocks_and_marks_what_arrives_next(self, runtime):
        result = await runtime.action("block_pattern", {"pattern": PATTERN, "keep": True})
        assert result["key"] in runtime.detector.blocks
        entry = next(b for b in runtime.snapshot()["block_list"] if b["kind"] == "pattern")
        assert entry["kept"] is True and entry["week_at_most"] is False and entry["gated"] is True
        verdict = await runtime.on_channel_message(
            message_id=1,
            channel_key=PUBLIC,
            sender="Newcomer",
            text=RANDOM,
            path="27b1",
            path_len=2,
            received_at=int(runtime._clock()),
        )
        assert verdict.spam

    async def test_a_scan_that_takes_too_long_says_so(self, runtime, monkeypatch):
        monkeypatch.setattr(spam_guard_module, "TRY_SECONDS", -1.0)
        await store("Spam1", RANDOM)
        result = await attempt(PATTERN)
        assert result["limited"] is True and result["checked"] == 0


def test_repeating_a_group_of_any_length_counts_as_a_repeat():
    # Comparing \\1 takes as long as what the group caught: 0.26 s on 160 characters.
    with pytest.raises(ValueError, match="too many repeats"):
        clean_text_pattern(r".*(a+)\1$x")
    assert clean_text_pattern(r"(a+)\1x") and clean_text_pattern(r"(.)\1{5,}")


@pytest.mark.parametrize(
    "pattern",
    [
        r"a*a*(?=.*x)b",
        r"a*a*(?=.*.*x)b",
        r"a*a*(?=a*a*(?=a*a*x))b",
        r"a*(?:a*(?=.*x))b",
        r"(a|a)" * 20 + "x",
        r"a*a*(?:aa|b){60}x",
        r"(?:(?:(?=a){99}){99}){99}x",
        r"(?:[^a]|(?:aa|b){1,20}(?=a){60}){3}x",
    ],
)
def test_a_lookaround_or_overlapping_options_count_with_what_stands_before(pattern):
    with pytest.raises(ValueError, match="too many repeats"):
        clean_text_pattern(pattern)


@pytest.mark.parametrize(
    "pattern",
    [
        r"^(?!.*foo).*bar",
        r"^(?!.*foo)(?!.*bar).*x",
        r"(?=.*a)(?=.*b).*c.*",
        r"\bfree\b(?!.*meetup)",
        r".*free(?=.*money)",
        r".*key.*(?:[0-9a-f]{2}:){5}[0-9a-f]{2}",
    ],
)
def test_ordinary_lookarounds_are_fine(pattern):
    assert clean_text_pattern(pattern) == pattern


def test_a_refusal_speaks_about_the_pattern_as_typed():
    with pytest.raises(ValueError, match="at position 0"):
        clean_text_pattern("(")
    with pytest.raises(ValueError, match=r"such as \.\*\.\*\.\*$"):
        clean_text_pattern(".*.*.*x")


# ── A pattern that counts for everyone ──────────────────────────────────


def three_spared(**config):
    """A detector with one of each name a pattern normally lets through."""
    det, clock = make(allow_senders=["Trusted"], **config)
    det.action("add_known", sender="Regular")
    det.set_contact_senders(["Contact"])
    return det, clock


SPARED = ["Trusted", "Regular", "Contact"]


class TestForEveryone:
    @pytest.mark.parametrize("sender", SPARED)
    def test_stops_and_marks_the_names_a_pattern_normally_lets_through(self, sender):
        det, clock = three_spared()
        key = det.action("block_pattern", pattern=PATTERN, everyone=True)["key"]
        event = det.ingest(
            ts=clock.now + 1,
            path=("27", "B1"),
            sender=sender,
            text=RANDOM,
            channel=PUBLIC,
            message_id=7,
        )
        assert event.matched == key and event.spam
        assert 7 in det.decide().flag

    @pytest.mark.parametrize("sender", SPARED)
    @pytest.mark.parametrize("choice", [{}, {"everyone": False}])
    def test_the_default_still_lets_them_through(self, sender, choice):
        det, clock = three_spared()
        key = det.action("block_pattern", pattern=PATTERN, **choice)["key"]
        assert say(det, clock, sender, RANDOM).matched is None
        assert det.gated(det.blocks[key]) and not det.blocks[key].everyone

    def test_only_a_real_yes_counts(self):
        det, clock = three_spared()
        for no in (False, None, "false", "true", 1):
            det.action("block_pattern", pattern=PATTERN, everyone=no)
            assert say(det, clock, "Regular", RANDOM).matched is None

    def test_never_trusted_names_stay_as_they_are(self):
        det, clock = make(deny_senders=["Mallory"])
        for everyone in (False, True):
            key = det.action("block_pattern", pattern=PATTERN, everyone=everyone)["key"]
            assert say(det, clock, "Mallory", RANDOM).matched == key

    def test_stays_on_its_channel(self):
        det, clock = three_spared()
        det.action("block_pattern", pattern=PATTERN, channel=PUBLIC, everyone=True)
        assert say(det, clock, "Regular", RANDOM, channel=OTHER).matched is None

    def test_lasts_at_most_a_week_unless_kept(self):
        det, clock = make()
        key = det.action("block_pattern", pattern=PATTERN, ttl_seconds=99 * 86400, everyone=True)[
            "key"
        ]
        assert det.week_at_most(det.blocks[key])
        assert det.blocks[key].expires <= clock.now + WEEK
        det.action("extend", key=key, permanent=True)
        assert det.blocks[key].kept and det.blocks[key].expires > clock.now + WEEK

    def test_can_be_kept_and_then_has_no_end(self):
        det, clock = three_spared()
        key = det.action("block_pattern", pattern=PATTERN, keep=True, everyone=True)["key"]
        block = det.blocks[key]
        assert block.kept and block.everyone
        assert not det.week_at_most(block) and not det.gated(block)
        clock.now += 90 * 86400
        det.decide()
        assert det.blocks[key].expires > clock.now + 365 * 86400
        assert say(det, clock, "Trusted", RANDOM).matched == key
        det.action("extend", key=key, permanent=True)
        assert det.blocks[key].expires > clock.now + 365 * 86400
        det.action("unblock", key=key)
        assert say(det, clock, "Trusted", RANDOM).matched is None

    def test_the_same_pattern_with_the_other_choice_replaces_the_block(self):
        det, clock = three_spared()
        first = det.action("block_pattern", pattern=PATTERN, keep=True)["key"]
        key = det.action("block_pattern", pattern=PATTERN, everyone=True)["key"]
        assert key == first and len(det.blocks) == 1
        assert det.blocks[key].everyone and not det.blocks[key].kept
        assert say(det, clock, "Regular", RANDOM).matched == key
        det.action("block_pattern", pattern=PATTERN)
        assert say(det, clock, "Regular", RANDOM).matched is None

    def test_is_checked_before_the_blocks_that_let_known_people_through(self):
        det, clock = make()
        clock.now += 1
        key = det.action("block_pattern", pattern=PATTERN, everyone=True)["key"]
        clock.now += 1
        det.action("lockdown", minutes=30)
        assert det.ordered_blocks()[0].key == key

    def test_survives_a_restart_and_reads_older_state_as_before(self):
        det, clock = three_spared()
        key = det.action("block_pattern", pattern=PATTERN, everyone=True)["key"]
        state = json.loads(json.dumps(det.dump()))
        fresh, fresh_clock = three_spared()
        fresh_clock.now = clock.now
        fresh.load(state)
        assert fresh.blocks[key].everyone
        assert say(fresh, fresh_clock, "Regular", RANDOM).matched == key
        kept = det.action("block_pattern", pattern=PATTERN, keep=True, everyone=True)["key"]
        saved = json.loads(json.dumps(det.dump()))
        clock.now += 90 * 86400
        again, again_clock = three_spared()
        again_clock.now = clock.now
        again.load(saved)
        assert again.blocks[kept].kept and again.blocks[kept].everyone
        assert again.blocks[kept].expires == det.blocks[kept].expires
        assert say(again, again_clock, "Regular", RANDOM).matched == kept
        for dialect in ("host", "openhop"):
            assert len(render(again, dialect).before) == 1  # for both channels
        # What an older version writes back: the field is not there.
        del state["blocks"][key]["everyone"]
        fresh.load(state)
        assert fresh.gated(fresh.blocks[key])

    def test_an_allowed_text_wins(self):
        det, _ = make()
        det.action("block_pattern", pattern=r"antenna\w*", everyone=True)
        det.action("allow_text", text="antennas for sale")
        assert not det.blocks
        with pytest.raises(ValueError, match="allowed text"):
            det.action("block_pattern", pattern=r"antenna\w*", everyone=True)

    def test_not_spam_trusts_the_sender_but_the_pattern_keeps_counting(self):
        det, clock = make()
        key = det.action("block_pattern", pattern=PATTERN, everyone=True)["key"]
        say(det, clock, "Newcomer", RANDOM)
        det.action("not_spam", sender="Newcomer", matched=key)
        assert det.trusts("Newcomer")
        assert say(det, clock, "Newcomer", RANDOM).matched == key


class TestForEveryoneRules:
    def rules(self, dialect, det=None, **args):
        det = det or three_spared()[0]
        det.action("block_pattern", pattern=PATTERN, everyone=True, **args)
        return render(det, dialect)

    @pytest.mark.parametrize(("dialect", "op"), [("host", "matches"), ("openhop", "matches_regex")])
    @pytest.mark.parametrize("keep", [False, True])
    def test_drops_before_the_users_rules_without_a_known_people_rule(self, dialect, op, keep):
        rules = self.rules(dialect, channel=PUBLIC, keep=keep)
        assert rules.after == [] and rules.known_senders == []
        (drop,) = rules.before
        assert drop["then"]["action"] == "drop" and drop["name"].endswith("(yours)")
        assert {
            "field": "channel_message_body",
            "op": op,
            "value": f"(?i){PATTERN}",
        } in drop["if"]["all"]

    @pytest.mark.parametrize("dialect", ["host", "openhop"])
    def test_every_channel_means_those_spam_guard_reads(self, dialect):
        rules = self.rules(dialect)
        (channels,) = (
            c["value"] for r in rules.before for c in r["if"]["all"] if c["field"] == "channel_hash"
        )
        assert len(channels) == 2  # Public and Other, not the bots-only channel

    def test_a_private_channel_not_agreed_to_is_left_out(self):
        det, _ = make()
        det.action("block_pattern", pattern=PATTERN, everyone=True)
        rules = render(det, "openhop", channels={PUBLIC})
        assert [
            c["value"] for r in rules.rules for c in r["if"]["all"] if c["field"] == "channel_hash"
        ] == [PUBLIC.lower()]

    def test_counts_in_the_rule_budget(self):
        det, _ = make(overrides={"max_total_rules": 20})
        for number in range(22):  # one rule each, for both channels
            det.action("block_pattern", pattern=f"spam{number}", everyone=True)
        rules = render(det, "host")
        assert len(rules.rules) == 20 and rules.truncated

    @pytest.mark.parametrize("sender", SPARED)
    @pytest.mark.parametrize("everyone", [False, True])
    @pytest.mark.parametrize("text", [RANDOM, "good morning"])
    def test_detector_host_and_node_agree(self, sender, everyone, text):
        det, clock = three_spared()
        det.action("block_pattern", pattern=PATTERN, everyone=everyone)
        event = say(det, clock, sender, text)
        expected = "drop" if everyone and text == RANDOM else "allow"
        assert bool(event.matched) == (expected == "drop")
        assert host_verdict(det, event) == expected
        rules = render(det, "openhop")
        node = NodePolicy(
            {
                "enabled": True,
                "rules": rules.rules,
                "objects": {"rtfmspam": {"known_senders": rules.known_senders}},
            }
        )
        verdict = node.evaluate(group_text(sender, text), rssi=-90, snr=5.0)
        assert (verdict or {"action": "allow"})["action"] == expected

    @pytest.mark.asyncio
    async def test_an_openhop_node_with_patterns_gets_the_rule(self):
        node = RegexNode([USER_A], regex=True)

        async def factory(*, known_node):
            return node

        backend = OpenHopBackend(client_factory=factory)
        backend.want(self.rules("openhop"))
        assert await backend.sync_once() == "written"
        assert node.engine["rules"][0]["name"].startswith("rtfm-spam:pattern:")
        assert backend.status()["patterns"] == "supported"

    @pytest.mark.asyncio
    async def test_an_openhop_node_without_patterns_gets_the_rest(self):
        node = RegexNode([USER_A], regex=False)

        async def factory(*, known_node):
            return node

        backend = OpenHopBackend(client_factory=factory)
        det, _ = make()
        det.action("block_text", text="cheap radios today", channel=PUBLIC)
        backend.want(self.rules("openhop", det))
        assert await backend.sync_once() == "written"
        names = [r["name"] for r in node.engine["rules"]]
        assert not any("pattern:" in n for n in names)
        assert any(n.startswith("rtfm-spam:text:") for n in names)
        assert backend.status()["patterns"] == "unsupported"


@pytest.mark.asyncio
class TestForEveryoneRuntime:
    async def test_try_shows_the_known_people_first(self, runtime):
        runtime.detector.action("allow_sender", sender="Dave")
        await store("Dave", RANDOM, age=3600)
        for number in range(25):
            await store(f"Spam{number}", RANDOM)
        result = await attempt(PATTERN, everyone=True)
        assert (result["matched"], result["known"]) == (26, 1)
        assert result["samples"][0]["sender"] == "Dave" and len(result["samples"]) == 20
        plain = await attempt(PATTERN)
        assert "Dave" not in {s["sender"] for s in plain["samples"]}

    async def test_a_broad_pattern_says_they_would_be_stopped(self, runtime):
        for name in ("Dave", "Sarah", "Kim"):
            runtime.detector.action("allow_sender", sender=name)
            await store(name, "good morning all")
        body = {"pattern": "morning", "channel": PUBLIC, "everyone": True}
        with pytest.raises(ValueError, match="would stop them too"):
            await runtime.action("block_pattern", body)
        assert not runtime.detector.blocks
        await runtime.action("block_pattern", {**body, "anyway": True})
        verdict = await runtime.on_channel_message(
            message_id=1,
            channel_key=PUBLIC,
            sender="Dave",
            text="morning folks",
            path="27b1",
            path_len=2,
            received_at=int(runtime._clock()),
        )
        assert verdict.spam

    async def test_kept_and_for_everyone_is_saved_and_loaded_again(self, runtime):
        await runtime.action("block_pattern", {"pattern": PATTERN, "keep": True, "everyone": True})
        (entry,) = runtime.snapshot()["block_list"]
        assert entry["everyone"] is True and entry["week_at_most"] is False
        again = SpamGuardRuntime()
        again.host = HostBackend(HostRepeaterRuntime())
        await again.load()
        (block,) = again.detector.blocks.values()
        assert block.kept and block.everyone
        assert block.expires == entry["expires"]
        await again.stop()

    async def test_the_page_is_told(self, runtime):
        await runtime.action("block_pattern", {"pattern": PATTERN, "everyone": True})
        snapshot = runtime.snapshot()
        (entry,) = snapshot["block_list"]
        assert entry["everyone"] is True and entry["gated"] is False
        assert entry["week_at_most"] is True

    async def test_your_own_message_heard_back_is_not_judged(self, runtime):
        await runtime.action("block_pattern", {"pattern": PATTERN, "everyone": True})
        at = int(spam_guard_module.time.time())
        sent = await create_outgoing_channel_message(
            conversation_key=PUBLIC,
            text=f"Me: {RANDOM}",
            sender_timestamp=at,
            received_at=at,
            sender_name="Me",
            sender_key="ab" * 32,
            channel_name="Public",
            broadcast_fn=lambda *args, **kwargs: None,
        )
        assert sent is not None
        packet_id, _ = await RawPacketRepository.create(b"echo of our own message", at)
        heard = await create_message_from_decrypted(
            packet_id=packet_id,
            channel_key=PUBLIC,
            sender="Me",
            message_text=RANDOM,
            timestamp=at,
            path="27",
            path_len=1,
            broadcast_fn=lambda *args, **kwargs: None,
        )
        assert heard is None and not list(runtime.detector.events)
        stored = await MessageRepository.get_by_id(sent.id)
        assert stored is not None and not stored.spam


# ── A pattern that only marks ───────────────────────────────────────────


class TestOnlyMarked:
    @pytest.mark.parametrize("everyone", [False, True])
    def test_marks_as_spam_and_makes_no_rule(self, everyone):
        det, clock = make()
        key = det.action("block_pattern", pattern=PATTERN, everyone=everyone, observe=True)["key"]
        event = det.ingest(
            ts=clock.now + 1,
            path=("27", "B1"),
            sender="Newcomer",
            text=RANDOM,
            channel=PUBLIC,
            message_id=7,
        )
        assert event.matched == key and 7 in det.decide().flag
        assert det.blocks[key].hits == 1
        for dialect in ("host", "openhop"):
            rules = render(det, dialect)
            assert rules.rules == [] and rules.known_senders == []
            assert rules.without_patterns is None

    def test_only_a_real_yes_counts(self):
        det, _ = make()
        for no in (False, None, "false", "true", 1):
            key = det.action("block_pattern", pattern=PATTERN, observe=no)["key"]
            assert not det.blocks[key].observe
            assert render(det, "openhop").rules

    def test_the_other_choice_replaces_it_and_it_can_change_later(self):
        det, _ = make()
        key = det.action("block_pattern", pattern=PATTERN, observe=True)["key"]
        det.action("block_action", key=key, observe=False)
        assert render(det, "openhop").rules
        det.action("block_pattern", pattern=PATTERN, observe=True)
        assert len(det.blocks) == 1 and not render(det, "openhop").rules
        det.action("block_pattern", pattern=PATTERN)
        assert render(det, "openhop").rules

    def test_many_matches_make_no_automatic_block(self):
        det, clock = make()
        for number in range(40):  # people talked before, each about something else
            clock.now += 30
            say(det, clock, f"Person {number % 8}", f"today I saw {number} birds near the lake")
        clock.now += 3600
        det.decide()
        before = set(det.blocks)
        key = det.action("block_pattern", pattern="weather", everyone=True, observe=True)["key"]
        for number, what in enumerate(("rain", "sun", "snow", "wind", "fog", "hail")):
            clock.now += 20
            event = say(det, clock, f"Person {number}", f"weather talk {number}: lots of {what}")
            assert event.matched == key
        det.decide()
        assert det.blocks[key].hits == 6
        assert set(det.blocks) - before == {key}

    def test_survives_a_restart(self):
        det, clock = make()
        key = det.action("block_pattern", pattern=PATTERN, keep=True, observe=True)["key"]
        fresh, fresh_clock = make()
        fresh_clock.now = clock.now
        fresh.load(json.loads(json.dumps(det.dump())))
        assert fresh.blocks[key].observe and not render(fresh, "openhop").rules

    @pytest.mark.asyncio
    async def test_through_the_page(self, runtime):
        await runtime.action("block_pattern", {"pattern": PATTERN, "keep": True, "observe": True})
        (entry,) = runtime.snapshot()["block_list"]
        assert entry["observe"] is True and entry["kept"] is True
        verdict = await runtime.on_channel_message(
            message_id=1,
            channel_key=PUBLIC,
            sender="Newcomer",
            text=RANDOM,
            path="27b1",
            path_len=2,
            received_at=int(runtime._clock()),
        )
        assert verdict.spam
