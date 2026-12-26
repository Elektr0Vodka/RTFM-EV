## Update 2026-12-26 (MCEU is the theme of new installs)

Branch: `feat/mceu-default-theme`. No migration.

### Themes

- New theme **MCEU Light/Dark**: MCEU Light or MCEU Dark after the system's light or dark setting, following it while the app is open.
- A new install starts with it. The server stores it as the shared theme when it creates its database, so it can be changed like any other shared setting.
- An existing install keeps what it had, also where nobody ever picked a theme (**Original**). Nothing is written to its database.
- A what's-new stop says where to switch.
