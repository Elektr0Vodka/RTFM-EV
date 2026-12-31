## Update 2026-12-30 (Spam Guard: block a repeater from its contact page or from a list)

Branch: `feat/spam-repeater-block-picker`. No migration.

### Spam Guard

- A repeater's contact page has **Block this repeater in Spam Guard**. It shows the blocks that exist for that repeater, with a button to remove each.
- **Block a repeater yourself** can choose the repeater from a searchable list of known repeaters. Typing the hash still works.
- Before you confirm, both places show the hash that will be blocked, the other known repeaters that share it, what the block holds back in the current mode and how long it lasts. You choose the hash length (1, 2 or 3 bytes). A block catches routes of its own length only, and the page says so.
- **Block repeater** is now greyed out until the text in the field is a hash, instead of showing an error afterwards.
