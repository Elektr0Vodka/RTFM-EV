## Update 2026-12-30 (Spam Guard: block a broad pattern anyway)

Branch: `feat/spam-pattern-block-anyway`. No migration. Issue #709.

### Spam Guard

- A text pattern that matches messages of three or more known people is no longer refused outright. The page shows how many people it matches, and **Block anyway** saves it. Known people still pass, but ordinary chat from new names is held back too.
- **Block pattern** now checks the stored messages first when you did not press **Try it**, and shows a problem next to the pattern instead of in a short notice.
- Fixed: spaces at the start or end of a pattern were removed, so ` {2,}$` was refused with "nothing to repeat" and `cheap ` also matched `cheapradio`. They count now, the page says so, and the list of blocks shows such a pattern in quotes.
- On an OpenHop radio a pattern on spaces at the end of a message only marks it in chat, because the node cuts those spaces off before its rules see the text.

### API

- `POST /api/spam-guard/action` with `block_pattern` takes `anyway: true` to skip the check on known people. Every other check still applies.
