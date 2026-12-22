## Update 2026-12-22 (set a location when adding a contact)

Branch: `feat/contact-add-location`.

### Contacts

- **Add channel/contact > Contact** has an optional latitude and longitude. Type them, paste a `lat, lon` pair, or pick the spot on a map. It is saved as the contact's manual location, so a position the node advertises itself still comes first. Leaving the fields empty keeps the location of a contact you already have. Nothing is transmitted.
- API: `POST /api/contacts` accepts `manual_lat` and `manual_lon` (both or neither; `0,0` counts as neither). No migration.
