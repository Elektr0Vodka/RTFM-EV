## Update 2026-12-26 (automatic events in the Event log)

Branch `feat/event-marks-phase-3`. Migration `_210`.

Nothing new is switched on.

### Event log

- New **Automatic** tab: the app can add events from what it already stores. Sources: firmware changes, radio settings changes, app updates, a radio added or replaced, Spam Guard lockdowns, the host repeater being armed, and six kinds of spam wave (new node burst, packet spike, direct message flood, copy wave, chatter wave, forged path starts). Each has its own switch, all off.
- Sources with stored data can look back up to 90 days and say first how many events that adds. Spam wave sources have a level you can change.
- Automatic events are labelled **Found by the app**, can be edited, hidden and deleted, and are not added again once deleted. The app never changes a title or note you edited, or a start or end you set. Turning a source off removes nothing.
- A lockdown, an armed host repeater and a wave still going on have no end until they are over; they show as still going on and are drawn up to now.
- At most 10 events per source per day, and 30 per day for the spam and host repeater sources together; the tab says when a limit left something out, and when a source failed.
- Export files say whether a period was still going on (CSV has a new column `ongoing`), so importing one later does not add it twice. An imported open period becomes a moment without an end.
- Saving an event from the edit dialog sends only what you changed.
- API: `GET /api/event-marks/sources`, `PUT /api/event-marks/sources/{id}`, `POST /api/event-marks/sources/{id}/preview`.
