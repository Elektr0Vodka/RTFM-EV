## Update 2026-12-12 (small UI leftovers)

Branch: `fix/small-ui-leftovers`

### Network scan
- A scan that stops on an unexpected failure no longer shows the raw Python error text. The status carries the code `scan_failed`, the screen shows a translated line (EN, NL, DE) that points to the server log, and the detail stays in the log only.

### Accessibility
- The "Canonical style reference" button in the theme preview reports `aria-expanded` and points to the section it opens with `aria-controls`.

### Home Assistant MQTT editor
- A failed load of the contacts, the radio identity or the tracked repeaters is now shown inline in the editor (translated), instead of only in the console. A failed settings load no longer shows "no repeaters are tracked" as if it were saved.
