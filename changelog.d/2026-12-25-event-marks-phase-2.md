## Update 2026-12-25 (event marks everywhere)

Branch `feat/event-marks-phase-2`. No migration.

Nothing new is switched on: graphs still show marks only where you switched them on.

### Event log and marks on graphs

- **Mark this moment**, in the flag button of a graph and in the large **+** graph, makes an event from the graph: click a moment or drag a period, and the time and the node are filled in.
- The large **+** graph now shows the marks, with their titles.
- A shared image or animation of a graph includes the marks, with a line that names them.
- The Mesh Health bars of new nodes show marks too. The advert scatter has no time axis, so it has none.
- Dashboard cards with a graph have **Event marks on this card** in their settings: as set on the graph, show or hide.
- New dashboard card **Recent events**.
- **Export** the events as CSV, JSON or Markdown on the Event log page (all of them, or what the filter shows), and **import** a CSV or JSON file. Events that are already there are left out.
- CSV is written with a **comma or semicolon** (semicolon by default in Dutch and German), every field quoted, and no cell reads as a formula with either separator.
- An import says what it created, what it moved to **Note** and how many rows it could not read. It takes files of up to 64 million characters and 20,000 events; a time without an offset counts as UTC.
- API: `GET /api/event-marks/export` (`sep`), `POST /api/event-marks/import`, `GET /api/event-marks?note_max=`.

### Event log: long notes and order
- A note can be 10,000 characters (was 2,000). The list shows it as typed, with line breaks and runs of spaces, in a fixed-width font; long notes fold, with **Show the whole note**. Blank lines around a note are removed, the indentation of its first line is kept.
- **Order** on the Event log: newest first (default) or oldest first, by start time and across categories, remembered per browser. `GET /api/event-marks` takes `order=asc|desc`.
- **Manage categories** in the event form opens the category settings (add, edit, delete) without losing the form; the note field is resized by dragging it taller.
- An Event log row now reads: category and date/time, title, **About** (what it applies to), note.
