## Update 2026-12-24 (Spam Guard trust and lockdown)

Branch: `fix/spam-guard-trust`. No migration.

### Spam Guard

- **Trusted contacts** now trusts contact names only for contacts you have marked or talked to: favorites, contacts pinned to the radio, and people you exchanged direct messages with. A contact you have only heard does not count. The switch keeps its name and your setting.
- What changes when the switch is on: someone who was on the list only because their contact was stored is judged like everyone else. People Spam Guard has learnt stay on Known people and notice nothing. To keep someone trusted, mark the contact as a favorite or add the name to **Trusted names**. Spam Guard says this once in its Activity list.
- The automatic lockdown is harder to start and to slip past. It needs repeaters that normally carry ordinary chat, goes on only while the flood does, and lasts at most 2 hours a day.
- During a lockdown, also one you start yourself, a known name gets through from the repeaters it is usually heard from. A sender with a valid MCMP v3 signature from a trusted contact also gets through from a new place.
- Outside a lockdown known people are judged as before, and Monitor still only flags.
- A lockdown now writes one "known people" rule per usual repeater (at most 40 per channel) instead of one per channel, within the existing rule limit.
- Not tried on a real radio or a real OpenHop node.
