## Update 2026-12-25 (sender names)

Branch: `fix/sender-names`. No migration.

### Chat

- Names are cleaned of invisible characters, and a channel sender matched by name only is now marked as unverified: the **Details** block of a channel message has a **Sender** line that says **by name only**, or **signed** for a message signed with that contact's key.
- A name is stored without characters that cannot be seen or that change the reading direction, for node names from adverts and from the radio's contact list and for sender names in channels. Blocked names, name patterns and bot lists are compared with that name. Names already stored are not rewritten; a node's name is put right by its next advert.
- A channel message whose sender is matched by name no longer counts as that contact being heard on the current radio settings (contact page, **Heard on**). Adverts, direct messages and signed channel messages still do.
- A copy of your own channel message that came through no repeater is no longer counted as heard.

### Docs

- `docs/features/chat.md`, `docs/security.md` and the in-app guide (three languages) describe how sender names are handled.

Letters from different alphabets that look alike are not treated as the same. Not tried on a real radio; checked with crafted messages in the tests.
