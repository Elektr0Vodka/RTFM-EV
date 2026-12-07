## Update 2026-12-07 (bookmarks tab sync race)

Branch `fix/bookmarks-tab-sync-race`. No migration.

### Bookmarks
- **A note changed in another tab right after the list loaded is shown.**
  The Bookmarks view could miss such a note and reload the list instead,
  which showed the old note. This also made a frontend test fail now and
  then in CI.
