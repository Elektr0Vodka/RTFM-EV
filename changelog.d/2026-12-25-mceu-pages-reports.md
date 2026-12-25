## Update 2026-12-25 (MCEU themes: Packets and number tiles)

Branch `feat/mceu-pages-reports`. No migration. Only MCEU Light and MCEU Dark change.

### MCEU themes

- A row of number tiles is one card with thin lines between the numbers, instead of a box per number. This is on Mesh Health, My Node, Performance, the SNMP node page, LAN Observers and the antenna test report.
- The Packets live feed and history are one list with a thin line between the packets and a highlight under the pointer, instead of a card per packet. Packets from LAN observers keep their dashed box.
- The fields and buttons of the Packets filter bar have one height and corner.

### Code

- New `data-slot` hooks: `stat-strip`, `packet-area`, `packet-list`, `packet-row`, `packet-card`, `lan-packet-row`, `filter-bar` and `packet-list-head`. The look is in `themes-mceu.css`; other themes do not use the hooks.
