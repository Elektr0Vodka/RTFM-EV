## Update 2026-12-24 (MCEU themes: accent, corners and files)

Branch `feat/mceu-tokens`. No migration. Only MCEU Light and MCEU Dark change; every other theme keeps its values.

### MCEU themes

- The accent is now the cyan-blue the live EU MeshCore Analyzer shows, in place of the blue-violet: `#11a3ee` in MCEU Dark and `#0d76ab` in MCEU Light. Your own messages, console commands, the lit tab in the dark theme and the theme swatches follow.
- Caption grey is a little stronger in both themes (4.89:1 on the light background, was 4.49:1).
- Text on an accent tint uses a darker (light theme) or lighter (dark theme) shade of the accent, and a filled button keeps its contrast under the pointer.
- Corners follow the analyzer's new, tighter scale: controls 10, 8 and 6 px, cards, dialogs and messages 12 px, sidebar rows 8 px.
- On phones the smallest text is 12 px at the default font size.

### Code

- The MCEU rules moved out of `themes.css` into `themes-mceu.css` (tokens and controls), `themes-mceu-shell.css` (sidebar and bars) and `themes-mceu-map.css` (map, still empty), loaded in that order from `app-layers.css`.
- `scripts/colour_tokens.py` reads the new files. New test `mceuStylesheets.test.ts` checks load order, scoping and contrast.
