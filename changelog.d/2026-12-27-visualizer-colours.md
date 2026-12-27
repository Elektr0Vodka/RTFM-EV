## Update 2026-12-27 (Mesh Visualizer: the colours of the app, and a shape per kind of node)

Branch: `feat/visualizer-colours`. No migration.

### Mesh Visualizer

- Every kind of node has a shape, in the graph and in the legend: your radio a dot in a ring, repeater a circle, companion a square, room server a diamond, sensor a triangle, and an open ring for a node that is not known or a guess. Before, everything but a repeater was the same dot.
- Nodes have the colours of the Node Map (picked colour, colourblind palette, theme), packets those of the charts and lists. Your radio and an acknowledgment are no longer the same green. A made theme colours both.
- In colourblind mode the packet dots have colours that stay apart.
- A colour that cannot be seen on the page background is replaced by one that can.
- A change of theme, light or dark, colourblind mode, reading font or role colour repaints the graph at once. Nodes keep their places and playback goes on. The names in the graph have the font of the page.
- The node you point at or tap has a ring and keeps its own colour, as do its neighbours.
- All nodes are drawn in one go, which is lighter on a slow device.
