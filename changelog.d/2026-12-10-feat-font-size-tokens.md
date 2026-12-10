## Update 2026-12-10 (font-size tokens)

Branch `feat/font-size-tokens`. Frontend only, no migration.

### Look and feel

- Text sizes come from one small scale: `text-micro` (10px), `text-tiny` (11px), `text-xs` (12px), `text-compact` (13px) and Tailwind's `text-sm` and up. 939 hand-typed sizes in 187 files now use it. At the default font size the text is the same size as before.
- Text that was set in px (badges, chart captions, Mesh Health and Performance tiles, 211 places) now follows the font-size setting in Settings, like the rest of the page.
- Two one-off sizes moved to the nearest step: 10.4px to 10px and 11.2px to 11px. 16 places that used 12px through `text-[0.75rem]` now use `text-xs`, which also sets Tailwind's 16px line height.
- Chart text drawn in SVG units, Recharts ticks, map markers, the Wardrive page and a few glyphs in fixed-size boxes keep their own sizes.

### Developers

- `scripts/font_size_tokens.py` rewrites hand-typed sizes to the tokens (`--check` lists what is left, `--dry-run`, `--stats`). Mapping and exceptions: `frontend/font-size-tokens.json`.
- ESLint rule `local/no-arbitrary-font-size` fails on new `text-[..]` sizes and literal `fontSize` values outside the exceptions.
- `cn()` knows the new tokens, so a token next to a text colour keeps both.
