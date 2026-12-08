## Update 2026-12-08 (Dashboards: storage and API)

Branch `feat/dashboards-api`. Migration `_188` (`dashboards`).

### Backend
- **Dashboards table and API for user-built pages.** New table `dashboards`
  holds one JSON document per dashboard (cards with their grid position and
  their own settings), with a built-in "My Node" row (`my-node`) seeded by the
  migration. `/api/dashboards` lists, creates (empty or from an imported
  document), saves, reorders and deletes dashboards; the built-in one cannot
  be deleted or renamed and can be reset to the default layout. The server
  checks the document (format `rtfm-ev-dashboard` version 1, a 12-column grid,
  card sizes, at most 60 cards and 8 KB of settings per card, at most 50
  dashboards) and refuses a document from a newer version with a clear
  message. Card types it does not know are kept unchanged. Local only:
  nothing is sent over RF. The pages themselves follow in the frontend change.
