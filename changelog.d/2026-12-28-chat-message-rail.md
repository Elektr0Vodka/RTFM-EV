## Update 2026-12-28 (Chat: jump rail)

Branch: `feat/chat-message-rail`. No migration. New endpoint `GET /api/messages/days`.

### Chat

- A long chat has the jump rail of the Contact Manager and the chat list: a tick per day on the right edge, the oldest at the top. In a chat of many days the older days are joined to months.
- Pointing at a tick shows the day and how many messages it has. A click goes to the first message of that day. A day that was not loaded yet is loaded first, and the chat stays as it is until it is there.
- The rail counts the whole chat, not only the loaded part, and leaves out what your filters hide. It does not know the Hide unscoped filter.
- It needs a screen of 1024 px or wider and a mouse or touchpad. Room server chats have no rail, because their posts are not in the order they came in.

### Settings

- **Appearance and accessibility > Jump rail** switches all three rails.

### API

- `GET /api/messages/days?type=&conversation_key=&tz=` returns the messages of one conversation per local day.
