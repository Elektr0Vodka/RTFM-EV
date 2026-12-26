## Update 2026-12-25 (tracker reports and the TAK Stream)

Branch: `fix/tracker-reports`. Migration `_206`.

### Map

- Tracker reports that carry no proof of their sender are now off by default and shown as unverified. This is about the older MeshCoreNG Location packets (payload type 0x0D): they stay named in the packet feed, and show as trackers only after you switch on **Settings > Map > Trackers sent without a key**. The switch is off on a new install and after this update. With it on, their popup says **Sent without a key: the sender is not verified**, a report without a name shows its node id, and at most 60 different trackers per hour and one fix per tracker every 30 seconds are taken.
- MeshCoreNG tracker reports with a position that is not a place on the globe are left out, and control characters are dropped from a tracker's name. This also holds for reports sent on the MeshCoreNG tracker channel, which work as before.

### TAK Stream

- Tracker reports sent without a key are not passed on, and they do not stand in for a tracker on a channel that uses the same node id.
- On the map a tracker without a key is a tracker of its own: an open ring whose name ends in a question mark, with its own legend row. With the switch off, ones stored earlier are left off the map too.
- A tracker or map object keeps the id it was shared with unless that id is one RTFM-EV uses for its own markers, is longer than 128 characters or holds white space other than a plain space; it then gets an id of RTFM-EV's own, at most 128 characters long.
- Cursor-on-Target tasking types (`t-...`) are not passed on; they are messages to a client, not items on a map.
- A stale time of a map object is kept within a year. Speed and course must be finite numbers. An item that cannot be written is left out, and the rest of the picture still goes out. A map object whose type is not a Cursor-on-Target type goes out as an unknown ground item.

### Docs

- `docs/integrations/tak.md` says who can send tracker positions, where the switch is and what the stream cleans; the in-app guide has it in three languages.

### API and database

- Setting `keyless_tracker_reports` (`GET` / `PATCH /api/settings`).
- Migration `_206`: one column on `app_settings`, off for everybody.

Not tried against ATAK, WinTAK or a real MeshCoreNG tracker; checked with crafted packets in the tests.
