## Update 2026-12-27 (chart, packet and node colors in a theme)

Branch: `feat/theme-chart-colours`. No migration. Nothing changes on screen for the built-in themes, or for themes made before.

### Interface

- A theme that you make can set the colors of charts (eight series), of the 15 packet types and of the node types (own radio, companion, repeater, room server, sensor). The theme editor has a group for each, with an example above the colors. Open charts, the Node Map rings and the soundscape follow a change at once.
- What a theme does not set stays as it was, so a theme that only changed the category colors still changes the charts with them.
- The editor and the preview of an import warn when colors of charts, packets or nodes are hard to see on a card, or hard to tell from each other, also for people who are colorblind. It is a warning only.
- Colorblind mode goes before these colors, and so does a node color that was picked in the legend of the Node Map.

### Theme files

- 28 new color names in the same format version. An older version of the app opens such a theme without them and lists what it left out.

### Code

- Packet type, route, hash size and chart series colors have one source, `frontend/src/utils/dataPalette.ts`. The Mesh Visualizer, moving packets on the map, Wardrive and the cockpit keep their own colors for now.
