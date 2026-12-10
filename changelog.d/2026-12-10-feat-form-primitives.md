## Update 2026-12-10 (shared form controls)

Branch `feat/form-primitives`. No migration.

### Interface

- Drop-down menus and multi-line text boxes now look the same across the app, with the same border, corner radius, keyboard focus ring, disabled look and invalid look as the text fields. They are still the browser's own controls, so phones keep their native picker.
- Checkboxes in Settings now use the same themed checkbox as the rest of Settings. The two bulk delete lists keep the browser's checkbox, because they support Shift-click range selection.
- The "remote CLI" and "sensor push" toggles are now real switches.

### Development

- New `Select`, `Textarea` and `Switch` components in `frontend/src/components/ui/`; `Checkbox` gained a small size.
- ESLint rejects a raw `<select>` or `<textarea>` outside `components/ui/`.
