## Update 2026-12-25 (Learn from chat)

Branch: `fix/chat-words-limits`. No migration.

### Channel finder

- Learn from chat now ignores filtered messages and has an hourly limit. Messages flagged as spam, as a repeat, as malformed, by a hidden name or as a listed bot teach no words and count no `#channel` mentions, live or in a scan of stored chat.
- Live learning reads a message a few minutes after it arrived, so a flag that comes a little later is seen.
- At most 300 new words and 300 new `#channel` names are taken per hour, the most used first, and the review list holds at most 5000 words. A word that did not fit is taken when it is used again.

### Docs

- The in-app guide (three languages) and `docs/features/library.md` describe it.

Words and names taken before this update stay as they are. Checked in the tests.
