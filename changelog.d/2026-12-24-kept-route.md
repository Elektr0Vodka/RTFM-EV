## Update 2026-12-24 (keep or forget a contact's route)

Branch: `feat/kept-route`. Migration `_196` (five columns on `contacts`).

### Contacts

- **Keep this route** on the contact page: when the radio replaced your routing override with a new route, or the last flood retry of a direct message cleared it, the app writes the override back to the radio. At most once a minute per contact, only while the radio is connected and has the contact in its table. It is off until you tick it, and nothing is transmitted.
- The contact page shows the hops of an override, when the radio last replaced it, when it was written back, and where the route came from (set by you, a reply, a path discovery, or unknown). Overrides and learned routes from before this update have no recorded date or origin.
- **Forget route** clears the route on the radio, the override and the learned route, so the next message goes by flood once and the reply teaches a new route. It needs a connected radio.
- New endpoints: `POST /api/contacts/{public_key}/keep-route` and `POST /api/contacts/{public_key}/forget-route`.
- Not tried on a real radio.

### Tests

- The migration tests count the migrations in the checkout, so branches with reserved numbers can be tested before the numbers in between are merged.
