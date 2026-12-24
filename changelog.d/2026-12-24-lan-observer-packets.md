## Update 2026-12-24 (packets of LAN observers)

Branch: `feat/lan-observer-packets`. Migration `_201` (two new tables, three settings columns).

### LAN observers

- RTFM-EV can also read the packets your own observers hear and send. New switch **Read packets** under Broker on the LAN Observers page, off by default, with a limit in days (3) and in number of reports (100,000).
- A report is refused when it holds no readable packet or when its hash does not fit the packet. Packets are limited to 10 per second per observer after a burst of 200, and stored in batches.

### Packets

- **Source** on the Live feed and History: **My radio** (always the start), **LAN observers** or **Both**. Rows of an observer are marked with its name, with what it sent itself, and with **Also my radio** when your own radio received the packet too.
- The details of a packet of your own radio show **Also reported by** when LAN observers reported the same packet, with hops, RSSI and SNR.
- Packets of LAN observers stay in RTFM-EV. They have their own details without analyzer links, sharing or sending, cannot be selected, and are left out of the CSV and pcapng export. They do not count in statistics, Mesh Health, Spam Guard, the map or the node lists.

### API

- `GET /api/lan-observers/packets`, `POST /api/lan-observers/lookup`, and `POST /api/packets/known`, which says for at most 200 packet hashes per call which ones your own radio received.
