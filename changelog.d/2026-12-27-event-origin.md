## Update 2026-12-27 (Event log: imported events apart from your own)

Branch: `feat/event-origin`. No migration.

### Event log

- **Added by** filters the list on where events come from: you, an import of a file (each import by its date), the spam site, or another automatic source. The export of **What the filter shows** follows it.
- Events from a file are labelled **Imported**, those of the spam site **Spam site** (was **Found by the app**).
- **Remove this import** takes out everything one import added, after a question. Your own events and other imports stay. With an automatic source chosen, **Remove its events** is there as well.
- Events imported before this update were stored as typed by you and cannot be told apart any more.

### API

- `source` on `GET /api/event-marks` and `/api/event-marks/export`; `GET /api/event-marks/imports`, `DELETE /api/event-marks/imports/{id}`. The `source` of an imported event is `import:<id>`, was `manual`.
