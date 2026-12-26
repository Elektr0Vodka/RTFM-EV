## Update 2026-12-26 (channel imports)

Branch: `fix/channel-import-name-check`. No migration.

### Channels

- Importing a channel file now warns when a line would add a second channel under a name you already have with another key, names those channels, and wants a second click on **Import**.
- Adding channels from the community catalog asks first in the same case.
- Names are compared as they read, as for channel links.

### Docs

- The in-app guide (three languages) says so.

Checked in the tests; not tried in a browser against a running app.
