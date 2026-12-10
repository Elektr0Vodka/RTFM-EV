## Update 2026-12-10 (themed confirm box and standard dialog sizes)

Branch: `feat/confirm-dialog`. Frontend only, no migration.

### Confirm questions

- Every "are you sure" question now uses the app's own dialog instead of the browser's grey box, so it follows the theme and the app language.
- Destructive questions have a red button and start with Cancel selected. Escape or a click outside cancels.
- The OpenHop "delete rule" and "delete group" questions are now real sentences in English, Dutch and German.

### Dialogs

- Dialog widths come from one scale (small to full screen) instead of twenty different settings. Some dialogs are a little wider or narrower than before.
- The "pick a location" window is now a normal dialog: Escape closes it, keyboard focus stays inside it, and it no longer covers other dialogs.
