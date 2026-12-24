"""Optional cleanup of contacts nobody used (``contact_cleanup_enabled``, off by default).

Runs with the retention prune. A contact goes only when it was not heard for
``CLEANUP_UNHEARD_DAYS`` and nothing shows that someone used it; the full list
of what protects a contact is on ``ContactRepository.unused_contact_keys``.
Removal takes the contact row and what was observed about the node, so a later
advert of it makes a new contact. Messages are never removed.
"""

import asyncio
import logging

from app.repository.contacts import CLEANUP_UNHEARD_DAYS, ContactRepository
from app.websocket import broadcast_event

logger = logging.getLogger(__name__)

DAY_SECONDS = 86400
# Most contacts removed in one run; the next run goes on.
MAX_REMOVED_PER_RUN = 5000
BATCH_SIZE = 200


async def cleanup_unused_contacts(now: int) -> int:
    """Remove unused contacts not heard for 30 days. Returns how many went."""
    unheard_before = now - CLEANUP_UNHEARD_DAYS * DAY_SECONDS
    removed = 0
    after_key = ""
    while removed < MAX_REMOVED_PER_RUN:
        keys, last_key = await ContactRepository.unused_contact_keys(
            unheard_before=unheard_before, after_key=after_key, limit=BATCH_SIZE
        )
        if last_key is None:
            break
        after_key = last_key
        for key in keys:
            if await ContactRepository.purge_unused(key, unheard_before=unheard_before):
                removed += 1
                broadcast_event("contact_deleted", {"public_key": key})
        # Let reception run between batches.
        await asyncio.sleep(0)
    if removed:
        logger.info("Contact cleanup removed %d unused contacts", removed)
    return removed
