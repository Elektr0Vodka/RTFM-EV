## Update 2026-12-08 (Dashboards: entity cards)

Branch `feat/dashboards-entity-cards`. No migration and no backend change.

### Dashboards
- **Entity cards** in the card catalog: **Value**, **Gauge**, **Graph** and
  **Status**. Each shows one metric of one node, or of your own radio. The
  card settings pick the node (search by name or key prefix, at most 50 rows
  shown, or **Own radio**), the metric, and a label.
- **Metrics** come from data RTFM-EV already stores: LPP sensors from contact
  telemetry (per channel), repeater telemetry (repeaters only), SNMP values,
  last heard, Node watch alerts, and the SNR and RSSI of packets a repeater or
  room server relayed (relay reception history). Own radio: battery, noise
  floor, TX and RX airtime, RX errors, packets per hour (default radio).
- **Value** shows the newest reading with unit and age; **Gauge** a half-circle
  scale (own min/max or the metric's usual range) that turns amber outside the
  thresholds; **Graph** the metric over the dashboard's or its own time range,
  with the zoom and "+" panel of the other charts; **Status** OK, Warning or
  Stale (newest reading older than a set number of minutes).
- **Read-only**: entity cards and their settings only send GET requests to
  this server. They never ask a node for telemetry and never poll SNMP. Cards
  on the same node share one request per source. With nothing stored, a card
  links to where collection is switched on (the node's info page, its SNMP
  page, or the sensor).
- **Sharing**: a card stores the node's public key and name. On an install
  that does not know the key it shows "Node not known on this install" with
  the name; the settings search starts with that name.
- **Docs**: README and the user guide (English, Dutch, German).
