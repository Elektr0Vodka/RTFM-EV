## Update 2026-12-22 (display feed for wall displays and small screens)

Branch: `feat/display-feed`

### API

- Added: `GET /api/display/feed` returns the latest channel messages, channel
  activity over a chosen window and recently heard contacts in one call, with
  `generated_at` and whether the radio is connected. Read-only, behind the
  normal login, no migration.
- Direct messages and room server messages are never part of it, and what the
  chat hides (blocked senders, muted channels, spam and the other hide
  settings) is left out. See `docs/integrations/display-feed.md`.
