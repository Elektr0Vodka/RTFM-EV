## Update 2026-12-26 (cockpit: start the screensaver now)

Branch: `feat/cockpit-start-now`. No migration.

### Cockpit

- **Start screensaver now** starts the cockpit screensaver at once, without waiting for the idle time. It is a one-time start: it changes no setting and also works while the screensaver choice is Off or Map camera.
- Three places: a button on the Cockpit page, a button under the screensaver choice in Settings > Appearance and accessibility > Cockpit and screensaver, and **Start cockpit screensaver** in the command palette (Ctrl+K).
- **Start in full screen** beside it also asks the browser for full screen and leaves it again when the screensaver ends; where the browser refuses, the screensaver starts in the window.
- The click, tap or key that starts it does not end it. After that it ends as always: any key, click, touch or mouse move, or a distress call.
- Leaving full screen yourself (Escape) ends the screensaver.
- A new distress call while the Cockpit page is open closes the page, so the banner is seen.
- On a phone the buttons of the Cockpit page show their icon only and stay in one row, so the settings drawer no longer covers them.
- When it cannot start (no WebGL, a part of the page in full screen, the map's own screensaver running, an open distress call) a message says why.
