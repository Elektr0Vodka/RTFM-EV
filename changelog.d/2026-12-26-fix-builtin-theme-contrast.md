## Update 2026-12-26 (readable warning and error colours in the built-in themes)

Branch: `fix/builtin-theme-contrast`

### Themes

- Original: dark text on the warning colour (was white, 2.1:1).
- Light: darker warning colour, white text on it.
- iPhone: darker warning and error colours.
- Paper Grove: darker warning, error and primary colours (also the Send button gradient), white text on warnings.
- Windows 95: deeper red for errors, burnt orange for warnings with white text on it, slightly darker quiet text. Warning and error text on the teal page now has a grey window surface behind it.
- Pairs against the teal page itself stay below 3:1 in Windows 95 and are listed, with a floor, in the test.

### Toasts

- A toast with keyboard focus shows a ring in the theme colour again.

### Tests

- `builtinThemeContrast.test.ts` fails when a safety pair of a built-in theme is below 3:1.
