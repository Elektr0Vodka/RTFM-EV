## Update 2026-12-27 (Mesh Visualizer: the stored mesh)

Branch: `feat/visualizer-stored-mesh`. No migration. `GET /api/links` has three more fields per link.

### Mesh Visualizer

- Choose a period: **Live** as before, or **1 h**, **24 h**, **7 d** or **30 d**. A period draws every link that was stored, so the graph no longer starts empty, and new packets light up on top of it. The page opens on Live until you choose something else, and remembers it.
- **Seen at least** hides links that fewer packets used. The idea comes from [meshcore-analyzer.eu](https://meshcore-analyzer.eu); this is our own build of it.
- A thicker line was used by more packets, a fainter one was heard longer ago. The legend gives the numbers. They follow how busy your own mesh is, so one very busy link does not make all others thin.
- A link that rests on a guess is dashed, in Live too: a repeater code in it fits several nodes, or only a companion, which does not relay. Before, many of those looked certain.
- The line above the graph says which period it is and that it is what your own radio heard, from when the log is if that is later, and when nothing is stored. Above 400 nodes only the busiest are drawn, and it says how many are left out.
- A node's card gives the number of packets per neighbour over the period.

### Node Map

- A relay code that only fits a companion is no longer drawn as that companion in the packet lines. Companions do not relay, so it is a node you do not know.

### API

- `GET /api/links` also gives `first_seen`, `count` (distinct packets) and `confident` (false for a guess). The fields it had are unchanged.
