## Update 2026-12-25 (contacts on the radio, alarm limits)

Branch: `fix/radio-fill-alarm-limits`. No migration.

### Contacts

- The choice of contacts kept on the radio now favours people you have written to. With radio residency on Auto, the places after favorites go to people you exchanged direct messages with, the ones you wrote to yourself first, then to contacts heard by advert. In both groups a contact known for more than a day goes before one first heard today; within a group the most recent one still goes first. Pinned contacts, favorites, loadouts and waiting Send later messages are unchanged.

### Chat

- Distress alerts have an additional hourly limit: at most 20 alarms in an hour and 60 in a day sound and push. The rest are kept in the banner without siren or push, like the alarms over the existing limits (three per sender in 10 minutes, five in a minute).

### Docs

- The in-app guide (three languages) and `docs/features/contacts-and-radio.md` describe both.

Not tried on a real radio; checked in the tests.
