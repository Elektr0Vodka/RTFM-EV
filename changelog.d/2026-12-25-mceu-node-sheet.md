## Update 2026-12-25 (MCEU themes: node sheet)

Branch `feat/mceu-node-sheet`. No migration. Only the Node Map under MCEU Light and MCEU Dark changes; every other theme and the small maps keep their popups.

### Node Map in the MCEU themes

- A click on a node opens a sheet at the bottom left of the map instead of a popup at the node. On a phone it lies along the bottom, and the square buttons move up above it.
- Folded it is one row: node type color, name, last heard, **Details** and close. Opened it shows the same facts and actions as the popup, with **Open conversation** for repeaters and sensors. The map remembers which of the two you left it in.
- Another node swaps the content in place. Escape, the close button or a click on the empty map closes the sheet.
- It stays clear of the playback bar, the open card, the tool panels and the buttons.
- The other popups on this map (links, shared locations, antennas and so on) get a 12 px corner and the float shadow.

### Code

- New `map/NodeSheet.tsx`. `NodeMapPopup` is split in `NodeFacts`, `NodeActions` and `NodeStatusLine`, drawn by both the popup and the sheet, so there is one copy of the content.
