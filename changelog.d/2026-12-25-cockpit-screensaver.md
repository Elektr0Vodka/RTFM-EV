## Update 2026-12-25 (Cockpit: a screensaver with live mesh data)

Branch `feat/cockpit-screensaver`. No migration, no backend change.

### Cockpit (new)

- New page **Cockpit** under Monitor: a full-window 3D scene in which your buddy flies a small ship. Every packet your own radio hears is a streak outside the window, in the colour of its kind and brighter for a stronger signal. A quiet mesh drifts, a busy one is full warp; a flood fills the tunnel slowly and never flashes.
- Five instruments in the cockpit: a **scope** (nodes by their real direction from your position and on a ring per hop count, guessed positions marked, new nodes lit, an arc for nodes whose direction is unknown), **radio** (noise floor, last signal, airtime, battery), **chat**, **speed** (packets a minute by kind) and **node facts**.
- The ship jumps now and then to a node that was heard lately, stops there and shows what is stored about it. Nothing is asked of the mesh, and nothing in the cockpit sends over the radio.
- Your buddy flies: an own 3D buddy sits in the seat, looks at an instrument that changes, turns round on a mention or a direct message, braces on an alert and nods off when the mesh is quiet. Any other buddy shows on a small cabin screen; with the buddy off the seat is empty.
- A lost radio connection stops the engines and dims the cabin. A Spam Guard lockdown, a node watch condition and a distress call show as steady colours.
- **Chat privacy:** the chat instrument shows nothing, counts only (the default) or names and text, with a separate switch for the text of direct messages. Flagged messages, blocked contacts and muted channels never show.

### Screensaver

- The app has one screensaver choice now, under Settings > Appearance and accessibility > **Cockpit and screensaver**: **Off**, **Map camera** (the Node Map's camera, as before) or **Cockpit** (over any page), with the minutes without input before it starts. Any key, click, touch or mouse move ends it, and the page under it is exactly as you left it.
- The key or click that wakes the app does nothing else in it, also when a key is held down: nothing is typed or sent. While the screensaver is up the app under it is switched off; afterwards the cursor is back in the message box, where it was.
- It does not start while a dialog or menu is open, while the map, the visualizer or the soundscape is in full screen, while the map's own screensaver is running, while the cursor is in a field other than the message box, or while a distress call is open. A distress call that comes in ends it.
- It is off after an install and after an upgrade. The switch in the Node Map's own settings keeps working and stands for "Map camera".
- Settings for motion (full or calm), quality (normal or low), the layout (auto, full, compact), a switch for each instrument and warp intensity, all per browser. Every size of screen has the same choices; a phone held upright only starts on the compact layout. When the system asks for less motion the cockpit starts calm and the screensaver waits until you chose a motion yourself. The colours follow the theme. Without WebGL the page says so and the screensaver does not start.

### Chat

- A held Enter in the message box sends one message: the repeats of the key send nothing.

### Docs

- New `docs/features/cockpit.md`, a **Cockpit** section in the User Guide (EN, NL, DE), and a preview page for developers (`npm run cockpit`).
