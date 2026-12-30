"""Spam Guard: state, settings, actions, rendered rules and health.

Spam Guard detects channel spam behaviour and turns it into expiring blocks
(``app/spam``). In Protect mode the blocks become forwarding rules on the host
repeater, or in the policy of an OpenHop node when that is the connected radio;
in Monitor mode nothing is enforced and the numbers show what would have been
stopped. Nothing here transmits.
"""

import asyncio
import time
from collections.abc import AsyncIterator
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from app.repository.spam import SpamEvidenceRepository
from app.services.spam_guard import REFUSALS, spam_guard
from app.spam.evidence import Scrambler, export_line, meta_record, parse_lines
from app.spam.replay import replay
from app.spam.rules import render
from app.spam.settings import SpamConfig

router = APIRouter(prefix="/spam-guard", tags=["spam-guard"])

# A replay costs several milliseconds per message (measured 6 to 8 ms on a busy
# synthetic channel), so this is a minute or two at most. Fewer days fit more easily.
MAX_REPLAY_MESSAGES = 20_000
MAX_EVIDENCE_UPLOAD_CHARS = 40_000_000


class SpamGuardSaveRequest(BaseModel):
    version: int = Field(description="Settings version from the last read (409 when stale)")
    settings: SpamConfig


class SpamGuardActionRequest(BaseModel):
    op: str = Field(
        description=(
            "unblock, lockdown, block_hop, block_text, block_pattern, mark_spam, not_spam, extend, "
            "block_action, hop_mode, forget_path, allow_origin, unallow_origin, allow_hop, "
            "unallow_hop, allow_sender, unallow_sender, deny_sender, undeny_sender, "
            "allow_text, unallow_text, "
            "clear_auto, clear_suppressed, clear_held, clear_messages, forget_source, "
            "forget_known, add_known, watch_again, stay_in_monitor, "
            "reset_learned or reset_settings"
        )
    )
    args: dict[str, Any] = Field(default_factory=dict, description="Arguments of the action")
    message_id: int | None = Field(
        default=None,
        description=(
            "For mark_spam / not_spam: the stored message the user acted on; its chat "
            "spam flag is set or cleared"
        ),
    )


class SpamGuardActionResponse(BaseModel):
    result: dict[str, Any]
    state: dict[str, Any]


class SpamGuardPatternRequest(BaseModel):
    pattern: str = Field(
        max_length=1000,
        description="Regular expression, searched anywhere in the message text, ignoring case",
    )
    channel: str | None = Field(
        default=None,
        max_length=64,
        description="Channel key; every channel Spam Guard reads when left out",
    )
    everyone: bool = Field(
        default=False,
        description=(
            "The block would let nobody through: matches from known people come first "
            "in the samples"
        ),
    )


class SpamGuardPatternResult(BaseModel):
    pattern: str
    days: int = Field(description="How far back stored messages were checked")
    checked: int = Field(description="Stored messages checked, newest first")
    limited: bool = Field(description="There were more messages than could be checked in time")
    matched: int
    known: int = Field(
        description=(
            "Matches from names Spam Guard knows; a block lets them through unless it is "
            "for everyone"
        )
    )
    known_people: int = Field(description="How many known names those matches are from")
    refusal: Literal["known_people"] | None = Field(
        description="Why the pattern cannot be saved: it matches what several known people say"
    )
    samples: list[dict[str, Any]] = Field(description="The newest matches")


class SpamGuardReplayRequest(BaseModel):
    days: int | None = Field(
        default=None,
        ge=1,
        le=30,
        description="Replay the stored evidence of this many days (default: evidence_days)",
    )
    evidence: str | None = Field(
        default=None,
        max_length=MAX_EVIDENCE_UPLOAD_CHARS,
        description="An evidence export (JSON Lines) to replay instead of the stored log",
    )
    settings: SpamConfig | None = Field(
        default=None,
        description="Settings to try; the saved settings when left out. Never stored.",
    )


@router.get("")
async def get_spam_guard() -> dict[str, Any]:
    """Everything the Spam Guard page shows: settings, blocks, held messages,
    recent messages with their signals, numbers for the overview and health."""
    await spam_guard.ensure_loaded()
    await spam_guard.refresh_contacts_while_off()
    return spam_guard.snapshot()


@router.get("/metrics")
async def get_spam_guard_metrics(
    channel: str | None = Query(default=None, max_length=64, description="Channel key"),
) -> dict[str, Any]:
    """The overview numbers; with ``channel`` the graphs count that channel only
    (``channel_since`` says from when)."""
    await spam_guard.ensure_loaded()
    return spam_guard.detector.metrics(channel=channel)


@router.get("/airtime")
async def get_spam_guard_airtime(start_ts: int, end_ts: int) -> dict[str, Any]:
    """Airtime Spam Guard saved in a window (all channels; kept hourly for
    8 days). Read-only; used by the share card on the Spam & bots tab."""
    if end_ts <= start_ts:
        raise HTTPException(status_code=400, detail="end_ts must be greater than start_ts")
    await spam_guard.ensure_loaded()
    return spam_guard.detector.airtime_window(start_ts, end_ts)


