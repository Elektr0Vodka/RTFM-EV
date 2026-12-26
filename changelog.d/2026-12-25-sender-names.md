## Update 2026-12-25 (sender names)

Branch: `fix/sender-names`. No migration.

### Chat

- A channel sender matched by name only is now marked as such: the **Details** block of a channel message has a **Sender** line that says **by name only**. It says **signed** only for a message signed with the key of that same contact.
- Chat shows a sender name without characters that cannot be seen or that change the reading direction. Blocked names, name patterns and bot lists are compared with the name in that form, on both sides, so an entry also matches a name written with characters that are not shown, or with other spaces. This holds for hiding messages, the Bot marker, **Never a bot**, alarms and push; a name pattern is tried on the name as sent, as compared and as shown. Names that differ only in how an emoji is written compare as the same. **Block forwards** and Spam Guard's own lists compare the name as it was sent. Entries saved earlier keep working, and names are stored as they were sent.
- **Unblock** on a contact now lifts the block however the entry was saved.
- When a sender name holds characters that are not shown, the **Sender** line in **Details** writes them out, also for a name with brackets.
- A channel message whose sender is matched by name no longer counts as that contact being heard on the current radio settings (contact page, **Heard on**). Adverts, direct messages and signed channel messages still do.
- A copy of your own channel message that came through no repeater is no longer counted as heard.

### Docs

- `docs/features/chat.md`, `docs/security.md` and the in-app guide (three languages) describe how sender names are handled.

Not tried on a real radio; checked with crafted messages in the tests.
