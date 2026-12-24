## Update 2026-12-24 (guard for LAN observers)

Branch: `feat/lan-observer-guard`. No migration, no visible change.

### LAN observers (preparation)

- Groundwork for reading an observer on your own network. What such an observer heard will only be shown in RTFM-EV: it is never transmitted and never sent to a broker, webhook, push service, phone app or another node. There is no setting to change that.
- This update only adds the guard that enforces it, before the feature itself exists: a check at every way out that refuses such data, counts the attempt and writes a log line without message content.
- Tests start every integration and compare every radio command, network connection and MQTT publish in the code with a reviewed list, so a new way out cannot be added unnoticed.
