## Update 2026-12-11 (Chat list column)

Branch `feat/chat-list-column`. No migration.

### Frontend
- **Chats in their own column on desktop.** From 1100 px wide the chats get a
  column between the sidebar and the conversation, and the sidebar keeps only
  the navigation (Add channel/contact, the Tools groups, Settings). Each row
  shows the contact's avatar or a colored channel tile, the name (nickname
  first), the time of the last message and that message on one line as
  "sender: text" ("You:" for your own), with unread counts, mute state and
  "new" dots. Favorites first, then newest message; sort by name instead.
  Filter pills All, Channels, Contacts, Favorites plus one per contact group,
  a search by name, nickname or key, Mark all as read, keyboard navigation
  (arrows, Home, End, Enter), and a fold button that collapses it to a strip
  of avatars with unread dots. The list is virtualised; a new message redraws
  only its own row. Previews update live from the WebSocket.
- **Setting "Chat list"** under Settings > Appearance and accessibility:
  "Separate column" (default) or "In the sidebar". Saved per browser.
  Narrower screens, tablets and phones keep the chats in the sidebar, rail
  and drawer as before. Works in the classic and the Atlas layout.
- The guided walkthrough points its "Your conversations" stop at the column.

### Backend
- **`GET /api/read-state/previews`**: the newest shown message of every
  conversation (text cut to 100 characters, sender, own or not, time). Same
  hide filters as the unread counts; never returns text for a channel without
  a stored key. One index seek per conversation: about 31 ms for 4,000
  conversations and 137,000 messages on a synthetic database (`/unreads` on
  the same data: about 212 ms, unchanged and still free of message text).

### Docs
- User Guide (EN/NL/DE) "Chat list", `docs/features/chat.md`,
  `docs/features/interface-and-settings.md`, `frontend/AGENTS.md`,
  `app/AGENTS.md`.
