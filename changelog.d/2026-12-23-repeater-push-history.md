## Update 2026-12-23 (pushed telemetry in the repeater history graph)

Branch: `feat/repeater-push-history`.

### Repeaters

- The **Telemetry history** graph on the repeater dashboard now includes readings the repeater pushed by itself (Live telemetry push, firmware 1.19+) and separate LPP sensor fetches. They show under the sensor buttons (Voltage Ch1, Current Ch2 and so on), in the sample count and in the CSV. The status metrics (voltage, noise floor, packets, errors, uptime, neighbours, regions) still plot status snapshots only.
- With only pushed readings stored, the graph opens on the first sensor instead of an empty voltage graph. It reads new readings from the database every 5 minutes; nothing is transmitted.
- Not tried against a real 1.19 repeater. No migration.
