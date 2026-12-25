## Update 2026-12-25 (the mesh as your LAN observers see it)

Branch: `feat/observer-viewpoints-phase-2`. Migration `_205` (two new, empty tables: `lan_nodes` and `lan_links`; nothing else changes). Going back to the previous version needs nothing: it does not look at them.

Only with **Viewpoints** on, which is off by default. Without it nothing is read, stored or shown differently.

### Viewpoints

- **Node Map**: the nodes that an observer, or several sources together, heard, and the links in what they reported. Press a node or a line to see who heard it, when and with what signal.
- **Contact manager**: the same nodes as a list to read, with search, type and period.
- **Mesh Health, Link walk**: one node with the links that were reported around it.
- In **Merged**, what your own radio does not have is marked **Not heard by my radio**.
- A link is drawn only when the start of the key in a path fits exactly one known repeater or room server. The page says how many reports are left out.
- The map never moves to a node by itself, because the servers with the map pictures see which area is asked for.
- These nodes cannot be messaged, added to your contacts, copied, shared or exported.

### LAN Observers

- With Viewpoints on, RTFM-EV also reads the neighbour report of an observer (topic `neighbors`; on the observer: `set mqtt.neighbors on`). Turning Viewpoints on or off therefore connects to the broker again.
- Packets that are already stored are read once more for the nodes and links, in the background.
