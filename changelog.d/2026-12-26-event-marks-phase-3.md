## Update 2026-12-26 (automatic events in the Event log)

Branch `feat/event-marks-phase-3`. Migration `_210`.

Nothing new is switched on.

### Event log

- New **Automatic** tab: the app can add events from what it already stores. Sources: firmware changes, radio settings changes, app updates, a radio added or replaced, Spam Guard lockdowns, the host repeater being armed, and six kinds of spam wave (new node burst, packet flood, direct message flood, copy wave, chatter wave, forged path starts). Each has its own switch, all off.
- Sources with stored data can look back up to 90 days and say first how many events that adds. Spam wave sources have a level you can change.
- Automatic events are labelled **Found by the app**, can be edited, hidden and deleted, and are not added again once deleted. Turning a source off removes nothing.
- At most 10 events per source per day; a source that fails shows its error on the tab.
- API: `GET /api/event-marks/sources`, `PUT /api/event-marks/sources/{id}`, `POST /api/event-marks/sources/{id}/preview`.
