## Update 2027-01-01 (RichGuard: a pattern that only marks, without a rule in OpenHop)

Branch: `feat/richguard-pattern-local-only`. No migration.

### RichGuard

- New: **What happens to a match** in **Block a pattern yourself**. **Only mark it here, no rule** marks matching messages as spam in RTFM-EV and makes no rule on the OpenHop node or the host repeater, so the repeater still forwards them. The default stays as it was: mark it and make a rule.
- **Active blocks** says **no rule, only marked here** for such a pattern. **Make a rule** and **No rule** change it later; for patterns these replace **Enforce** and **Observe only**, which did the same.
- **Try it** now says that matches would be caught instead of stopped, which fits both choices.
