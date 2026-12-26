## Update 2026-12-26 (Event log export follow-ups)

Branch `fix/event-log-export-followups`. No migration.

### Event log

- CSV export: a formula behind a double quote no longer reaches a cell when a spreadsheet splits the file on the other separator.
- A refused import request no longer sends the file back in the error.
- JSON and Markdown exports are written off the event loop, so a large log does not hold up the rest of the app.
- The docs now say that importing an old backup after editing a note adds a second copy of that event.
