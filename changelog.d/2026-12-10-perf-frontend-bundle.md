## Update 2026-12-10 (Faster first load: smaller main bundle, precompressed files)

Branch `perf/frontend-bundle`. No migration, no new dependency.

### Performance
- The app's main script is about 60% smaller (4.97 MB to about 2.05 MB; about
  1.40 MB to about 0.47 MB on the wire with brotli). Phones and Pi-hosted
  instances start faster.
- Dutch and German translations are loaded only for users who choose them.
  A saved Dutch or German choice is fetched alongside the main script, and the
  app waits for it (up to 3 seconds) instead of showing English first. If the
  language cannot be loaded when switching, the app stays in the current
  language and says so.
- The map engine and the chart library now load with the first map, chart or
  contact/channel info panel that needs them, instead of with the app. The
  contact info pane, the location picker, the line of sight dialog and the
  channel pane's hop-width chart show a short loading state on first open.
- The build now writes brotli (`.br`) and gzip (`.gz`) copies of its scripts,
  styles and data files, and the server sends those to browsers that accept
  them. Before, the server gzipped the main script on every load, which took
  0.5 to 1 second of CPU on a desktop and more on a Pi. Builds without these
  copies (older prebuilt releases, other build setups) are served as before.
- A full `npm run build` takes a little longer because of the compression
  step (about 9 seconds on the test desktop; slower machines take longer).
