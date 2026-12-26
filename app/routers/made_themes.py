"""Themes made in the theme editor or imported, stored per install.

A theme is a small file of typed values; ``app/theme_documents.py`` rebuilds it
before it is stored, so nothing else can be in here. Local only: nothing is sent
over RF, and no field can hold an address.
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request

from app.models import MADE_THEME_PREFIX, InterfaceSettings, MadeTheme
from app.repository import AppSettingsRepository
from app.repository.made_themes import MadeThemeRepository
from app.routers.settings import broadcast_shared_settings
from app.theme_documents import THEME_BYTES_MAX, ThemeError, parse_theme
from app.websocket import broadcast_event

MADE_THEME_MAX = 40

router = APIRouter(prefix="/themes/made", tags=["themes"])

_BODY = {
    "requestBody": {
        "required": True,
        "content": {"application/json": {"schema": {"type": "object"}}},
        "description": f"The theme file, at most {THEME_BYTES_MAX} bytes",
    }
}


async def _theme_in_body(request: Request) -> dict[str, Any]:
    """The checked theme file in the body. Reading stops at the size limit."""
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > THEME_BYTES_MAX:
            raise HTTPException(status_code=413, detail="The theme file is too large")
    try:
        return parse_theme(bytes(raw))
    except ThemeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


ThemeBody = Annotated[dict[str, Any], Depends(_theme_in_body)]


def _not_found() -> HTTPException:
    return HTTPException(status_code=404, detail="Theme not found")


def _changed() -> None:
    """Tell open browsers to read the themes again."""
    broadcast_event("made_themes", {})


@router.get("", response_model=list[MadeTheme])
async def list_made_themes() -> list[MadeTheme]:
    """Every made theme, oldest first."""
    return await MadeThemeRepository.list()


@router.post("", response_model=MadeTheme, openapi_extra=_BODY)
async def create_made_theme(theme: ThemeBody) -> MadeTheme:
    """Store a theme file. 409 at the limit, 413 too large, 422 not a usable theme."""
    made = await MadeThemeRepository.create(theme, MADE_THEME_MAX)
    if made is None:
        raise HTTPException(status_code=409, detail=f"At most {MADE_THEME_MAX} themes")
    _changed()
    return made


@router.put("/{theme_id}", response_model=MadeTheme, openapi_extra=_BODY)
async def update_made_theme(theme_id: str, theme: ThemeBody) -> MadeTheme:
    """Replace a theme."""
    made = await MadeThemeRepository.update(theme_id, theme)
    if made is None:
        raise _not_found()
    _changed()
    return made


@router.delete("/{theme_id}")
async def delete_made_theme(theme_id: str) -> dict[str, bool]:
    """Delete a theme. Where it is the shared theme, the one it builds on takes over."""
    made = await MadeThemeRepository.get(theme_id)
    if not await MadeThemeRepository.delete(theme_id):
        raise _not_found()
    settings = await AppSettingsRepository.get()
    if settings.interface_settings.theme == f"{MADE_THEME_PREFIX}{theme_id}":
        variants = made.theme["variants"] if made else {}
        version = variants.get("dark") or variants.get("light") or {}
        broadcast_shared_settings(
            await AppSettingsRepository.update(
                interface_settings=InterfaceSettings(theme=version.get("base"))
            )
        )
    _changed()
    return {"deleted": True}
