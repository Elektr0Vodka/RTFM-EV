"""Translate: machine-translate one stored message on demand.

Nothing is sent over RF. The message text goes to the Ollama server set for
unread summaries, and only when that feature is on with a model named.
Answers are cached per (message, target language, model) in
``message_translations``; deleting a message removes them (FK cascade).
"""

import logging

from fastapi import APIRouter, HTTPException

from app.models import Message, MessageTranslateRequest, MessageTranslation
from app.reaction_payloads import channel_sender, is_reaction_text, message_body
from app.repository import AppSettingsRepository, MessageRepository
from app.repository.message_translations import MessageTranslationRepository
from app.services.message_translate import translate_text

logger = logging.getLogger(__name__)

router = APIRouter(tags=["messages"])


def _hidden_by_block_list(
    message: Message, blocked_keys: list[str], blocked_names: list[str]
) -> bool:
    """Same rule as the chat's isMessageBlocked: chat never shows these."""
    if message.outgoing:
        return False
    keys = {k.lower() for k in blocked_keys}
    if message.type == "PRIV" and message.conversation_key.lower() in keys:
        return True
    if message.type == "CHAN" and message.sender_key and message.sender_key.lower() in keys:
        return True
    name = message.sender_name
    if not name and message.type == "CHAN":
        name = channel_sender(message.text or "")
    return bool(name and name in blocked_names)


@router.post("/messages/{message_id}/translate", response_model=MessageTranslation)
async def translate_message(
    message_id: int, request: MessageTranslateRequest
) -> MessageTranslation:
    """Translate a message into ``target`` with the configured Ollama model.

    409 when Ollama is off or no model is set; 404 for an unknown message or one
    from a blocked sender; 422 when there is no text to translate (a picture, a
    reaction); 502 when the Ollama server fails (the detail is logged, never
    returned). A cached answer is returned without asking the model again.
    """
    settings = await AppSettingsRepository.get()
    model = settings.ollama_model.strip()
    if not settings.ollama_enabled or not model:
        raise HTTPException(status_code=409, detail="Translation is not configured")

    message = await MessageRepository.get_by_id(message_id)
    if message is None or _hidden_by_block_list(
        message, settings.blocked_keys or [], settings.blocked_names or []
    ):
        raise HTTPException(status_code=404, detail="Message not found")

    body = message_body(message.text or "", message.type).strip()
    if not body or message.mcoimg is not None or is_reaction_text(message.text):
        raise HTTPException(status_code=422, detail="Message has no text to translate")

    cached = await MessageTranslationRepository.get(message_id, request.target, model)
    if cached is not None:
        return cached

    try:
        result = await translate_text(
            base_url=settings.ollama_base_url, model=model, text=body, target=request.target
        )
    except Exception as exc:
        # The detail can carry the configured URL and upstream error text.
        logger.warning("Ollama translation failed for message %d: %s", message_id, exc)
        raise HTTPException(status_code=502, detail="Could not reach the Ollama server") from exc

    stored = await MessageTranslationRepository.put(
        message_id, request.target, model, result.text, result.same_language
    )
    if stored is None:
        raise HTTPException(status_code=404, detail="Message not found")
    return stored
