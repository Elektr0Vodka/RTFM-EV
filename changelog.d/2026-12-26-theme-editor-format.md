## Update 2026-12-26 (theme editor, part 1: the theme file)

Branch: `feat/theme-editor-format`. No migration. Nothing changes on screen.

### Interface

- Groundwork for the theme editor: a format for themes that users make, with colours, fonts, corners, lines, shadows and screen effects, on top of a built-in theme. There is no way to make or choose one yet; that follows in the next parts.
- A theme file is treated as untrusted. It holds only typed values (six-digit colours, names from a list, whole numbers in a range), at most 32 KB. CSS and web addresses are refused; fonts and choices this version does not know are left out.
- A made theme can have a light and a dark version and then follows the system setting. Colourblind mode and the reading font stay on top of it.
- Alarms, errors and dialog text stay readable in every made theme: below 3:1 contrast the app shows a readable colour instead.
- The direct radar on My Node repaints on every theme change.
