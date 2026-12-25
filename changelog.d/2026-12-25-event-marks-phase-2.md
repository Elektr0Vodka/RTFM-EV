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
- **Export** the events as JSON or CSV on the Event log page, and **import** such a file. Events that are already there are left out.
- API: `GET /api/event-marks/export`, `POST /api/event-marks/import`.
