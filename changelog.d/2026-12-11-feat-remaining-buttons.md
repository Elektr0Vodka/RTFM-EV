## Update 2026-12-11 (Shared buttons for links, compact actions and chips)

Branch `feat/remaining-buttons`. No migration, no backend change.

### Frontend
- **Links, compact text buttons and small icon buttons use the shared
  button.** The button gets a link look (`variant="link" size="inline"`, the
  surrounding font size), a 24px compact size (`2xs`, 12px text) and a 20px
  icon size (`icon-xs`). 155 hand-made buttons moved onto them, so they share
  one hover, disabled and keyboard focus look. Most keep their size; some move
  by 2px to land on a shared size (for example the OpenHop pane buttons, 24
  and 26px before, now 24 and 28px). In the Windows 95 theme these buttons
  keep the shared size instead of growing with the theme's button padding,
  and the small icon buttons no longer get that padding.
- **Chip toggles look the same everywhere.** Time windows and filter chips on
  My Node (live signal), the companion filter history, link details,
  Performance, SNMP counters, the map panels (since, heard, hops, antenna band,
  screensaver mode, link age) and the shared time range picker are one
  `ToggleChip`: 22px, a border in both states, filled when on. Screen readers
  hear on or off on each (the time range picker did not say this before).
- **First and last page buttons** in the Mesh Health adverts and power outage
  tables now have a name for screen readers.
- **New hand-made buttons fail the lint.** A raw `<button>` is allowed only in
  the files listed in `frontend/shared-controls.json`, each with its reason
  (list rows, map and Wardrive controls, menu and tab items, and controls that
  would change size by more than 2px). `python scripts/shared_controls.py`
  does the conversions again after a merge; `--check` lists what is left.
