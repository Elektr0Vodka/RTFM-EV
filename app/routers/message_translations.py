"""Translate: machine-translate one stored message on demand.

Nothing is sent over RF. The message text goes to the model provider set for
unread summaries, and only when that feature is on with a model named.
Answers are cached per (message, target language, model) in
``message_translations``; deleting a message removes them (FK cascade).
"""

import logging

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

from app.mesh_names import name_listed
from app.models import Message, MessageTranslateRequest, MessageTranslation
from app.reaction_payloads import channel_sender, is_reaction_text, message_body
from app.repository import AppSettingsRepository, MessageRepository
from app.repository.message_translations import MessageTranslationRepository
from app.services.llm_client import LLM_ERROR_TEXT, LlmError, llm_config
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
    return bool(name and name_listed(name, blocked_names))


@router.post("/messages/{message_id}/translate", response_model=MessageTranslation)
async def translate_message(
    message_id: int, request: MessageTranslateRequest
) -> MessageTranslation | JSONResponse:
    """Translate a message into ``target`` with the configured model.

    409 when the feature is off or no model is set; 404 for an unknown message or one
    from a blocked sender; 422 when there is no text to translate (a picture, a
    reaction); 502 when the provider fails, with an ``LlmErrorCode`` as ``code``
    for a provider other than Ollama. A cached answer is returned without asking the model again.
    """
    settings = await AppSettingsRepository.get()
    config = llm_config(settings)
    if config is None:
        raise HTTPException(status_code=409, detail="Translation is not configured")
    model = config.model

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
        result = await translate_text(config=config, text=body, target=request.target)
    except Exception as exc:
        error = exc if isinstance(exc, LlmError) else LlmError("rejected")
        logger.warning(
            "Translation (%s) failed for message %d: %s",
            config.provider,
            message_id,
            exc if isinstance(exc, LlmError) else type(exc).__name__,
        )
        if config.provider == "ollama":
            raise HTTPException(
                status_code=502, detail="Could not reach the Ollama server"
            ) from exc
        return JSONResponse(
            status_code=502, content={"detail": LLM_ERROR_TEXT[error.code], "code": error.code}
        )

    stored = await MessageTranslationRepository.put(
        message_id, request.target, model, result.text, result.same_language
    )
    if stored is None:
        raise HTTPException(status_code=404, detail="Message not found")
    return stored
