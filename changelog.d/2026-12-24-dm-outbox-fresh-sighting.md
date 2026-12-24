## Update 2026-12-24 (Send later: released on a fresh sighting)

Branch: `fix/dm-outbox-fresh-sighting`.

### Chat

- **Send later, "when heard again":** a waiting message is released only on a fresh sighting of the contact. That is a new direct message from the contact, or an advert that is newer than the adverts already received from it. For a contact with no stored advert, the advert's own time has to be later than the moment the message was queued.
- **Send now** and messages set for a time work as before. No migration.
