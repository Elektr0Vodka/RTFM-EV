## Update 2026-12-24 (LAN observers)

Branch: `feat/lan-observers`. Migration `_200` (three new tables, nothing existing changes).

### LAN observers

- New page **Tools > LAN Observers**: status and settings of the observers on your own network, read from your own MQTT broker. Battery, noise floor, uptime, airtime, firmware, the settings each observer reports, a short history, and hints with the command to type when something is not set up (such as `mqtt.tx` not being on).
- Off by default. Fill in your broker, then add observers by public key or pick one that already sends to the broker. Only listed observers are read, and the radio RTFM-EV itself uses is always refused.
- RTFM-EV only reads: it never publishes to the broker, and what an observer reports is never sent over the radio or to any integration. A bridge set up on your own broker is outside what RTFM-EV can see or stop.
- The broker password is never returned by the API and is dropped when the broker address, the port or the protection changes.
- Messages are limited in size and rate, checked strictly, and what is refused is counted on the page.
- Packets from observers are not read yet.
