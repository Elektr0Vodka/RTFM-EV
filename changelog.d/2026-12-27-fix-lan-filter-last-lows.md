## Update 2026-12-27 (LAN observers: honest line about mixed totals, OpenHop policies)

Branch: `fix/lan-filter-last-lows`. No migration.

### LAN observers

- The line that says the totals of a packet filter mix a dry run with real drops only shows when something was dropped or counted on the other side of the change. When the history cannot tell them apart, as with a short dry run, it says "may include".
- `filter-history` has `switched`: when the dry run last began or ended with drops around it.

### OpenHop

- A policy, plugin setting or imported configuration with a key called `data_source` is no longer refused by the guard for observer data.
