## Update 2026-12-31 (more repeater blocks fit in RichGuard)

Branch: `fix/richguard-one-rule-per-block`. No migration.

### RichGuard

- A repeater block now takes one forwarding rule, however many channels RichGuard protects. It took one rule per channel, so with twelve channels only 24 repeater blocks fitted under the default limit of 300 rules, and the older ones stopped working without a clear sign. Now 288 fit.
- The same goes for a lockdown, held links (one rule per kind of link) and text patterns.
- On an OpenHop node the rules are replaced by themselves at the next sync. The name of such a rule no longer ends with a channel key when it is for more than one channel.
