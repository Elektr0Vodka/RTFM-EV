"""Learn from chat: channel finder wordlists from words and ``#channel`` mentions in chat.

Read only: these endpoints read stored messages and change wordlists; nothing
is sent on the radio.
"""

import logging
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.chat_words import mention_candidates, normalize_exclude_channels
from app.repository.chat_words import ChatWordsRepository, LearnerConfig
from app.repository.wordlists import WordlistRepository
from app.services.chat_words import chat_word_learner

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/chat-words", tags=["chat-words"])

MAX_WORDS_PER_REQUEST = 20000
MAX_EXCLUDE_CHANNELS = 100


class ChatWordsConfig(BaseModel):
    enabled: bool = Field(description="Live learning from channel chat as it comes in")
    mode: Literal["review", "auto"] = Field(
        description="review: new words wait for approval; auto: they go straight to the wordlist"
    )
    wordlist_id: int | None = Field(
        description="Wordlist that receives learned words (None: a 'From chat' list is made)"
    )
    exclude_channels: list[str] = Field(description="Channels whose chat is never learned from")
    mentions_enabled: bool = Field(description="Count #channel mentions in channel chat")
    words_added: int = Field(description="Words the live learner added straight to a wordlist")
    pending_count: int = Field(description="Words waiting for review")
    last_run_at: int | None = None


class ChatWordsConfigUpdate(BaseModel):
    enabled: bool | None = None
    mode: Literal["review", "auto"] | None = None
    wordlist_id: int | None = Field(default=None, description="Set the receiving wordlist")
    clear_wordlist: bool = Field(
        default=False, description="Forget the receiving wordlist (a new one is made when needed)"
    )
    exclude_channels: list[str] | None = None
    mentions_enabled: bool | None = None


class ChatWordCandidate(BaseModel):
    word: str
    mentions: int
    last_seen: int
    channel: str | None = None


class ChatWordsPendingResponse(BaseModel):
    words: list[ChatWordCandidate]
    total: int


class ChatWordsScanRequest(BaseModel):
    hours: int | None = Field(
        default=None, ge=1, le=24 * 3650, description="Look back this many hours; None: all"
    )


class ChatWordsScanResponse(BaseModel):
    words: list[ChatWordCandidate]
    total: int = Field(description="New words found (the list holds at most 5000)")
    messages_scanned: int


class ChatWordsAddRequest(BaseModel):
    words: list[str] = Field(max_length=MAX_WORDS_PER_REQUEST)
    wordlist_id: int | None = Field(default=None, description="None: make a new wordlist")
    new_list_name: str | None = Field(default=None, max_length=128)
    remember_list: bool = Field(
        default=False, description="Also make this the live learner's receiving wordlist"
    )


class ChatWordsAddResponse(BaseModel):
    wordlist_id: int
    added: int


class ChatWordsRejectRequest(BaseModel):
    words: list[str] = Field(max_length=MAX_WORDS_PER_REQUEST)


class ChannelMention(BaseModel):
    name: str
    mentions: int
    first_seen: int
    last_seen: int
    source_channel: str | None = None
    last_message: str | None = None
    known: bool = Field(description="A stored channel has this hashtag name")


class ChannelMentionsResponse(BaseModel):
    mentions: list[ChannelMention]
    total_names: int
    total_mentions: int
    known: int
    not_found: int


class ChannelMentionWordsResponse(BaseModel):
    words: list[str]


async def _config_response(config: LearnerConfig) -> ChatWordsConfig:
    wordlist_id = config.wordlist_id
    if wordlist_id is not None and await WordlistRepository.get(wordlist_id) is None:
        wordlist_id = None
    return ChatWordsConfig(
        enabled=config.enabled,
        mode=config.mode,
        wordlist_id=wordlist_id,
        exclude_channels=config.exclude_channels,
        mentions_enabled=config.mentions_enabled,
        words_added=config.words_added,
        pending_count=await ChatWordsRepository.pending_count(),
        last_run_at=chat_word_learner.last_run_at(config.last_run_at),
    )


@router.get("/config", response_model=ChatWordsConfig)
async def get_config() -> ChatWordsConfig:
    return await _config_response(await ChatWordsRepository.get_config())


