## Update 2026-12-26 (channel imports)

Branch: `fix/channel-import-name-check`. No migration.

### Channels

- Importing a channel file now warns when a line would add a second channel under a name you already have with another key, or when two lines of the file use one name with two keys. It names those channels, as they read and with what is hidden in them, and wants a click on **Add anyway**. The server makes this check itself on the file as it reads it, and adds nothing from such a file until you agreed to exactly the names it found. A channel of whose name nothing is visible needs that yes too.
- Adding channels from the community catalog asks first in the same case.
- Names are compared as they read, as for channel links.

### API

- `POST /api/channels/import` answers 409 with the names when the file would add a second channel under a name there already is; the same request with exactly those names in `confirmed` imports it; `allow_name_clash=true` skips the check. The copy of your own channels between radios (several radios on one server) sends that itself.

### Docs

- The in-app guide (three languages) says so.

Checked in the tests; not tried in a browser against a running app.
