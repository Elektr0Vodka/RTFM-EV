## Update 2026-12-24 (Node Map: panel sits beside its buttons in Firefox)

Branch `fix/map-rail-firefox-width`. No migration, no new settings.

### Map

- **The open map panel no longer sits away from its buttons in Firefox.** Firefox gave the column of round map buttons the width of four columns, so the Layers, Filters and Settings panels opened about 150 px to the right of the buttons, and on a short map the second column of buttons stood apart too. The app now counts how many buttons fit under each other and sets the rows itself, which gives the same layout in Firefox and Chrome.
- This is the button column of every theme except MCEU Light and MCEU Dark, which have the chip row since the MCEU map controls.
