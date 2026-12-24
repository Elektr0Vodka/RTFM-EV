## Update 2026-12-24 (channel export keeps names)

Branch `fix/channel-export-names`. No migration.

### Channels

- Channel export no longer puts `#` in front of names that lack it, so a private channel keeps its exact name through export and import. Import keeps the name as written and no longer marks every channel as a hashtag channel.
- A file from an earlier export is still read: the added `#` is removed from channels whose key is not derived from that hashtag name.
- The import preview handles channel names that contain ` - `.
