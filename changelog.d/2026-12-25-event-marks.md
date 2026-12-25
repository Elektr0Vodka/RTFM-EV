## Update 2026-12-25 (event log and marks on graphs)

Branch `feat/event-marks`. Migration `_203` (tables `event_categories` and `event_marks`).

After the update everything looks as before: no event, no mark and no extra button until you add an event yourself. Nothing is recorded by itself, no new connection is made and nothing is sent over the radio.

### Event log

- New page **Monitor > Event log**: write down a firmware update, a new antenna or an outage, as a moment or a period, about the whole install, one node, one channel or one own radio. Filter by category, subject and time; edit, hide and delete.
- Seven built-in categories (Firmware, Radio settings, Hardware, Spam, Outage, App update, Note) that can be recoloured and hidden, and your own categories.

### Graphs

- Graphs with a time axis can show the events as marks: a line with a flag for a moment, a shaded band for a period, one mark with a count when several are close together. Hover or tap for the details, click to open the event.
- A flag button beside the **+** switches marks on per kind of graph and picks the categories. It appears once there is an event, and is off at first.
- An event about one node shows on the graphs of that node and on graphs of the whole install, never on those of another node.
- The marks are also a list of buttons after each graph for the keyboard and screen readers. Every category has its own shape besides its colour, and the colours follow the theme and the colourblind mode.

### Settings

- **Settings > Appearance and accessibility > Event marks on graphs** (also a tab of the page): the master switch, a switch for all graphs, and the categories. Shared by all your browsers unless you tick **This device only**.

### API

- `/api/event-marks` and `/api/event-marks/categories`, and the WebSocket event `event_marks`.
