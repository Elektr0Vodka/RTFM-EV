## Update 2026-12-27 (Mesh Visualizer: a graph you can read)

Branch: `feat/visualizer-find-read`. No migration, no API change.

### Mesh Visualizer

- **Rings** is the new layout, and the one the page opens with: your radio in the middle and every other node on the ring of its number of hops. Nothing drifts. Nodes keep their place, also on your next visit in the same browser, and a new node does not move the others. The layout that moves is still there as **Free**, and **3D** as before. A browser that had 3D on keeps it.
- Names are only written where there is room, so no name lies on another: your radio first, then the node you point at or tapped with its neighbours, then the busiest repeaters. Zooming in shows more. A node without a name still opens by pointing at it or tapping it, and a finger may be a little beside it.
- **Fold companions**, on by default: companions that hang on one repeater are a number at that repeater, like **+5**. The line above the graph says how many are folded, and the card of the repeater opens them. A node that is not known to be a companion is never folded.
- Nodes no longer shrink to a speck on a phone, and lines get thinner when the graph is zoomed out.
- Lighter: while only packets travel, only their dots are drawn again.
