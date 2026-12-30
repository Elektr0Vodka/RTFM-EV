## Update 2026-12-30 (Spam Guard: find the contacts that do not count)

Branch: `feat/spam-contact-search`. No migration.

### Spam Guard

- **Find a contact** under Trusted contacts now also names the stored contacts that match but do not count, and says why: only heard so far, a repeater, room server or sensor, already on **Trusted names**, or on **Never-trusted names**.
- **Make favorite** next to a person who does not count yet makes them a favorite, and so trusted. As with any favorite, the contact is also put on the radio.
- A favorite set or cleared anywhere in the app counts in Spam Guard at once, instead of after up to 30 seconds.
- The search takes a space, `-` and `_` for the same, so `NL_AER` finds `NL-AER`. This is for searching only: who is trusted still depends on the exact name.
