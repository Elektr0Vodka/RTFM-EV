## Update 2026-12-28 (Chat list: jump rail)

Branch: `feat/chat-list-rail`. No migration, no API change.

### Chat list

- A long chat list column has the jump rail of the Contact Manager: ticks on the right edge that take you to a group of chats. Sorted by recent activity: favorites, the days and months of the last message, then the chats without messages by when the contact was last heard. Sorted by name: favorites, then parts of the alphabet.
- Pointing at a tick shows the group and how many chats are in it. The ticks follow the sort order, the filter pills and the search, and the rail shows where you are.
- The rail lies over the empty edge beside the scrollbar, so the column stays as wide as it was and no time or unread count is covered. It fades after 3 seconds without use and goes away after 15.
- It needs a mouse or touchpad. The folded strip, the sidebar's own chat list, tablets and phones are unchanged.

### Contact Manager

- With the Windows 95 theme the ticks of the jump rail were drawn as raised buttons, wider than the rail. They are plain ticks again, also with Paper Grove, which drew a line under each one.

### Settings

- **Appearance and accessibility > Jump rail** now switches both rails, in the Contact Manager and on the chat list.
