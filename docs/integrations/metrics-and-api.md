# Metrics and API

## REST API

Every function of the web interface goes through a REST API under `/api`. Interactive API docs (FastAPI) are served at `/docs` on the same host and port, for a default local start http://localhost:8000/docs. With Basic auth on, the API is behind the same login.

## Prometheus metrics

`MESHCORE_METRICS_ENABLED=true` serves `GET /api/metrics` in the Prometheus text format (scrape it with `metrics_path: /api/metrics`). Without it the endpoint answers 404. It reads only what the app already has in memory and in its database; nothing goes over the air.

- `rtfm_radio_*`: whether a radio is connected, whether an operation holds the radio and how many wait, and the radio's own battery, noise floor, uptime, last RSSI/SNR, airtime and packet counters.
- `rtfm_contacts{type}`, `rtfm_channels`, `rtfm_messages{type}`, `rtfm_raw_packets`: what is stored.
- `rtfm_node_*{public_key,name}`: the newest telemetry of every tracked node (battery, noise floor, last RSSI/SNR, uptime, queue, packet and airtime counters, receive errors, age of the reading) and `rtfm_node_sensor{...,channel,sensor}` for each LPP sensor.
- `rtfm_mqtt_*{name,type}`: connected, published, failed and reconnects per MQTT integration.

Node names and public keys are labels. Keep the endpoint on a trusted network, or set `MESHCORE_BASIC_AUTH_USERNAME` / `MESHCORE_BASIC_AUTH_PASSWORD`, which also cover it.

## Debug snapshot

`GET /api/debug` (or **Settings > About and links > Open debug support snapshot**) returns a support snapshot for bug reports. `GET /api/debug/summary` returns the short diagnostics block shown in the same place. Both take `anonymize` (default `true`), which masks addresses, host names, account names and the radio's identity. See [Debug logs and bug reports](../troubleshooting.md#debug-logs-and-bug-reports).

## Backup and retention endpoints

Listed in [Backup, restore, data retention and upgrades](../backup-and-upgrade.md).
