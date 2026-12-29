## Update 2026-12-29 (Spam Guard: block by a text pattern)

Branch: `feat/spam-text-patterns`. Migration `_218` (`app_settings.malformed_strict_text`). New endpoint `POST /api/spam-guard/try-pattern`. Issue #709.

### Spam Guard

- **Block a pattern yourself** on the Blocking by message text tab: a regular expression for spam without a fixed text. New messages that match are marked as spam, and in Protect the repeater does not forward them. Only names Spam Guard does not know are affected.
- **Try it** shows what a pattern matches in the stored messages of the last 7 days before you save it.
- A pattern is refused when it does not compile, is too slow to check, matches an empty text, or matches messages of three or more known people.
- It covers one channel or all protected channels, and lasts as long as automatic blocks, 7 days, or until you remove it. That last choice is the only text block that does not end by itself.
- OpenHop: patterns need a node version with the `matches_regex` operator. The node is asked first. Without it the other blocks still work there and the page says that patterns only mark messages in chat.

### Slow patterns

- The check for slow patterns now also counts a repeated group of any length, such as `(a+)\1`. This applies to name patterns and the host repeater's `matches` rules too, when they are saved.

### Malformed messages

- New option **Malformed: short random text** (Settings > Protection, off by default): also flags messages of 3 to 12 random characters. Changing it checks stored messages again.
