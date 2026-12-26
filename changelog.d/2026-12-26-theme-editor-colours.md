## Update 2026-12-26 (theme editor, part 3: the editor)

Branch: `feat/theme-editor-colours`. No migration of its own (uses `made_themes`, `_210`). Nothing changes for who does not make a theme, apart from the new **Your themes** part under the theme picker.

### Interface

- **Your themes** under **Settings > Appearance and accessibility** and in the theme dialog: make, edit, copy, delete and pick themes of your own.
- **Theme editor** beside the app (a sheet from the bottom on small screens), with every change on the page at once: 72 colors in nine groups, fonts, corners, lines, shadows and CRT effects, a light and a dark version, undo and redo. Unsaved work is kept in the browser, for each tab its own.
- **Contrast** of every text color with its background, and a warning where your colors bring a pair below 4.5:1. It asks once more before a theme with text below 3:1 goes to other browsers, and names the colors that the app replaces to keep alarms, errors, buttons and the text of windows readable.
- **Open a file** under **Your themes** opens a theme file in the editor, without storing it, and says what this version of the app does not know and left out. The author and description of a theme can be seen and changed.
- When another browser saved the same theme meanwhile, your work becomes a new theme and both are kept. A stored theme that this version cannot read is shown and can be deleted.
- The editor keeps its own colors, so a theme that cannot be read can still be put right. `?theme=reset` in the address puts a browser on the Original theme; **Your themes** says so.
- New guide: `docs/features/making-a-theme.md`.
