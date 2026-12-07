## Update 2026-12-07 (sidebar rail chats, tablet rail, phone chat switcher)

Branch `feat/sidebar-rail-switcher`. Frontend only, no migration; the new state
is localStorage only. Nothing goes over the air.

### Sidebar
- The collapse/expand button moved from the bottom to the top of the sidebar.
  `[` toggles it as well, unless you are typing in a field or a dialog is open
  (AltGr+8 on German layouts). The choice is stored as before
  (`remoteterm-sidebar-rail-collapsed`).
- The collapsed rail shows your favourites and then your 8 most recent other
  conversations below the tool icons, as avatars with unread badges (red for a
  direct message or a mention). The name shows next to the rail on hover and
  keyboard focus; click opens the conversation. Hidden sections and favourite
  groups, the Favorites Order and per-group sort follow the sidebar settings;
  blocked contacts and muted channels stay out of the recent list. Tools and
  chats scroll separately, so the rail never overflows.
- Tablet widths (768 to 1099 px) start with the rail when you never chose
  expanded or collapsed; an explicit choice wins on every width, and Reset to
  defaults hands it back to the width. 1100 px is where the conversation header
  already switches to its wide layout.

### Phone
- **Switch chat** (two arrows, left of the conversation name) opens a bottom
  sheet with favourites and recent conversations, and **All chats** to open the
  full drawer. A dot on the button means another conversation has unread
  messages.

### Docs
- Manual (EN/NL/DE) Sidebar and Command palette sections, README interface
  list, `frontend/AGENTS.md` (storage key, breakpoint, shortcut, components).
