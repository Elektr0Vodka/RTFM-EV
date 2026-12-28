## Update 2026-12-28 (Event log: choose the time zone of an import)

Branch: `feat/event-import-time-zone`. No migration.

### Event log

- **Import: times without an offset are in** says how to read times in a CSV or JSON file that do not name their zone: UTC (as before, and still the default), your own time zone with summer and winter time, or a fixed offset from UTC-12:00 to UTC+14:00. This browser remembers the choice.
- A time with its own offset keeps it, so files exported by this app come in as before.

### API

- `POST /api/event-marks/import` takes `tz`, an IANA name or `+hh:mm`. Left out it is UTC; an unknown one is refused with a 422.
