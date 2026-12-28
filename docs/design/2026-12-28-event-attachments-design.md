# Event log attachments

Date: 2026-12-28. Status: approved 2026-12-28, with the limits and the
deletion of files made into settings.

## Intent and why

Richard asked for a way to add an attachment to an event in the Event log. The
file must not go into the database. The database only holds where it is. The
place for it is under the note, both in **Add event** and in the overview.

EV added: do not limit it to a URL, and make it optional.

The files are probably on Richard's PC or on a network location (EV's reading,
not confirmed by Richard).

## Goals

- An event can have attachments. None is needed, and an event without one looks
  the same as today.
- An attachment is one of two kinds:
  - **File:** picked in the browser, from the PC or a network drive. The server
    keeps a copy in a folder on disk.
  - **Location:** a web address or a path, stored as text. Nothing is copied.
- One event can have several, of both kinds.

## Not in this version

- Reading files from a network share mounted on the server (approach 3 below).
- Thumbnails, drag and drop, pasting a picture.
- Attachments on the hover card of a graph mark or on the **Recent events** card.
- Uploaded files inside the database backup or an export.

## Constraints

- A browser does not open `file://` links or network paths from a web page, and
  the server cannot see the disk of a user's PC. So a path can be shown and
  copied, not opened.
- RTFM-EV can run with several radios, each with its own database. Two databases
  can be in the same folder, so the attachments folder is named after the
  database file.
- Anyone who can open the app can add events, so also upload files. Access is
  what `docs/security.md` describes. This adds no login of its own.

## Approaches

1. **Upload and location (chosen).** Covers files on the PC and on the network,
   and the user picks per attachment. Uploaded files take server space, and a
   path cannot be opened with a click.
2. **Location only.** The smallest build and nothing is copied, but a path never
   opens and breaks when the file moves.
3. **The server reads a mounted share.** Files open without a copy, but every
   install needs setup, files on a PC are not covered, and it needs the most
   security checks. It can be added later as a third kind.

## What the user sees

**Add event and edit event**, directly under the note:

```
Attachments
  antenna.jpg  (2.1 MB)                          [x]
  \\nas\mesh\photos\roof.jpg                     [x]
  [Add file]  [Add location]
  Files are copied to the server. They are not part of the database backup.
```

- **Add file** opens the file picker, for one or more files.
- **Add location** opens a text field. It takes one line of up to 2,000
  characters.
- Adding and removing take effect with **Save**. **Cancel** changes nothing.
- When the event is saved but a file fails, the form stays open, says which file
  failed and why, and a second **Save** retries only that file. It does not add
  the event twice.

**Overview**, directly under the note, only when there are attachments:

```
Attachments
  antenna.jpg  (2.1 MB)                 opens in a new tab
  https://example.com/datasheet.pdf     opens in a new tab
  \\nas\mesh\photos\roof.jpg            [Copy]
```

- Only a location that starts with `http://` or `https://` is a link. Everything
  else is text with a **Copy** button, also `file://` and `javascript:`.
- A file that is gone from the disk is listed as **File is missing**, without a
  link.

**Deleting an event** also deletes its uploaded files, unless the setting below
is off. The question before it says what happens to them. The same goes for
**Remove this import**, **Remove its events** and removing one attachment. The
original on the PC or network is never touched.

**Settings**, in the block **Event marks on graphs** (also the tab **Categories
and marks**), for the whole install because the server applies them. RTFM-EV has
no user accounts.

| Setting | Default | Range |
| --- | --- | --- |
| Largest file | 25 MB | 1 to 1000 MB |
| Attachments on one event | 20 | 1 to 100 |
| Delete uploaded files together with the event or attachment | on | on or off |

A lower limit counts for what is added from then on. An event that already has
more keeps them.

## Storage

- Migration `_217` adds the table `event_attachments`: id, event id, kind
  (`file` or `location`), the location text or original file name, the name on
  disk, size, type and time added. `_217` was free on 2026-12-28. Check again
  before the merge.
- Files are in `<database file>.attachments/`, so
  `data/meshcore.db.attachments/` by default. The folder is made at the first
  upload. No new environment variable.
- The name on disk is a random part and the original name reduced to letters,
  digits, dots, dashes and underscores. So a file kept after its event is gone
  can be recognised, and a name cannot point outside the folder.
- Rows and their event are removed in one transaction, and the files after it.
  With the setting off, the rows go and the files stay. Only files that had a
  row are deleted. There is no sweep for unknown files, because that could
  delete files that a newer backup still needs.

## Limits

- The two limits are settings, see above.
- Any file type is accepted, but an empty file is refused.
- An upload over the limit stops while it is read, and leaves no partial file.
- A full disk gives a clear message.

## Safety of uploaded files

An uploaded web page or SVG that opens inside the app could run a script with
the app's access. So:

- PNG, JPEG, GIF, WebP and PDF open in the browser, and plain text opens as
  plain text. Everything else is downloaded, including HTML and SVG.
- The server decides the type itself and does not trust the one the browser
  sends.
- Web links open without handing over the app's address or window.

## Effect on what exists

- **Automatic events.** Adding or removing an attachment counts as an edit, like
  a changed note. The source then stops updating the title and note, and does
  not merge the event away.
- **Export.** JSON and CSV carry the locations, and import reads them back.
  Uploaded files are left out. Markdown lists locations and file names. Files
  from older versions still import, and the format version does not change.
  Attachments do not count when an import looks for duplicates.
- **Backup.** `docs/backup-and-upgrade.md` says to copy the attachments folder
  too. After a restore without it, the events are complete and their files show
  as missing.
- **Several radios.** Deleting a radio with its data deletes its own folder, so
  its attachments too.
- **Radio.** Nothing is sent over RF, and the server never fetches a location.

## Left to the builder

- The API routes, how files are streamed, and the exact texts.
- Whether graph requests carry the attachments or the form reads them on open.

## Done when

- Backend tests cover: upload, the limits, the type rules, a file name with
  `../`, a missing file, every way an event is deleted, the merge of automatic
  events, and an export and import round trip.
- Frontend tests cover: both kinds in the form and overview, **Cancel**, a
  failed upload with a retry, and a location that must not become a link.
- It is tried in a running app without a radio, in the default and the MCEU
  theme and at phone width.
- Uploading also works through the gateway with several radios.
- Texts are in English, Dutch and German. The user guide (three languages),
  `docs/features/event-log.md`, `docs/backup-and-upgrade.md`, `docs/security.md`
  and `app/AGENTS.md` are updated, with a changelog fragment and a what's-new
  stop.

**Open risk.** Upload through Home Assistant ingress has not been checked. It
may have its own size limit. If it cannot be tested, the change says so.
