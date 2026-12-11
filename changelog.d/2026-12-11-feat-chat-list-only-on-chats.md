## Update 2026-12-11 (Chat list column only with chats)

Branch `feat/chat-list-only-on-chats`. No migration.

### Frontend
- **Third choice for "Chat list": "Separate column, only with chats".** The
  column shows while a channel, a contact chat or a contact's info page is
  open. Every other page (map, Mesh Health, Packets, Contacts, Settings and so
  on) gets the full width. The column's search, filter, scroll position and
  folded state are kept while it is hidden.
- In that mode the sidebar has a **Chats** entry, also in the collapsed rail,
  with the total unread count. It opens the chat that was open last, or the
  first one in the list.
- The setting is now a list of three options with a line of explanation each.
  "Separate column" stays the default and behaves as before, and so does "In
  the sidebar". Nothing changes below 1100 px or on phones.
- The guided walkthrough points its "Your conversations" stop at the Chats
  entry while the column is hidden.

### Docs
- User Guide (EN/NL/DE) "Chat list", `docs/features/chat.md`,
  `docs/features/interface-and-settings.md`, `frontend/AGENTS.md`.
