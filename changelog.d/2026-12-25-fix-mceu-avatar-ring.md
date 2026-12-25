## Update 2026-12-25 (MCEU themes: role ring on small avatars, unknown in the legend)

Branch: `fix/mceu-avatar-ring`

### Avatars (MCEU Light and MCEU Dark only)

- Fixed: on small avatars (message rows) the role ring lay straight on the fill
  and could be nearly invisible. A thin gap in the card color now keeps the two
  apart, as on larger avatars.

### Node Map (MCEU Light and MCEU Dark only)

- Added: the legend has a row for unknown nodes, which are drawn with their own
  grey ring.

Other themes look as before. No migration, no backend change.
