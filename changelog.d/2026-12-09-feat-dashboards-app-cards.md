## Update 2026-12-09 (Dashboards: app cards)

Branch `feat/dashboards-app-cards`. No migration, no new dependency.

### Dashboards
- **Seven app cards** in the card catalog, all read-only:
  - **Packet types**, **Request volume** and **Spam & bots trend**: the
    Mesh Health charts. They follow the dashboard's time range (custom ranges
    included) or a range of their own; windows of an hour or less refresh
    every 30 seconds. Packet types splits by type, route or hash size, as
    lines or stacked; the spam trend shows counts or shares.
  - **SNMP values**: the newest stored poll of one node, as a list or as the
    SNMP page's wide layout. Never polls.
  - **Map**: a small map on the own radio or a chosen node, with a zoom
    level. MapLibre loads only when a map card is on the page.
  - **Channel feed**: one channel's messages as in a Mesh Deck column, kept
    current by the live message events, with Mesh Deck's hide options. The
    export drops the channel key: a hashtag channel is found again by its
    name on import, a private channel is picked again in the card settings.
  - **Node watch**: watched nodes and their open alerts, alerts first,
    optionally alerts only.
- A card about one node stores its public key and name; an unknown key shows
  "Node not known on this install" with the name, and the node is picked
  again in the card settings.
- Cards that read the same source (SNMP nodes, contacts, channels, radio
  config, Node watch, one Mesh Health report per window) fetch it once.
- Mesh Deck message cards can be shown without the open-chat button
  (used by the feed); Mesh Deck itself is unchanged.

### Docs
- README and the user guide (English, Dutch, German) describe the app cards.
