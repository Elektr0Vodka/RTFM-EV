## Update 2026-12-27 (cockpit: small fixes to "Start screensaver now")

Branch: `fix/cockpit-start-now-lows`. No migration.

### Cockpit

- The buttons of the Cockpit page show their words only in a wide window (from 1024 px). Below that they show their icon, so the row no longer wraps under the settings drawer on a small tablet.
- Only a distress call that comes in now closes the Cockpit page. Acknowledging one of two open calls somewhere else, or open calls that are read after the page came up, no longer close it.
- A held Enter does not press a start button again (a slow key repeat, or a run that ended early while the key was still down).
- A held Escape, still down after it left full screen, does not also close the Cockpit page.
