"""Decide whether a newly heard node should be skipped (not stored as a contact).

Used by every ingest path that creates contacts from the air: adverts
(``packet_processor._process_advertisement``), the radio's NEW_CONTACT push
(``event_handlers.on_new_contact``) and the radio's own contact table
(``radio_sync.sync_contacts_from_radio``). Only applies to nodes not yet stored;
existing contacts always keep updating.
"""

from typing import Literal

from app.models import AppSettings

SkipReason = Literal["type_blocked", "no_location"]


def has_location(lat: float | None, lon: float | None) -> bool:
    """True when the advert carries a usable location. 0,0 counts as none."""
    if lat is None or lon is None:
        return False
    return not (lat == 0.0 and lon == 0.0)


def should_skip_new_contact(
    contact_type: int, lat: float | None, lon: float | None, settings: AppSettings
) -> SkipReason | None:
    """Return why a new node of this type should be skipped, or None to keep it."""
    if contact_type in settings.discovery_blocked_types:
        return "type_blocked"
    if contact_type in settings.discovery_require_location_types and not has_location(lat, lon):
        return "no_location"
    return None
