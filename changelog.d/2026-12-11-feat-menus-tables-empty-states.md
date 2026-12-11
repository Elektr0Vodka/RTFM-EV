## Update 2026-12-11 (Shared menus, popovers, tables, empty and loading states)

Branch `feat/menus-tables-empty-states`. No migration, no new dependency.

### Interface
- Menus (language, radio switcher, dashboard and MeshDeck menus) now work
  from the keyboard: arrow keys, Home and End move between items, Enter or
  Space on the button opens the menu on its first item, Escape closes it and
  puts focus back on the button, Tab leaves it. A menu that would stick out of
  a phone screen is moved back in.
- The emoji picker, the sound menu in the header and the MeshDeck column
  filter are popovers: Escape closes them and returns focus to their button.
  The sound panel's Play button is now a toggle button (it was announced as a
  menu item).
- Wide tables show a soft shadow at the edge that has more columns behind it.
- Loading lines and "nothing here" messages use one shared look.

### Developers
- New in `components/ui/`: `DropdownMenu`, `Popover`, `EmptyState`,
  `Loading` and the table set (`TableScroll`, `Table`, `TableHeader`,
  `TableBody`, `TableRow`, `TableHead`, `TableCell`, `SortableTableHead`), and
  the `useDismiss` hook for Escape and outside-press closing.
- A named z-index scale (`z-rail-tooltip`, `z-tap-tooltip`, `z-map-overlay`,
  `z-map-chrome`, `z-map-panel`, `z-map-popover`, `z-screensaver`) replaces
  the hand-typed values.
- ESLint fails on a raw `<table>`, a hand-built `role="menu"` or
  `role="dialog"` outside the listed exception files.

### Docs
- `frontend/AGENTS.md`: menus and popovers, empty and loading states,
  tables, the z-index scale and the new lint rules.
