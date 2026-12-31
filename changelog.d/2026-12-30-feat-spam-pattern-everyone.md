## Update 2026-12-30 (Spam Guard: a pattern that counts for everyone, and why Trusted contacts is empty)

Branch: `feat/spam-pattern-everyone`. No migration.

### Spam Guard

- **Block a pattern yourself** has a new choice, **Who it lets through**. **Known people and trusted names** is the default and behaves as before. **Nobody: it counts for everyone** also stops and marks known people, trusted names and trusted contacts.
- With **Until I remove it** such a pattern has no end: it keeps stopping people you know and trust until you remove it. The form says so, and **Active blocks** shows it on a line of its own. The other choices end within 7 days.
- **Try it** and the question before a broad pattern say that known people would be stopped too, and show their messages first.
- **Active blocks** says which patterns count for everyone. The same pattern blocked again with the other choice replaces the earlier block.
- Your own messages sent from RTFM-EV are not judged, so no pattern marks or holds them.
- An older version ignores the choice and lets known people through again.

### Trusted contacts

- An empty list says what makes a contact count, and how many contacts are left out because they are already on **Trusted names** or **Never-trusted names**. A search without a match says **No match**.
- Fixed: while Spam Guard is off, the list and its count now follow your contacts (favorite, pinned, direct messages). Before, they stayed as they were until a restart or a saved setting.
- Fixed: switching Spam Guard on reads the contacts before its rules are applied, not half a minute later.
