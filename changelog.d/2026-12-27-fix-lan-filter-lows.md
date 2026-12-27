## Update 2026-12-27 (filter statistics: dry runs, gaps and what is kept)

Branch: `fix/lan-filter-lows`. Migration `_215`.

### LAN observers

- In a dry run the page of an observer says "would have been dropped" and "would have saved" everywhere, not "dropped" next to "nothing is dropped".
- The graphs shade a dry run and have a gap where it went on or off. They also have a gap where one of two reports lacks a counter the other has, instead of a spike.
- With **Read filter statistics** off, what was stored before is no longer sent to the browser, and all of it, the newest report too, goes with **Keep history**.
- A long period is worked out on the server in at most a few hundred points, and a page that stays open only asks for the new ones. Removing old rows no longer reads the whole table.
- `GET /api/lan-observers/observers/{public_key}/filter-history` answers with drops per hour (`bucket`, `start`, `time`, `dry_run`, `dropped`, `forged`, `air_gate`) instead of the stored counters, and takes `after`.
- Receive-only is checked more strictly: a test lists what code outside the LAN observer package may use of it, and the newest status, settings and filter report name their source, so the outbound guard refuses them everywhere.

### SNMP page

- The same wording and shading for a repeater whose packet filter is in a dry run.
- The line about relaying less than it hears only shows while a rule really drops packets.

### Windows

- The advice for MQTT on Windows is now `--loop asyncio:SelectorEventLoop`. `--loop none` no longer selects an event loop that can use MQTT with current uvicorn. Docker and Linux need neither.
