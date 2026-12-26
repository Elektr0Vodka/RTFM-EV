## Update 2026-12-26 (a radio added to an install keeps the old default theme)

Branch: `fix/mceu-default-added-radio`. No migration.

### Multiple radios

- A radio added to an install that already has one starts with **Original**, not MCEU Light/Dark. Only the first radio of a new install starts with MCEU.
- The radios page takes the look of the first radio while the browser has not opened any radio yet, so a new multi-radio install no longer shows it in Original.
