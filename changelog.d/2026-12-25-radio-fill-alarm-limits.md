## Update 2026-12-25 (contacts on the radio, alarm limits)

Branch: `fix/radio-fill-alarm-limits`. No migration.

### Contacts

- The choice of contacts kept on the radio now favours people you have written to. With radio residency on Auto, the places after favorites go first to people you wrote a direct message to, then to people who only wrote to you (at most half of the places left), then to contacts heard by advert. In the last two groups the contacts known longest go first, and contacts first heard in the last day share at most a quarter of the places after the favorites. A place nobody else needs still goes to them. Pinned contacts, favorites, loadouts and waiting Send later messages are unchanged.
- A contact read from the radio's own list that the app has not heard yet counts as long known.

### Chat

- Distress alerts have an additional hourly limit: at most 20 alarms in an hour sound and push, next to the existing limits (three per sender in 10 minutes, five in a minute). The rest are kept in the banner without siren or push.
- The banner now shows this: it lists the alarms it kept under **Kept without siren or push**, and marks the newest alarm when it is one of them. One push says that further alarms are silent.
- **Acknowledge** lets new alarms sound again at once. Without it they do after an hour, also over a restart of the server.
- A direct message from a contact you marked favorite, or wrote to yourself, is never held by the hourly limit.

### Docs

- The in-app guide (three languages), `docs/features/chat.md` and `docs/features/contacts-and-radio.md` describe both.

Not tried on a real radio or with a real push subscription; checked in the tests.
