import logging
from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.chat_words import fold_diacritics
from app.repository import WordlistRepository
from app.wordlist_normalize import name_as_written, normalize_word

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/wordlists", tags=["wordlists"])


class WordlistMeta(BaseModel):
    id: int
    name: str
    entry_count: int
    size_bytes: int
    created_at: int


class WordlistListResponse(BaseModel):
    wordlists: list[WordlistMeta]


class WordlistWordsResponse(BaseModel):
    words: list[str]


class WordlistWordsChange(BaseModel):
    words: list[str] = Field(max_length=100000)


class WordlistWordsChangeResponse(BaseModel):
    changed: int = Field(description="Words added or removed")
    entry_count: int


def _clean_words(words: list[str]) -> list[str]:
    """Each name as written and in the plain hashtag-room charset (accents
    converted), deduplicated, in order. ``Den Haag`` gives ``Den Haag`` and
    ``denhaag``: different channels, and the finder tries both."""
    out: dict[str, None] = {}
    for raw in words:
        for word in (name_as_written(raw), normalize_word(fold_diacritics(raw))):
            if word:
                out.setdefault(word)
    return list(out)


def _words_to_remove(words: list[str], held: set[str]) -> list[str]:
    """The entries meant: the one held exactly as given, else its plain form."""
    out: list[str] = []
    for raw in words:
        word = raw if raw in held else normalize_word(fold_diacritics(raw))
        if word:
            out.append(word)
    return out


@router.get("", response_model=WordlistListResponse)
async def list_wordlists() -> WordlistListResponse:
    """List uploaded wordlist metadata (newest first)."""
    rows = await WordlistRepository.list_all()
    return WordlistListResponse(wordlists=[WordlistMeta(**row) for row in rows])


@router.post("", response_model=WordlistMeta)
async def upload_wordlist(
    name: Annotated[str, Form()],
    file: Annotated[UploadFile, File()],
) -> WordlistMeta:
    """Upload a plain-text wordlist, one name per line.

    Each line is stored as written and, when that differs, in the plain
    hashtag-room charset (see ``app.wordlist_normalize``). Rejects a blank name or a file that yields no
    valid entries. No entry cap is enforced.
    """
    clean_name = name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Wordlist name is required.")

    raw = await file.read()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        text = raw.decode("latin-1", errors="replace")

    words = _clean_words(text.splitlines())
    if not words:
        raise HTTPException(
            status_code=400,
            detail="File contained no valid hashtag-room names after normalization.",
        )

    meta = await WordlistRepository.create(clean_name, words)
    logger.info("Uploaded wordlist '%s' with %d entries", clean_name, len(words))
    return WordlistMeta(**meta)


@router.get("/{wordlist_id}/words", response_model=WordlistWordsResponse)
async def get_wordlist_words(wordlist_id: int) -> WordlistWordsResponse:
    """Return a stored wordlist's words for the browser cracker to merge."""
    words = await WordlistRepository.read_words(wordlist_id)
    if words is None:
        raise HTTPException(status_code=404, detail="Wordlist not found.")
    return WordlistWordsResponse(words=words)


@router.post("/{wordlist_id}/words", response_model=WordlistWordsChangeResponse)
async def add_wordlist_words(
    wordlist_id: int, change: WordlistWordsChange
) -> WordlistWordsChangeResponse:
    """Add names to a stored wordlist, as written and in the plain charset.

    Names it already holds are skipped.
    """
    added = await WordlistRepository.append_words(wordlist_id, _clean_words(change.words))
    if added is None:
        raise HTTPException(status_code=404, detail="Wordlist not found.")
    meta = await WordlistRepository.get(wordlist_id)
    return WordlistWordsChangeResponse(
        changed=len(added), entry_count=int(meta["entry_count"]) if meta else 0
    )


@router.post("/{wordlist_id}/words/remove", response_model=WordlistWordsChangeResponse)
async def remove_wordlist_words(
    wordlist_id: int, change: WordlistWordsChange
) -> WordlistWordsChangeResponse:
    """Take words out of a stored wordlist.

    A word the list holds exactly as given is the only one removed; otherwise
    its plain form is.
    """
    held = set(await WordlistRepository.read_words(wordlist_id) or [])
    removed = await WordlistRepository.remove_words(
        wordlist_id, _words_to_remove(change.words, held)
    )
    if removed is None:
        raise HTTPException(status_code=404, detail="Wordlist not found.")
    meta = await WordlistRepository.get(wordlist_id)
    return WordlistWordsChangeResponse(
        changed=len(removed), entry_count=int(meta["entry_count"]) if meta else 0
    )


@router.delete("/{wordlist_id}", status_code=204)
async def delete_wordlist(wordlist_id: int) -> None:
    """Delete a wordlist row and its on-disk file."""
    deleted = await WordlistRepository.delete(wordlist_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Wordlist not found.")
