## Update 2026-12-22 (Apprise: mention-only alerts, retry per URL)

Branch: `feat/apprise-mention-only`

### Apprise integration

- Added: **Only channel messages that mention me**. Channel messages are then
  sent only when they contain `@[your radio name]`. Off by default, direct
  messages are not affected. No migration.
- Fixed: when one URL failed, the whole list was sent again, so working URLs
  got the same alert up to three times. Only the failed URL is retried now.
- Fixed: a URL that Apprise refuses was silently ignored. It now shows as an
  error on the integration, also before the first message.
- Fixed: the status could show an error from an earlier attempt instead of the
  latest failure.
- Fixed: Apprise wrote a URL it could not parse to the log in full. URLs in log
  lines and errors are now hidden.
