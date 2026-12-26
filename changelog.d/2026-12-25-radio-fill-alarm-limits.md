## Update 2026-12-25 (contacts on the radio, alarm limits)

Branch: `fix/radio-fill-alarm-limits`. Migration `_207`.

### Contacts

- The choice of contacts kept on the radio now favours people you have written to. With radio residency on Auto, the places after favorites go first to people you wrote a direct message to, then to people who only wrote to you (at most half of the places left), then to contacts heard by advert. In the last two groups contacts first heard more than 30 days ago and heard again in the last 30 days go first, then the others known for more than a day, then new ones. Contacts first heard in the last day share at most a quarter of the places after the favorites. A place nobody else needs still goes to them. "Wrote to" means a direct message sent from this app. A contact you wrote to before this update counts when a message to them was confirmed, or once you write again. Pinned contacts, favorites, loadouts and waiting Send later messages are unchanged.
- A contact the radio holds that this server has not heard yet shares the places of new contacts.
- Reading stored packets again for a contact (the scan for older direct messages) no longer stores a message as sent by you; what you send is stored when it is sent.

### Chat

- Distress alerts have an additional hourly limit: at most 20 alarms in an hour sound and push, next to the existing limits (three per sender in 10 minutes, five in a minute). The rest are kept in the banner without siren or push.
- The banner now shows this: it lists the alarms it kept under **Kept without siren or push**, and marks the newest alarm when it is one of them. One push, in the language of the app, says that further alarms are silent.
- **Acknowledge** lifts the hourly limit at once, also over a restart of the server. The limits per sender and per minute are not lifted.
- When held alarms follow one that sounded, the banner keeps the newest one that sounded in front.
- A direct message from a contact you marked favorite, or wrote to yourself, is never held by the hourly limit. A post in a room is not such a message.

### Docs

- The in-app guide (three languages), `docs/features/chat.md` and `docs/features/contacts-and-radio.md` describe both.

### Database

- Migration `_207` adds `messages.sent_here` (1 for a direct message this app sent) and marks the existing direct messages of yours that were confirmed. On a copy of a real database (20 562 messages) it took half a second; a second run changes nothing.

Not tried on a real radio or with a real push subscription; checked in the tests.
