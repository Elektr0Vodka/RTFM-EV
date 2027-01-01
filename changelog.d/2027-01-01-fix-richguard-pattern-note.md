## Update 2027-01-01 (RichGuard: note for patterns on an OpenHop radio)

Branch: `fix/richguard-pattern-note`. No migration.

### RichGuard

- **Block a pattern yourself** now says, on an OpenHop radio, that a pattern for spaces or line breaks at the end of a message (such as `\s{2,}$`) only marks messages in chat. OpenHop removes those before its rules see the text, so the node does not stop them.
