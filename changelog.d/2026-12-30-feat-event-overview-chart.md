## Update 2026-12-30 (Event log: overview over time per category)

Branch: `feat/event-overview-chart`. No migration.

### Event log

- New tab **Overview** (`#event-log/overview`): the events over time, one row per category in its own colour and shape, with the number of events. A moment is a shape, a period a bar, and an event that is still going on runs up to now with a dotted end.
- It ignores **Hide this category on graphs and in lists of choices**: such a category is drawn like any other and carries **Hidden on graphs**. Events hidden one by one are drawn too, hollow or with a dashed line.
- Events too close together become one circle with their number, periods at the same time lie under each other, and what does not fit joins a bar with a number, so no event is hidden by another.
- Choose 30 days, 90 days (default), a year or everything; each browser remembers it. Categories without events in the period are named under the chart.
- Click an event to open it. A circle or bar with a number lists its events and leads to them in the **Events** tab, and so does the name of a category. Works with touch, keyboard and screen reader.

### API

- `GET /api/event-marks/timeline` (`start_ts`, `end_ts`): every event that touches the range, hidden ones included, oldest first, without notes and attachments.
