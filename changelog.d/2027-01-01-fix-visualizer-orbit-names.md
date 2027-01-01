## Update 2027-01-01 (Mesh Visualizer: the slow orbit is back, and names that stay put there and on the Node Map)

Branch: `fix/visualizer-orbit-names`. No migration.

### Mesh Visualizer

- **Orbit the mesh** takes two minutes for a full circle again. Since the graph is kept fitted into view it went twice as fast, and on a 144 Hz screen more than twice as fast again. It now goes by the clock, so it is the same on every screen.
- New: **Keep every name in place** (Controls, Advanced, in Free and 3D, off by default). Every name stays under its node, so none appears, vanishes or changes side while the graph moves. Names can then cover each other; your radio and the node you point at are on top.
- Without it names are calmer too: a name that is written keeps its room and its side of the node for as long as it fits. Before, a node that got busier could take the place of another name while the picture stood still.

### Node Map

- New: **Keep every label in place** (Layers, under Labels, off by default). Every node keeps its label, so none fades in or out while the map turns, orbits or zooms. Labels can then cover each other, with those of repeaters on top. Guessed locations follow it too.
