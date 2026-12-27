## Update 2026-12-27 (Mesh Visualizer: honest, visible and light)

Branch: `fix/mesh-visualiser-honest`. No migration, no API change.

### Mesh Visualizer

- No more lines for routes that were only planned. A direct packet and a trace carry the route they still have to go, and the page drew it as the route they had taken, most often as a false link to your own radio. Only flooded packets, to which every repeater adds its code, draw a link now, and the local advert of a node your radio hears itself. You may see fewer lines than before. A line can still end at the wrong node when nodes share a short code.
- The graph gets the page. The packet feed and the controls start closed and open beside the graph instead of over it, and the graph is fitted into view when the page opens and after **Clear & reset**. **Fit** does it again.
- The graph opens flat; **3D** is a switch. **Let 'em drift** is off by default and is now under **Advanced** with **Orbit the mesh** and **Oooh Big Stretch!**. A browser that opened this page before has its settings saved and keeps them, so there the feed, the controls and drift stay as they were until you switch them off.
- **Clear & reset** stays clear: only what is heard after it is drawn.
- A line above the graph says whose view it is and over which period, and that it is not the whole mesh. After you widen the time window it keeps saying from when the graph really has packets.
- A node's card opens when you point at the node or tap it, no longer by itself, and has a close button.
- Background, labels, lines and plain nodes follow the theme, so light themes no longer show a black block.
- When the device asks for reduced motion nothing drifts, orbits or travels: a link lights up instead.
- Much lighter: a hidden second copy of the graph no longer runs along, and nothing is drawn while nothing changes.

### Node Map

- The packet lines and live links had the same false links from direct packets and traces, and follow the same rule now. The Geiger sound no longer clicks for those packets.
- A packet line stops at a repeater without a known place and goes on after it. It used to be drawn straight on to the next known node, or to your own radio, which had not heard that node.

### Packets

- A new packet no longer makes the packet lists read and write every row again.
