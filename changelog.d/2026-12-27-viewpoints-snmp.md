## Update 2026-12-27 - SNMP in observer viewpoints (plan 51, phase 4)

Branch `feat/viewpoints-snmp`.

### Network
- An observer that is also a contact with SNMP set up shows MQTT and SNMP values side by side on Mesh Health, Trends, each with its age, and all SNMP values below. Nothing is merged, nothing is polled or sent, and nothing can be shared or exported.
- New option, off by default and kept per browser: offer nodes that answer SNMP but are no observer as a limited viewpoint (status, counters, neighbour count).
- SNMP reports only how many neighbours a node has, so no links are drawn from it.
