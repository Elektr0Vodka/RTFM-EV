## Update 2026-12-26 (DMC made-up hops and airtime gate counters)

Branch: `feat/dmc-filter-counters`. No migration.

### SNMP

- The SNMP poll reads the seven filter values of DMC dev builds from 26 December 2026 or later (`.7.57` to `.7.63`): made-up hops list size, run and drops, and airtime gate state, limit, drops and neighbours at the limit.
- A node's SNMP page and SNMP values show both rules with their settings, and their drops with the other filter counters (bars, chart, share image). **off** is an empty list or a disabled gate; **unknown** is a value the node does not report.
- These seven values get no Home Assistant sensor and are not sent to any broker.
- A poll of a node now takes four SNMP requests instead of three.
