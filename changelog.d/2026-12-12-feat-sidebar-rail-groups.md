## Update 2026-12-12 (Calmer collapsed sidebar)

Branch `feat/sidebar-rail-groups`. No migration.

### Frontend
- **The collapsed sidebar shows one icon per tool group** instead of one per
  tool: 7 icons instead of 25 with every feature on. An icon opens a menu beside
  it with the tools of that group, in your own order and without hidden tools.
  It works by mouse and keyboard (Enter, Space or right arrow opens, up and down
  move, Escape or left arrow closes).
- The group with the open page is marked, and so is the open tool in its menu. A
  dot on the Library icon shows that the Channel Finder is running. A group with
  one visible tool opens that tool directly.
- New setting **Collapsed sidebar** (Settings > Appearance and accessibility):
  **Groups** (default) or **Every tool**, saved per browser.
- The guided walkthrough points at the group icons while the sidebar is
  collapsed.
- **No chat avatars in the collapsed sidebar while the chat list column has the
  chats** (both column choices, from 1100 px wide). With "In the sidebar" and on
  narrower screens they stay.
- The **Chats** entry turns red for an unread direct message too, not only for a
  mention, like the other unread marks.
- The expanded sidebar and the phone menu are otherwise unchanged.
- **New browsers start with the chat list "Separate column, only with chats"**:
  the column shows with a chat open and tool pages get the full width. A browser
  that used RTFM-EV before keeps what it had.

### Docs
- User Guide (EN/NL/DE), `docs/features/interface-and-settings.md`,
  `docs/features/chat.md`, `frontend/AGENTS.md`.
