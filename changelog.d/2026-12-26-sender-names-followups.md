## Update 2026-12-26 (names, follow-ups)

Branch: `fix/sender-names-followups`. No migration.

### Chat

- A blocked name that has nothing visible in it is treated as blocked again in the chat list column and in the Contact manager, and **Never a bot** holds for such a name.
- A name pattern is now read the way a name is: an emoji with or without its colour selector, an accent written apart or not, and another kind of space in the pattern match the same names.
- For a sender name of which nothing is shown, **Details** now says so instead of showing an empty name.

### Docs

- The in-app guide (three languages) and the bot list texts say how names and patterns are compared.

Checked in the tests; not tried in a browser against a running app.
