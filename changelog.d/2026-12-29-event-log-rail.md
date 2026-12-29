## Update 2026-12-29 (Event log: jump rail)

Branch: `feat/event-log-rail`. No migration. New endpoint `GET /api/event-marks/days`.

### Event log

- A long event list has the jump rail: a tick per day on the right edge, in the order of the list (newest or oldest first), with older days joined to months when there are many.
- Pointing at a tick shows the day and how many events it has. A click goes to the first event of that day. A day that was not loaded yet replaces the loaded part with one page from just before it, and **Show previous** loads what is above.
- The rail counts the whole filtered list, not only the loaded part.
- It needs a screen of 1024 px or wider and a mouse or touchpad, and follows the **Jump rail** setting.

### API

- `GET /api/event-marks/days?tz=` with the filters of `GET /api/event-marks` returns the events per local day.
