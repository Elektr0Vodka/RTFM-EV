## Update 2026-12-25 (MCEU themes: role colors and square avatars)

Branch: `feat/mceu-role-colours`

### Node Map (MCEU Light and MCEU Dark only)

- Changed: the ring around a node takes the analyzer's color for its type, in a
  light and a dark set, with its own grey for unknown nodes. The legend, the
  node sheet, the neon markers and the settings show the same colors. A color
  picked in the map settings and a colorblind mode go first. The fill (how
  recently heard) and the marker shapes are unchanged.

### Avatars (MCEU Light and MCEU Dark only)

- Changed: contact avatars are rounded squares with a ring in the node type
  color, filled from the analyzer's eight avatar colors. Message rows take the
  ring from the sender's node type.

Other themes look as before. No migration, no backend change.
