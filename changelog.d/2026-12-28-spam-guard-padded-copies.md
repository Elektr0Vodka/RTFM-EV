## Update 2026-12-28 (Spam Guard: copies with added spaces)

Branch `fix/spam-guard-padded-copies`. No migration.

### Spam Guard

- **Duplicate suppression** also holds back a copy that carries the first sender's own name and has spaces added after the text. Until now such a copy passed as that person sending their message again.
- Someone who sends their own message again still gets through, also when the message itself ends in a space.
- This applies to **Block repeats from: Other names**, the default. The host repeater drops these copies. On an OpenHop node they are only marked as Duplicate in chat, because the node cuts the added spaces off before its rules see the text.
