## Update 2026-12-24 (Spam Guard lists: groups, folding and steady rows)

Branch `feat/spam-guard-lists`. Closes #572 and #574. No migration, no new settings, no change to what any button does.

### Spam Guard lists

- **Active blocks is grouped by kind** (Repeaters, Routes, Texts, Messages containing all of, Links, Lockdown), each with its count and its own **Show more**. A kind without blocks is left out, and the duplicate suppression checkbox still filters inside the groups.
- **Long lists fold.** Recent messages, similar messages, activity, held messages, known people, trusted contacts, the exception lists, spam sources, replay samples and the bot exceptions have a heading with a count that folds the list away. The browser remembers each one.
- **Show more everywhere.** It now says how many are left. Lists that had no limit (similar messages, exception lists, spam sources, learnt routes of a block, bot exceptions) show a first batch.
- The list of trusted contacts starts folded, as before.

### Layout

- **Buttons keep a column on the right.** Long names and texts wrap in their own column instead of pushing the buttons under them. In a narrow list, such as on a phone, the buttons sit under the text in every row.
- Spam sources rows stack on a narrow screen, and two settings dropdowns no longer stick out of the page at phone width.
- Long bot list and profile names wrap instead of being cut off.
