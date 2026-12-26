## Update 2026-12-26 (small fixes to the spam site importer)

Branch `fix/event-importer-lows`. No migration.

### Event log

- The spam site's data is now taken up to 1 MB (was 4 MB), downloaded or chosen as a file, so a bad file cannot stall the app for long.
- Importing your own backup no longer adds an empty built-in **Spam site** category next to a category of that name you made yourself.
- The notice that the source holds as many events as it may goes as soon as you delete some.

### Bot lists

- A cookie a subscribed list's server sets while redirecting is no longer sent on, also not to the next host.
