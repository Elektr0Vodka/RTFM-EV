## Update 2026-12-26 (follow-ups)

Branch: `fix/cockpit-wake-followups`. No migration.

### Cockpit screensaver

- A key held down to wake the app stays without effect for as long as it is held. Before, Enter, Space, Backspace or Delete held for more than about 35 seconds started to act: a focused button was pressed, a form was sent.
- When a distress call ends the screensaver, the first key, click or mouse move after it only brings the app back. Before, Enter pressed a moment after the alarm could send the draft in the message box. With no input the app is usable again after four seconds.
- Cmd+Enter as the waking key (on a Mac) is covered too, also with a slow key repeat. Known cost: Enter let go while Cmd is still down does not report its release, so the next press of Enter within 30 seconds may do nothing.
- A dialog that opened by itself while the screensaver ran no longer leaves the keyboard on nothing when it closes: the cursor goes back to where it was.
- The guide and the feature page now say that the screensaver does not start while the cursor is in a search or settings field.
