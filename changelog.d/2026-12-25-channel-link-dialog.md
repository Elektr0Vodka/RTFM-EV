## Update 2026-12-25 (channel links in chat)

Branch: `fix/channel-link-dialog`. No migration.

### Chat

- Adding a channel from a link now warns when you already have a channel with that name: in the question of a link in chat, and under the **Channel link** field when you paste one. It says that the link adds a second channel of that name, with a key its sender knows.
- The name is compared as it reads: characters that cannot be seen and wide forms of a letter make no difference, and the new channel gets the name without what cannot be seen.
- The question shows how the key starts, to compare with the person who shared the link.
- A link to a channel you already have says so at once, without a question.
- With a pasted link, **Create** checks your channels again and asks for a second click before it adds a channel of a name you already have.
- When your channels cannot be read, nothing is added and a message says so.
- A `#` channel whose name holds a joiner, a double space or a letter written in parts is added from its link again; its key comes from the exact name.

### Docs

- The in-app guide (three languages) describes it.

Checked in the tests; not tried in a browser against a running app.
