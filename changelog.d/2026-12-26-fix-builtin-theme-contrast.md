## Update 2026-12-26 (readable warning and error colours in the built-in themes)

Branch: `fix/builtin-theme-contrast`

### Themes

- Original: dark text on the warning colour (was white, 2.1:1).
- Light: darker warning colour, white text on it.
- iPhone: darker warning and error colours.
- Paper Grove: darker warning, error and primary colours (also the Send button gradient), white text on warnings.
- Windows 95: maroon error colour, dark brown warning colour with white text on it, darker quiet text.
- One pair stays below 3:1: error text on a see-through error tint over the Windows 95 teal page (2.4:1).

### Tests

- `builtinThemeContrast.test.ts` fails when a safety pair of a built-in theme is below 3:1.
