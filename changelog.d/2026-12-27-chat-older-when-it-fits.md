## Update 2026-12-27 (Chat: older messages with filters on)

Branch: `fix/chat-older-when-it-fits` (#675). No migration.

### Chat

- Older messages now load when the messages you see do not fill the screen, for example with filters on. Before, they only loaded on scrolling, and a list that fits the screen cannot scroll. RTFM-EV looks back up to 1,000 messages by itself, so a strict filter does not load the whole history.
- The line at the top of the list is now a button, and turning the mouse wheel up at the top works too. Both look further back.
- With filters on, the list stays where you were reading when older messages come in. It could jump, because hidden messages were counted too.
- A new message no longer moves the list while you read at the top of it.
