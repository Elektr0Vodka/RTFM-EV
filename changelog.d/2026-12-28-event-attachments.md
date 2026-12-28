## Update 2026-12-28 (attachments in the Event log)

Branch `feat/event-attachments`. Migration `_217` (tables `event_attachments` and `event_attachment_settings`).

### Event log

- An event can have attachments, under the note in the form and in the list. **Add file** copies a file to the server; **Add location** stores a web address or a path as text. Both are optional.
- Pictures, PDF and plain text open in a new tab, everything else is downloaded. A web address opens with a click, a path has a copy button.
- Settings on the tab **Categories and marks**: the largest file (25 MB), the number per event (20), and whether uploaded files are deleted together with the event (on).
- JSON and CSV exports carry the locations, and an import reads them back. The CSV has a new last column, `locations`.

### Backup

- Uploaded files are not in the database but in a folder next to it, `data/meshcore.db.attachments` by default. A database backup does not contain them: copy that folder too.

### API

- `GET/PUT /api/event-marks/attachment-settings`, `POST /api/event-marks/{id}/attachments/file` and `/location`, `GET/DELETE /api/event-marks/{id}/attachments/{attachment_id}`. Events have a new field `attachments`.
