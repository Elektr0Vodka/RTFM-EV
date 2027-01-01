## Update 2027-01-01 (RichGuard: clear when a repeater block is not made)

Branch: `fix/richguard-block-not-made`. No migration.

### RichGuard

- **Block a repeater yourself**, **Block a text yourself** and **Block a pattern yourself** are now at the top of their tabs, above the settings.
- **Block a repeater yourself** now says that the block is not made yet while a hash is filled in, and that **Save settings** does not make it. Before, a hash that was typed but not confirmed with **Block repeater** was gone after a refresh without a word.
- The policy editor for an OpenHop node refuses rule names that start with `rtfm-spam:` and points to the block form. RichGuard removes such a rule within a minute when it did not write it. A rule made in OpenHop's own web page is not checked.
- The **Policy** tab says that a rule added there is not a RichGuard block and is not counted as one.
- On a phone the text field of **Block a text yourself** is wide enough to type in again.
- **Messages** shows spaces and line breaks at the end of a caught message as `␣` and `↵`, and says how many there are, so it is clear why a pattern such as `\s{2,}$` caught it.
- **Caught by** adds **counts for everyone** for a pattern that also stops known people.