@router.put("/config", response_model=ChatWordsConfig)
async def update_config(update: ChatWordsConfigUpdate) -> ChatWordsConfig:
    if update.wordlist_id is not None and await WordlistRepository.get(update.wordlist_id) is None:
        raise HTTPException(status_code=404, detail="Wordlist not found.")
    exclude = None
    if update.exclude_channels is not None:
        exclude = normalize_exclude_channels(update.exclude_channels)
        if len(exclude) > MAX_EXCLUDE_CHANNELS:
            raise HTTPException(
                status_code=400,
                detail=f"At most {MAX_EXCLUDE_CHANNELS} excluded channels are allowed.",
            )
    config = await chat_word_learner.update_config(
        enabled=update.enabled,
        mode=update.mode,
        wordlist_id=update.wordlist_id,
        clear_wordlist=update.clear_wordlist,
        exclude_channels=exclude,
        mentions_enabled=update.mentions_enabled,
    )
    return await _config_response(config)


@router.get("/pending", response_model=ChatWordsPendingResponse)
async def get_pending(limit: int = 5000) -> ChatWordsPendingResponse:
    rows, total = await ChatWordsRepository.pending(max(1, min(limit, 20000)))
    return ChatWordsPendingResponse(
        words=[
            ChatWordCandidate(
                word=r["word"],
                mentions=r["mentions"],
                last_seen=r["last_seen"],
                channel=r["channel"],
            )
            for r in rows
        ],
        total=total,
    )


@router.post("/scan", response_model=ChatWordsScanResponse)
async def scan(request: ChatWordsScanRequest) -> ChatWordsScanResponse:
    """Words in stored channel chat that no custom wordlist holds yet. Stores nothing."""
    found, total, scanned = await chat_word_learner.scan(request.hours)
    return ChatWordsScanResponse(
        words=[
            ChatWordCandidate(
                word=c.word, mentions=c.mentions, last_seen=c.last_seen, channel=c.channel
            )
            for c in found
        ],
        total=total,
        messages_scanned=scanned,
    )


@router.post("/add", response_model=ChatWordsAddResponse)
async def add_words(request: ChatWordsAddRequest) -> ChatWordsAddResponse:
    """Add chosen words to a wordlist; they leave the review list."""
    if not request.words:
        raise HTTPException(status_code=400, detail="No words given.")
    if (
        request.wordlist_id is not None
        and await WordlistRepository.get(request.wordlist_id) is None
    ):
        raise HTTPException(status_code=404, detail="Wordlist not found.")
    target, added = await chat_word_learner.add_words(
        request.words, request.wordlist_id, request.new_list_name
    )
    if request.remember_list:
        await chat_word_learner.update_config(wordlist_id=target)
    logger.info("Learn from chat: added %d word(s) to wordlist %d", len(added), target)
    return ChatWordsAddResponse(wordlist_id=target, added=len(added))


@router.post("/reject")
async def reject_words(request: ChatWordsRejectRequest) -> dict[str, int]:
    """Turn words down: they leave the review list and are not offered again."""
    await chat_word_learner.reject(request.words)
    return {"rejected": len(request.words)}


@router.delete("/rejected")
async def clear_rejected() -> dict[str, int]:
    """Forget turned-down words, so they can be offered again."""
    return {"cleared": await ChatWordsRepository.clear_rejected()}


@router.get("/mentions", response_model=ChannelMentionsResponse)
async def get_mentions(limit: int = 500) -> ChannelMentionsResponse:
    """``#channel`` names mentioned in channel chat, most mentioned first."""
    rows = await ChatWordsRepository.mentions()
    known = sum(1 for r in rows if r["known"])
    return ChannelMentionsResponse(
        mentions=[ChannelMention(**r) for r in rows[: max(1, min(limit, 5000))]],
        total_names=len(rows),
        total_mentions=sum(int(r["mentions"]) for r in rows),
        known=known,
        not_found=len(rows) - known,
    )


@router.get("/mentions/words", response_model=ChannelMentionWordsResponse)
async def get_mention_words() -> ChannelMentionWordsResponse:
    """Every mentioned name, for the browser channel finder's wordlist: as typed
    and in plain lowercase."""
    return ChannelMentionWordsResponse(
        words=mention_candidates(await ChatWordsRepository.mention_names())
    )
