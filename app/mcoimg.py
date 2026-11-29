"""Picture info for a chat row: one entry point for every MCOimg version we draw.

A stored datagram payload starts with its ``subtypeVersion`` byte (``0x13``
MCOimg v3, ``0x14`` MCOimg v4); text carries ``im3:`` or ``im4:`` tokens.
"""

from __future__ import annotations

import base64
import re
from functools import lru_cache

from app import mcoimg_v3, mcoimg_v4
from app.mcoimg_v3 import McoImgError, base91_decode

_IM4_TEXT_RE = re.compile(r"^(?:[^\n]{0,64}?: )?im4:([" + mcoimg_v3._BASE91_CLASS + r"]+)\s*$")


@lru_cache(maxsize=512)
def _render_v4(body: bytes) -> dict:
    decoded = mcoimg_v4.decode_body(body)
    document = decoded.document
    svg = mcoimg_v4.render_svg(document)
    return {
        "width": document.width,
        "height": document.height,
        "profile": mcoimg_v3.PROFILE_NAMES[document.profile],
        "container": "mixed" if document.mixed else "vector",
        "image_id": decoded.image_id,
        "svg_base64": base64.b64encode(svg.encode("utf-8")).decode("ascii"),
        "reply_to": decoded.target_name,
    }


def _describe_v4(body: bytes, source: str) -> dict:
    info: dict = {"format": "mcoimg_v4", "source": source, "ok": False, "byte_length": len(body)}
    try:
        info.update(_render_v4(body))
        info["ok"] = True
    except Exception:  # noqa: BLE001 - any decoder fault must stay a placeholder
        pass
    return info


def describe_for_message(text: str | None, app_payload: bytes | None) -> dict | None:
    """Picture info for a message, or None when it is not a picture. Never raises."""
    if app_payload:
        if app_payload[0] == mcoimg_v4.SUBTYPE_VERSION:
            return _describe_v4(bytes(app_payload[1:]), "datagram")
        if app_payload[0] != mcoimg_v3.SUBTYPE_VERSION and "[image] MCOimg" not in (text or ""):
            return None  # a datagram this build does not draw
    elif text and "im4:" in text and (match := _IM4_TEXT_RE.match(text)):
        try:
            body = base91_decode(match.group(1))
        except McoImgError:
            return None
        return _describe_v4(body, "text")
    return mcoimg_v3.describe_for_message(text, app_payload)
