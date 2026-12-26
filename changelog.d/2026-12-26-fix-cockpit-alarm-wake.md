## Update 2026-12-26 (follow-ups)

Branch: `fix/cockpit-alarm-wake`. No migration.

### Cockpit screensaver

- After a distress call ended the screensaver, a quick second press of Enter (or a double click) no longer acts in the app: both presses only bring the app back, as after any other wake.
- A distress call that comes in just after you woke the screen yourself gets the same care: the next key only brings the app back.
- A screen reader now hears the distress call at once. Before, the banner was only reachable about four seconds later, when the app under the screensaver was back.
