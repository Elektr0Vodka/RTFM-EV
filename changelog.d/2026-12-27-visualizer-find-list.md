## Update 2026-12-27 (Mesh Visualizer: find a node, and the list)

Branch: `feat/visualizer-find-list`. No migration, no API change.

### Mesh Visualizer

- **Find a node** by a part of its name or the start of its key. The graph goes to it, keeps the colour of its neighbours and dims the rest. Escape steps out. A companion that is folded into its repeater is opened first.
- The card of a node links to its details, the Link walk, the map and the conversation, and its neighbours can be chosen from it.
- Clicking or tapping a node now dims the rest too.
- **List**: the nodes of the graph as a table beside it, with name, role, hops, neighbours, packets and last heard. Sortable, usable with the keyboard alone, with the period and filters of the graph. On a phone it takes the place of the graph.
