## Update 2026-12-26 (filter statistics of LAN observers)

Branch: `feat/lan-filter-topic`. Migration `_214`.

### LAN observers

- New switch **Read filter statistics** under **Broker**, off by default. With it on, RTFM-EV also reads the `filter` reports of the repeaters on your list. Without it, the topic is not subscribed to.
- The page of an observer has a part **Packet filter**: whether the filter is on, what it dropped in total and per rule, the send time saved, and the rules **Made-up hops** and **Airtime gate** with their settings, in the same words as the SNMP page. **unknown** is a value the firmware does not report, never 0.
- Graphs of drops per hour, kept as long as **Keep history**. A restart or cleared statistics give no point instead of a dip.
- Receive-only, like everything of LAN observers: the numbers show on that page and go to no radio, broker, integration or export. Patterns, names, channels, paths and keys in a report are not stored.
- `GET /api/lan-observers/observers/{public_key}/filter-history`; `filter` per observer and `read_filter` in the settings of `/api/lan-observers`.
- `scripts/demo/fake_lan_observer.py` sends invented filter reports, one with and one without the two newest rules.
