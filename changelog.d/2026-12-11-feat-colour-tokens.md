## Update 2026-12-11 (colour tokens)

Branch `feat/colour-tokens`. Frontend only, no migration.

### Look and feel

- Status text (warnings, "active", "saved", region notes) now uses one readable colour per status: the theme's own status colour on dark themes, and a darker shade on light themes, at least 4.5:1 on every theme. Before, several of these were light yellow or green on white (under 2:1 on the light themes).
- Category colours (the byte fields in the raw packet inspector, chart series on Contact info, Mesh Trends, Mesh Health, repeater telemetry, SNMP and My Node) keep their hue on every page and use a darker shade on light themes, so lines and borders stand out from white cards.
- The TransportFlood and TransportDirect badges in the packet list use a category text colour that is at least 4.5:1 on every theme (the purple badge was 2.5:1 on the light themes).
- Paper Grove: the keyboard focus outline is a little darker, 3.3:1 against the page (was 2.98:1).
- On dark themes a few colours moved to the theme's status colour or the 500 shade of their hue: status text from the lighter 300/400 shades, the inspector's selected-field borders and rings from the 600 shade, the hourly-activity lines on Contact info from blue-600 and orange-600.
- The live dot on the map's playback bar uses the theme's error colour and its text colour.
- Map paint and markers, share cards, Wardrive, the QR code, avatars and the packet-type colours keep their own colours.

### Developers

- New colour tokens in `src/index.css`: `text-success-text`, `text-warning-text`, `text-info-text`, `cat-<hue>` (18 category colours), `text-cat-<hue>-text` (category text), and `text-region-override`. Charts take category colours from `CAT` and the shared series lists in `components/charts/chartTheme.ts`.
- `scripts/colour_tokens.py` rewrites palette classes and palette hex strings to the tokens (`--check` lists what is left, `--dry-run`, `--stats`, `--contrast`). Mapping and exceptions: `frontend/colour-tokens.json`.
- ESLint rule `local/no-hard-coded-colour` fails on new palette classes and colour literals outside the exceptions.
- `themes.css`: Monochrome's rules that repeated its own token values on `.bg-card`, `.bg-popover`, `.bg-primary` and the bubbles are gone; the remaining utility-class selectors draw theme chrome (gradients, glass, bevels, radii).
