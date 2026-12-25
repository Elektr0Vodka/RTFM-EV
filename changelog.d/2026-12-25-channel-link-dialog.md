## Update 2026-12-25 (channel links in chat)

Branch: `fix/channel-link-dialog`. No migration.

### Chat

- Adding a channel from a link now warns when you already have a channel with that name. The question then says that the link adds a second channel of that name, with a key its sender knows.
- A link to a channel you already have says so at once, without a question.
- A channel link whose name holds characters that cannot be seen is not offered as a link and stays plain text. This also holds for the **Channel link** field.

### Docs

- The in-app guide (three languages) describes it.

Checked in the tests; not tried in a browser against a running app.
