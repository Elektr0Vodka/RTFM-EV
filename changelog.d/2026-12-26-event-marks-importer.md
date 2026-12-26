## Update 2026-12-26 (spam site history in the Event log)

Branch `feat/event-marks-importer`. No migration.

Nothing new is switched on, and nothing is fetched until you ask for it.

### Event log

- New optional source on the **Automatic** tab: **Spam site history**. It adds the spam waves a Dutch spam site has documented (packet spikes, direct message floods, copy waves, chatter waves, bursts of new nodes), from the site's `data.json`: fetched once a day from an address you type, or from a file you choose.
- You choose which waves and from which day. Only days and counts are read. The request is a plain `GET` that says nothing about your install.
- The events are ordinary ones about **Netherlands (spam site)**: edit, hide or delete them; a deleted one is not added again. Switching the source off removes nothing.
- API: `POST /api/event-marks/sources/spam_site/import`; `PUT /api/event-marks/sources/spam_site` also takes `url`, `kinds` and `from_day`.
