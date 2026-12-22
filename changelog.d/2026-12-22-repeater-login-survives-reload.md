## Update 2026-12-22 (repeater login survives a reload)

Branch `feat/repeater-login-survives-reload`. No migration.

### Repeater and sensor dashboards

- A dashboard stays open when the page is reloaded in the same tab, after a confirmed login with the same radio. Only the public keys are remembered (at most 20), never a password, pane data or console text. Panes start empty and nothing is sent until you ask.
- New **Log in again** button on the dashboard: back to the login form without sending anything.
