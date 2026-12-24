## Update 2026-12-24 (limits on what received packets cost and change)

Branch: `fix/ingest-hardening`. Migration `_198`.

### Adverts

- Adverts older than the newest one already seen from a node are now ignored, as the firmware does: such an advert changes nothing on the contact (name, type, position, last heard, paths). The packet is still stored and counted. A further copy of the same advert counts for two minutes after the first one, so the paths of a flooded advert are still collected.
- A node whose clock was set back (for example after a restart) is left out until its clock passes the stored time. Its contact page then shows **Adverts from this node are being left out** with both times, and **Accept its adverts again** forgets the stored time. The room clock notice keeps working for such a room.
- A stored advert time more than a day ahead of this server's clock (a node whose clock ran ahead and was corrected) is put right by itself: the next advert of that node with a time within a day of this server's clock is taken. Only while the nodes heard lately carry about the same time as this server; the migration leaves such a time empty instead of carrying it over.
- Advert parsing now reads only the part of an advert that its signature covers.
- New contacts made from adverts are limited per hour (default 500, `0` for no limit, Settings > Data and storage > **New contacts**). A node that is left out is added when a later advert of it arrives. Contacts you already have are always updated.
- Optional cleanup, off by default: **Remove unused contacts that were not heard for 30 days**. It runs with the retention prune and never removes a contact with a favourite mark, a message, a nickname, notes, a kept route or any other data or setting you made for it (the full list is in the docs).

### Direct messages and routes

- Decrypting direct messages now costs the same however many contacts are stored: the shared secret per contact is kept, and a received message or returned path is tried against at most 64 contacts (favourites first, then contacts you exchanged direct messages with, then the most recently heard).
- Looking for old direct messages when a new contact appears is now rate limited: new contacts are collected for half a minute and searched in one pass, with five minutes between passes, and the search waits while many new contacts arrive. A search you start yourself runs at once.
- A repeated route update no longer replaces a working route: a returned path that was received before changes nothing, and one that does not answer a message of yours does not replace a route that delivered a message in the last 10 minutes.

### Mesh Health

- The Adverts tab has **Reception limits**: new contacts in the last hour against the limit, new nodes not added, adverts and route updates left out, and the state of the search for old direct messages. Counted since the app started.

### Logs

- Repeated packet warnings are rate limited (five lines a minute, then one line with the count), and the two advert warnings name the node, the packet and its length instead of writing the whole packet.

### API and database

- `GET /api/packets/mesh-health/ingest-limits`, `POST /api/contacts/{public_key}/advert-clock/reset`.
- Settings `advert_new_contacts_per_hour` and `contact_cleanup_enabled`.
- Migration `_198`: four columns on `contacts`, two on `app_settings`, and four indexes. It fills the newest advert time per contact from the stored adverts, and builds one index over the stored packets, which takes a moment on a large database.
- Not tried on a real radio; checked with crafted packets on a radio-less backend.
