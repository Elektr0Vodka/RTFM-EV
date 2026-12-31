## Update 2026-12-30 (Event log: filter, place in the sidebar, import result)

Branch: `fix/event-log-richard`. No migration.

### Event log

- The **Category** filter of the list no longer offers hidden categories. One stays listed while it is the chosen one, and its events still show under **All**.
- The Event log moved from the **Monitor** group of the sidebar to **Library**. Its address (`#event-log`), a saved tool order and hidden tools are unchanged; with a saved order it takes the place that order gives it among the Library tools.
- After an import the page says how many rows had a time with its own offset or in Unix seconds, so the zone chosen under **Import: times without an offset are in** was not used for them. A JSON file as this app exports it is not counted. How times are read did not change.

### API

- `POST /api/event-marks/import` also answers `zone_unused`, that number of rows.
