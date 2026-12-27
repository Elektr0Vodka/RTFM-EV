## Update 2026-12-27 (sharing a theme)

Branch: `feat/theme-sharing`. No migration. Nothing changes for who does not share or import a theme.

### Interface

- **Share** behind every theme under **Your themes**: save it as a file (`.json`), copy it as a text code (`RTFMTHEME1:`), or show it as a QR code when the code is short enough to scan (1200 characters). All of it is made in the browser: nothing is sent, over the mesh or elsewhere, and there is no link.
- **Import** replaces **Open a file**: paste a text code, open a file, scan a QR code with the camera or upload a picture of one. It shows the theme before anything is stored or applied: name and author (marked as not verified), its colors, what this version of the app left out, and the color pairs that are hard to read. A theme with low contrast can still be used.
- **Try it** puts an imported theme on this page only and asks "Keep this theme?", in colors that no theme changes. Without an answer the theme from before is back after 15 seconds. Until **Keep** nothing is stored, so a reload, or `?theme=reset`, ends it too. **Open in the editor** is still there.

### Safety

- Text codes, for themes and for dashboards, are unpacked in small pieces and stop at the size limit (32 KB for a theme, 1 MB for a dashboard). A code that is longer than twice that limit is not unpacked at all.
