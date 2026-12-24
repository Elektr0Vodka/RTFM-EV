## Update 2026-12-24: Diagnostics for bug reports

**Branch:** `feat/diagnostics-block`

### Settings > About and links
- New **Diagnostics for a bug report** card: one short block with version and commit, how the app runs, browser, radio and firmware, link state, integration counts (names hidden), database size and migration level, row counts, stored history span and recent error and warning counts. Copy (also on plain http) or download it.
- New **Anonymize** switch, on by default: masks addresses, host names, account names in file paths and the radio's name and public key.

### Report a bug
- New **Report a bug** dialog with a category (Bug, Feature request, Question / other), title, description, optional diagnostics and a preview of exactly what is copied. **Open issue page** links to this repository's issue templates; only the template and title go into the link.
- Screenshots can be picked, pasted or captured. They stay in the browser; nothing is uploaded.
- Optional top bar button, off by default, switched on in Settings > About and links.
- The issue templates now use labels that exist (`bug`, `enhancement`).

### API
- New `GET /api/debug/summary`.
- `GET /api/debug` now takes `anonymize` and defaults to `true`, also masking its log lines. Use `?anonymize=false` for the unmasked snapshot.

### Fixed
- The debug support snapshot no longer includes the radio's Bluetooth PIN.
