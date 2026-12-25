## Update 2026-12-25 (event marks: small fixes)

Branch `fix/event-marks-followups`. No migration.

### Event log and marks on graphs

- A deleted or changed event no longer stays on the graphs when the browser could not read the events again right away: the next graph or zoom reads them.
- The **To** date of the Event log takes the whole day, also on the two days a year that the clock changes.
- Switching one category off on a graph no longer fixes the others there. They keep following their "Shown by default" setting, and a new category shows up. A choice of categories per graph made before this update is forgotten once; whether marks are on is kept.
- One menu or card of marks is open at a time, and Escape first closes the event that is on top.
- API: a number that the database cannot hold is refused with 422 instead of an error 500. Two changes of the same event at the same time both stay, and a category that was deleted meanwhile gives a 404.
