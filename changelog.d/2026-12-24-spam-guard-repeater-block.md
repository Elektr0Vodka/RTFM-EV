## Update 2026-12-24 (Spam Guard: mark what a repeater block catches in chat)

Branch `fix/spam-guard-repeater-block`. Follows from #591. No migration. One new setting, off by default.

### Spam Guard

- **Mark what a repeater block catches as spam in chat**, a new switch on the Blocking by source repeater tab. A repeater block stops your repeater from passing messages on; in your own chat they still appeared without a marker. With the switch on, new messages a repeater block catches get the Spam marker, and **Hide spam** hides them and keeps them out of unread counts and notifications.
- Trusted names and allowed texts are not marked, and **Not spam** takes the marker off again.
- What your repeater forwards does not change, and neither do the numbers on the overview: these messages still count as Genuine held and stay listed under Possibly genuine, held.

### Docs

- The protection page and the User Guide (EN, NL, DE) now say that a repeater block is about forwarding, not about your own chat.
