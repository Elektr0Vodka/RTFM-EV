## Update 2026-12-21 (Chats keep their place when sorted by recent)

Branch: `fix/chat-recent-sort`

### Chat list and sidebar

- Fixed: after saving any setting that reloads the settings (for example setting
  one sidebar section to A-Z), the browser forgot when each chat last had a
  message. From the next message on, sections sorted by recent put chats with
  newer messages in the wrong place until the unread counts were loaded again.
  The same could happen at startup when the settings loaded last.
- Fixed: decrypting stored history could move a chat down in a list sorted by
  recent, because an old message overwrote the time of a newer one.
