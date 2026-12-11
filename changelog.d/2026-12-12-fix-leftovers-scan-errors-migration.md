## Update 2026-12-12 (Network scan errors in your language, migration downtime notes)

Branch `fix/leftovers-scan-errors-migration`.

### Network scan
- The refusals of **Network scan** (a scan already running, an empty or invalid address, a public address, IPv6, a network that is too large, no check chosen) are now shown in English, Dutch or German. The server sends a stable `code` and `params` next to the English `detail`, which is unchanged; an unknown code or an older server still shows the English text.
