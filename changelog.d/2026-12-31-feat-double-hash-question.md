## Update 2026-12-31 (Adding a channel: no accidental ##)

Branch: `feat/double-hash-question`. No migration.

### Channels

- A `#` pasted in the **Hashtag channel** field, which already has one in front, no longer makes a channel with `##` unnoticed. With **Permit capitals, whitespace, and extended characters** on, the dialog asks which channel you mean, for example `#Test` or `##Test`: both are valid and different channels. With it off, the extra `#` is left out.
