## Update 2026-12-26 (cockpit, phase 2, part 2)

Branch: `feat/cockpit-editor`. No migration of its own (it uses the table of part 1, migration `_211`).

### Cockpit

- **Customise cockpit** on the Cockpit page opens an editor beside the scene. Every change shows at once.
- **Hull:** Dart (the shape the cockpit had so far), Barge or Pod. A hull changes the canopy and the nose; the instruments stay where they are.
- **Instruments:** you choose what stands in each of the six places, up to four in one place taking turns. Five new instruments: Protection (Spam Guard on, off or in lockdown), Watches (an open node watch condition, a distress call), Clock (time, date, how long the radio has been up), Packet kinds (packets a minute by kind) and Text (a line you type).
- **Own colours** instead of the theme's, with three ready-made sets and a warning when the instruments would be hard to read.
- **Space outside:** streaks, slow stars or a star field.
- The cockpit you make is kept in this browser and is the one the screensaver shows. **Save** puts a copy on the server so you can pick it on another device. Three ready-made cockpits are in the same list.
- If the same cockpit was saved in another browser since you opened it, that version stays and yours is kept beside it as a copy. The list of saved cockpits follows changes made elsewhere.
- When a saved cockpit holds something this version does not know, the editor says what it left out.
- The cockpit settings show a switch for each instrument your cockpit has.
- Own colours can never hide an alert: where the instruments or an alert colour would be too close to the screen colour, the cockpit shows another shade of it, and the editor says so.
- The Text instrument always shows that it is your own text, so a typed line cannot pass for a reading or an alarm.
- The editor holds the layout choice and marks the places the current window has no screen for. In the compact layout (a phone held upright) the instruments of those places take turns on the right screen, so no place is left out (an instrument that stands in two of them shows once).
- In a narrow window, and in any window with the compact layout, the editor is a sheet along the bottom with the scene above it. In every window it can be moved aside.
- An instrument that raises an alert comes forward on a screen that takes turns and stays up while the alert lasts.
- Who calls in distress shows on Watches only at the chat level "Names and text". Node names are not covered by the chat level; the docs say so.
- Watches says "All quiet" only when the node watch state could be read.
- A cockpit deleted in another browser is reported on Save and can be saved as a new one.
- Saving a cockpit with a revision number that cannot exist is refused (422) instead of failing inside the server.
- Nothing in the editor sends over the radio. Trinkets and a share code follow in part 3.
