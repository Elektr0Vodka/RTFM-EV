# Event log attachments: build plan

**Spec:** [2026-12-28-event-attachments-design.md](2026-12-28-event-attachments-design.md).
Worked test first, one task after the other.

**Architecture:** rows in a table of their own, files in a folder next to the
database. One module knows the disk, one the rows. Every way an event is deleted
calls the same function in its own transaction and removes the files after it.

## Global constraints

- Defaults 25 MB, 20 attachments, delete files on. Ranges 1 to 1000 and 1 to 100.
- A location is one line of 1 to 2,000 characters, without control characters.
- Folder `<database file>.attachments/`. No new dependency, no environment variable.
- Texts in English, Dutch and German. No em dashes.

## Task 1: disk, rows and migration

Files: `app/services/event_files.py`, `app/repository/event_attachments.py`,
`app/migrations/_217_create_event_attachments.py`, models in `app/models.py`,
`tests/conftest.py`, `tests/test_migrations/conftest.py`,
`tests/test_migrations/test_migration_217.py`, `tests/test_event_attachments.py`.

- `event_files.folder() -> Path`, `safe_name(name) -> str`,
  `media_type(head: bytes, name: str) -> str`,
  `save(chunks: AsyncIterator[bytes], name: str, max_bytes: int) -> SavedFile`
  (raises `TooLarge`, `EmptyFile`), `remove(names) -> None`,
  `missing(names) -> set[str]`.
- `EventAttachmentRepository`: `settings()`, `save_settings()`, `usage()`,
  `add()` (raises `TooMany`), `get()`, `remove()`.
- `attach(conn, events)` fills `EventMark.attachments`;
  `drop_unowned(conn) -> list[str]` deletes rows without a live event and
  returns the files to delete, none when the setting is off.

## Task 2: API and every way an event is deleted

Files: `app/routers/event_marks.py`, `app/repository/event_marks.py`,
`app/repository/event_sources.py`.

- `GET|PUT /event-marks/attachment-settings`
- `POST /event-marks/{id}/attachments/location` with `{location}`
- `POST /event-marks/{id}/attachments/file`: the raw body, the name
  percent-encoded in `X-File-Name` (not in the address, so not in access logs)
- `GET|DELETE /event-marks/{id}/attachments/{attachment_id}`
- Refusals carry `code`: `too_large` (413), `too_many` (409), `empty` (422),
  `disk_full` (507).
- Tests: delete, remove import, remove a source's events, tombstone, setting off,
  an automatic event becomes edited.

## Task 3: export and import

File: `app/event_transfer.py`. JSON key `locations` (list), CSV column
`locations` (one per line in the cell), Markdown list with file names.

## Task 4: form, overview and settings

Files: `frontend/src/components/eventLog/EventAttachments.tsx` (list and form
fields), `AttachmentSettings.tsx`, `EventDialog.tsx`, `EventLogView.tsx`,
`EventOrigin.tsx`, `EventSources.tsx`, `EventMarksSettings.tsx`, `api.ts`,
`types.ts`, the three locales, `frontend/src/test/eventAttachments.test.tsx`.

## Task 5: docs

`docs/features/event-log.md`, `docs/backup-and-upgrade.md`, `docs/security.md`,
`app/AGENTS.md`, `frontend/AGENTS.md`, the user guide in three languages, a
changelog fragment and a what's-new stop.

## Task 6: prove it

Lint, types and touched tests. Then a running app without a radio: both kinds,
both themes, phone width, the gateway.

## Review focus

- The connection drops halfway an upload: no partial file and no row.
- A file name with `../`, quotes, only dots or non-Latin letters: stored inside
  the folder, downloaded under its own name.
- An HTML page named `photo.png`: downloaded, not shown as a page.
- Two uploads at the same moment at the limit: the event does not go over it.
- **Save** pressed again after a failed file: the event is not added twice.
