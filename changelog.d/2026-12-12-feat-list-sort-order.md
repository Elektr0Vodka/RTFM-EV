## Update 2026-12-12 (order choice for the lists that only ran newest first)

Branch: `feat/list-sort-order`

### Lists

- Mentions, Bookmarks (the page and a chat's "Bookmarked only" view), Message Search, the Spam Guard Messages, held and activity lists, a contact's positions, TEAM beacons and tracker fixes, and the fleet asset log now have a **Newest first / Oldest first** switch, the same wording MeshDeck and the Packets pages use.
- The default is what each list always did (newest first). The choice is remembered per list in this browser (`rtfm-list-order-<list>` in localStorage).
- Oldest first is real, not a reversed newest page: the server sorts, so **Load more results** goes on from the oldest message, mention or bookmark.
- Mentions, Bookmarks and Message Search also have **Sort by**: Time, Conversation or Sender (Bookmarks: Bookmarked, Message time, Conversation, Sender). Name sorts run A to Z or Z to A, case-insensitive, and the choice is kept per list in this browser. The server does the sorting, so Load more works in every sort.
- The normal chat, MeshDeck's per-column order and the Packets order are unchanged.

### API

- `GET /api/messages/mentions`, `GET /api/bookmarks` and `GET /api/messages` take `order=newest|oldest` (default `newest`, anything else is a 422). Mentions and bookmarks page oldest first with `after` / `after_id`; message search keeps `offset`.
- The same three endpoints take `sort` (`time` default; `conversation`, `sender`; bookmarks also `message`). Name sorts accept `order=asc|desc`, page with `offset` and use a temporary sort over the matching rows, so they cost more than the time sorts on a very large history. The queries use the same indexes in both directions (no temporary sort).

### Docs

- The buddy tips and the notes under the lists say "newest first by default"; the User Guide (EN/NL/DE) and `docs/features/chat.md` describe the switch.
