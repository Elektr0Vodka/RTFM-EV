# Display feed

`GET /api/display/feed` gives a wall display or a small microcontroller screen everything it needs in one call: the latest channel messages, how busy the channels were, and the contacts heard most recently. It only reads: nothing goes over the air and nothing is marked as read.

```bash
curl "http://localhost:8000/api/display/feed?message_limit=5&contact_limit=5&window=60"
```

With Basic auth on, the feed is behind the same login as the rest of the API (add `-u user:password`). Basic auth sends the password with every request, so use HTTPS outside a network you trust ([Security](../security.md)). With [multiple radios](../multiple-radios.md), ask the radio you want under its own address: `/r/<key>/api/display/feed`.

| Parameter | Default | Range | Meaning |
|---|---|---|---|
| `message_limit` | 10 | 1 to 50 | Latest channel messages to return |
| `contact_limit` | 10 | 1 to 50 | Recently heard contacts to return |
| `window` | 60 | 1 to 1440 | Minutes counted in the channel activity |

A value outside its range is answered with 422.

```json
{
  "generated_at": 1800000000,
  "radio_connected": true,
  "window_minutes": 60,
  "messages": [
    {"id": 4211, "channel": "Public", "sender": "Bob", "text": "hello", "outgoing": false, "received_at": 1799999990}
  ],
  "channel_message_total": 17,
  "channel_activity": [{"channel": "Public", "count": 12}],
  "contacts": [
    {"public_key": "abab...", "name": "Alice", "type": 1, "last_seen": 1799999940}
  ]
}
```

- All times are unix seconds. A display can compare `generated_at` with its own clock, and `radio_connected: false` tells it that nothing new is coming in.
- `messages` are newest first. `text` is plain text without the sender's name and is cut to 200 characters. `sender` can be `null`. `outgoing` is true for your own messages.
- `channel_activity` lists the 20 busiest channels; `channel_message_total` counts all of them.
- `contacts` are newest heard first. `type` is 0 unknown, 1 client, 2 repeater, 3 room server, 4 sensor. `name` is your nickname for the contact when you set one.

## What is left out

- Direct messages and room server messages. There is no option to include them.
- Channel keys and other secrets. Public keys of contacts are included, as in the rest of the API.
- Blocked keys and blocked names, both their messages and their contact entries. With **Hide bots** on, the same for bots.
- Muted channels, and channels the app has no stored key for.
- Messages the chat settings hide: by hop size, by SF, malformed, by name pattern, spam and duplicates (each only when that setting is on).
- Reactions and remote CLI commands, and meshcomod's command contact.

The chat's **Hide unscoped** filter is stored per browser, so the server does not know about it and the feed does not apply it.

The latest messages are searched in the newest 2000 channel messages. When the filters hide nearly all of those, the list is shorter than `message_limit`.

The answer contains the text of your private channels too. Treat the screen, and whatever stores the login for it, accordingly.
