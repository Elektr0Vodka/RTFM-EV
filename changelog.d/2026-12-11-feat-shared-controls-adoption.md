## Update 2026-12-11 (Shared tabs, checkboxes, buttons and focus)

Branch `feat/shared-controls-adoption`. No migration and no backend change.

### Look and feel
- **One checkbox look.** Every checkbox is now the themed box of the theme
  (border and tick in the theme colour). The ones that used the browser's own
  box are 1 px larger (13 to 14 px); nothing else moves. They still work with
  their labels, the keyboard and shift-click.
- **One keyboard focus ring.** Moving through the app with Tab now shows the
  same 2 px ring in the theme's ring colour on every control, also on the many
  buttons that had none or the browser's own. The CRT and Windows 95 themes
  keep their own focus style.
- **Tabs and switches.** Channel Import / Export and Import a dashboard use
  the same tabs as the other dialogs (they were underlined or bordered
  buttons). The OpenHop settings rows and its Plugins pane use the page tab
  strip; arrow keys move between tabs. The Mesh Health toggles (prefix width,
  power outage, loop kind, packet types, filter tables and trend) share one
  switch control; the arrow keys move along it.
- **Small buttons.** Dense toolbar buttons and the small icon buttons in the
  chat header, contact and repeater pages, Contact Manager, Power outage and
  the Wardrive map page use the shared button sizes: the same size, or 2 px
  larger where the icon was 14 px.

### Developers
- New in `components/ui/`: `SegmentedControl`, `Button` sizes `xs` and
  `icon-sm`, `Input` `fieldSize` (`default`, `sm`, `xs`); `Checkbox` is a
  native input underneath (`onChange` and `onCheckedChange` both work).
- ESLint fails on a raw `<input type="checkbox">` outside `components/ui/`;
  exceptions go in `frontend/shared-controls.json`.
- Global `:focus-visible` rule in `src/index.css`; the 129 per-element rings
  that repeated it are gone.
- Codemod `python scripts/shared_controls.py` (`--dry-run`, `--only`,
  `--check`, `--stats`, `--classify-buttons`). See `frontend/AGENTS.md`, Form
  controls.
