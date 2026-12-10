## Update 2026-12-10 (small usability and accessibility fixes)

Branch: `fix/frontend-minors`. No migration.

### Tour offer

- The "New here?" offer is a bar at the bottom of the window instead of a card
  floating over the page, so it no longer covers buttons or values, and dialogs
  open above it.

### Copying

- Every copy button also works when the app is opened over plain http. The
  "copied" message shows only after the copy succeeded.

### Translations

- Messages, tooltips, loading texts and labels that were always English are now
  translated (Dutch and German), among them the radio, notification, trace and
  discovery messages and the Close button of dialogs.

### Links

- An unknown address after `#` now says "Page not found" before showing a chat.
- `#settings/handy-info` opens that settings section again after a reload.

### Accessibility

- Form fields and icon buttons that had no name for screen readers have one.
- Clickable table rows and sortable column headers work with Tab and Enter.
- With "reduce motion" set in the operating system, animations stop, the mention
  ticker stands still (scroll it by hand) and the map screensaver no longer
  starts by itself.

### Cleanup

- Removed unused API client functions and an unused packet filter module.