@router.get("/known")
async def get_spam_guard_known(
    q: str = Query(default="", max_length=64, description="Part of a name, any case"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    """Who Spam Guard knows: names learnt from genuine messages (with how many
    and when last heard) and names still being learnt. Names on the trusted
    list are left out. Names only, never message text."""
    await spam_guard.ensure_loaded()
    return spam_guard.detector.known_list(q=q, limit=limit, offset=offset)


@router.get("/contacts")
async def get_spam_guard_contacts(
    q: str = Query(default="", max_length=64, description="Part of a name, any case"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    """Names trusted as a contact the user has a relationship with, without the
    names on the trusted and never-trusted lists (``on_trusted`` and
    ``on_never`` count those). A search takes a space, ``-`` and ``_`` for the
    same. Empty while ``trust_contacts`` is off."""
    await spam_guard.ensure_loaded()
    await spam_guard.refresh_contacts_while_off()
    return spam_guard.detector.contact_list(q=q, limit=limit, offset=offset)


@router.put("/settings")
async def save_spam_guard_settings(request: SpamGuardSaveRequest) -> dict[str, Any]:
    """Save the whole settings document. 409 when ``version`` is stale."""
    await spam_guard.ensure_loaded()
    refusal = spam_guard.refusal(request.settings)
    if refusal is not None:
        raise HTTPException(status_code=409, detail=REFUSALS[refusal])
    version = await spam_guard.save_config(request.version, request.settings)
    if version is None:
        raise HTTPException(
            status_code=409,
            detail="Spam Guard settings were changed elsewhere; reload and try again",
        )
    return spam_guard.snapshot()


@router.post("/action", response_model=SpamGuardActionResponse)
async def run_spam_guard_action(request: SpamGuardActionRequest) -> SpamGuardActionResponse:
    """Run one user action (remove a block, lockdown, trust a name, ...). 400 on bad input."""
    await spam_guard.ensure_loaded()
    try:
        result = await spam_guard.action(request.op, request.args, message_id=request.message_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return SpamGuardActionResponse(result=result, state=spam_guard.snapshot())


@router.post("/try-pattern", response_model=SpamGuardPatternResult)
async def try_spam_guard_pattern(request: SpamGuardPatternRequest) -> dict[str, Any]:
    """What a text pattern would have matched in the last week. Saves and blocks
    nothing. 400 when the pattern is invalid, too slow or matches an empty text."""
    await spam_guard.ensure_loaded()
    try:
        return await spam_guard.try_pattern(
            request.pattern, request.channel, everyone=request.everyone
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/rules")
async def get_spam_guard_rules(
    preview: bool = Query(
        default=False,
        description="Render the rules Protect mode would apply, whatever the current mode",
    ),
) -> dict[str, Any]:
    """The forwarding rules for the active backend, read-only.

    Empty in Monitor mode and while paused unless ``preview`` is set.
    """
    await spam_guard.ensure_loaded()
    backend = spam_guard.backend_name()
    if backend == "openhop":
        # Exactly what is synced to the node: a private channel whose key the
        # user has not agreed to copy there is left out.
        rules = spam_guard.openhop_rules(preview=preview)
    else:
        rules = render(
            spam_guard.detector, "host", preview=preview, bot_senders=spam_guard.bot_senders
        )
    return {
        "backend": backend,
        "before": rules.before,
        "after": rules.after,
        "known_senders": rules.known_senders,
        "bot_senders": rules.bot_senders,
        "truncated": rules.truncated,
    }


@router.get("/health")
async def get_spam_guard_health() -> JSONResponse:
    """Whether Spam Guard is working. 200 when healthy or switched off, 503 otherwise."""
    await spam_guard.ensure_loaded()
    health = spam_guard.health()
    return JSONResponse(health, status_code=503 if health["state"] == "bad" else 200)


@router.get("/evidence")
async def get_spam_guard_evidence(
    days: int = Query(default=7, ge=1, le=30, description="How many days back to export"),
    scramble: bool = Query(
        default=False,
        description=(
            "Replace every sender name and @[name] mention with a code that is stable "
            "within this export, and leave the channel names out"
        ),
    ),
) -> StreamingResponse:
    """The evidence log as a JSON Lines download: a ``meta`` line, then one record per line.

    Empty apart from the ``meta`` line unless the evidence log is, or was, switched on.
    """
    now = time.time()
    scrambler = Scrambler() if scramble else None

    async def lines() -> AsyncIterator[str]:
        yield export_line(meta_record(now=now, days=days, scrambled=scramble))
        async for record in SpamEvidenceRepository.iter_since(now - days * 86400):
            yield export_line(scrambler.record(record) if scrambler else record)

    stamp = time.strftime("%Y%m%d-%H%M", time.gmtime(now))
    name = f"spam-guard-evidence-{stamp}{'-scrambled' if scramble else ''}.jsonl"
    return StreamingResponse(
        lines(),
        media_type="application/x-ndjson",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.post("/replay")
async def replay_spam_guard_evidence(request: SpamGuardReplayRequest) -> dict[str, Any]:
    """Run an evidence log through a fresh detector and score it against the user's labels.

    Nothing is stored or changed: no settings, no blocks, no chat flags.
    """
    await spam_guard.ensure_loaded()
    skipped, scrambled = 0, False
    try:
        if request.evidence is not None:
            parsed = parse_lines(request.evidence, limit=MAX_REPLAY_MESSAGES)
            records, skipped, scrambled = parsed.records, parsed.skipped, parsed.scrambled
        else:
            days = request.days or spam_guard.detector.tunables.evidence_days
            records = await SpamEvidenceRepository.list_since(
                time.time() - days * 86400, limit=MAX_REPLAY_MESSAGES
            )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    config = request.settings or spam_guard.config
    # Detection work on a large log takes seconds: keep it off the event loop.
    result = await asyncio.to_thread(replay, records, config, scrambled=scrambled)
    return {
        **result,
        "source": "upload" if request.evidence is not None else "stored",
        "scrambled": scrambled,
        "skipped": skipped,
    }
