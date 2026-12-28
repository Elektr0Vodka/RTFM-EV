# Chat and messaging

Direct messages, channels and room servers, plus the **Chat tools** group in the sidebar: Message Search, Mentions, Bookmarks and MeshDeck.

Step-by-step use of every screen is in the in-app User Guide, section Messaging ([English source](../../frontend/src/content/manual/en.md#messaging)). This page is the overview.

![A channel conversation with sender names, hop counts and scope badges](../images/chat-channel.png)

## Conversations

- **Direct messages, private channels and hashtag channels.** Add them with **Add channel/contact** in the sidebar. A hashtag channel's key follows from its name, so everyone who types the same name gets the same channel.
- **More than the radio holds.** Packets are stored and decrypted on the server, so you can follow more contacts and channels than the radio can hold. Adding a key later also decrypts older stored packets.
- **Reactions and replies** use the plain-text format other MeshCore clients use. Your own replies quote the start of the message you answer (`@[Name] >first 10 characters...`), with a setting under Settings > Messages and chat to send only the mention.
- **Emoji picker** with search, recent emoji, skin tones and the byte cost of each emoji.
- **Failed and Retry:** a direct message with no acknowledgement after all retries shows **Failed**, with **Retry**.
- **Send later (outbox):** in a direct message to a person, the clock button next to **Send** queues the typed message until the contact is heard again or until a set time. Heard again means a fresh sighting: a new direct message from the contact, or an advert that is newer than the ones already received. Waiting messages show in a strip above the message box with **Send now** and **Cancel**, and **Whole outbox** lists them for all contacts. A released message is a normal direct message; without an acknowledgement it is tried again after 2, 5, 15 and 30 minutes, 5 tries in all, then marked failed. Nothing is sent while the radio is disconnected, one waiting message per contact is on air at a time, the queue is stored on the server and survives a restart, and a contact with a waiting message stays on the radio's contact list.
- **Mark unread from here** (stored on the server) and **Delete** from your local history (nothing is sent). Read state is shared live: read a conversation on one device and its unread badge clears in every other open browser.
- **Message details** (click the hop count or tick on a message): the sender's own send time next to the time it was received, with a note when the sender's clock is a minute or more off, hop count, path hash size and region, above the routes it came in on.
- **Date separators:** a line shows where a new day starts (Today, Yesterday or the date), by the time the message was received.
- **Jump rail (desktop):** a long chat has a tick per day on its right edge, older days joined to months. Point at one for the day and its number of messages, click it to go to the first message of that day, also when it was not loaded yet. Needs a screen of 1024 px or wider and a mouse or touchpad; not in room server chats.
- **Translate** a message with a language model (the provider set for unread summaries under Settings > Messages and chat). One message per click; the text of that message is sent to that provider, nothing goes over the radio.
- **Unread channel summaries** (off by default) are written by the same model. When on, the unread text of the channel you open is sent to that provider. See [Model provider](#model-provider-for-summaries-and-translate).

## Model provider for summaries and Translate

Set under **Settings > Messages and chat > Unread channel summaries**. The RTFM-EV server makes the requests, so the address must be reachable from the server.

| Provider | Address | Key |
| --- | --- | --- |
| Ollama (default) | Your Ollama server, `http://localhost:11434` by default | None |
| OpenAI-compatible API | The part before `/chat/completions`, for example `https://api.openai.com/v1`, `https://openrouter.ai/api/v1`, or your own LM Studio, vLLM or llama.cpp server such as `http://localhost:1234/v1` | Optional |
| Anthropic API | `https://api.anthropic.com` | Needed |

- **A hosted provider gets your messages.** The unread messages of every channel you open (at most the newest 100) and each message you translate leave this computer, with sender and channel names, and go to that company. It may charge you for each request: one per channel you open with unread messages, and one per translation. Ask the people on a private channel first.
- Nothing is sent until an address and a model are set and the switch is on. Choosing another provider switches it off again and clears the address, model and key.
- **Model:** type the name exactly as the provider writes it. A small model is enough.
- **API key:** stored on the server and never shown again. An address on another server (or another port, or http instead of https) removes the saved key, so it is never sent somewhere else. See [Security](../security.md#trusted-networks-only).
- An answer must arrive within 60 seconds and is limited to 4096 tokens, including the model's own reasoning. The same unread messages are not summarized twice, and translations are kept.
- When a hosted provider fails, the summary box or the translation says why: key refused, unknown model or address, no credit, too many requests, no answer in time, a refusal, or an empty or cut-off answer. With Ollama a failed summary stays hidden.

## Chat list

On a desktop screen 1100 px or wider the chats have their own column next to the sidebar (setting **Chat list** under Appearance and accessibility). A new browser starts with **Separate column, only with chats**; browsers that used the app before that keep **Separate column**. With **only with chats** the column shows only while a chat is open, and a **Chats** entry in the sidebar, with the unread count, takes you back from other pages. Click **Chats** while a chat is open to hide the column completely, and again to show it. Every channel and contact is listed with the last message as a one-line preview, newest first and favorites on top, with filter pills for All, Channels, Contacts, Favorites and each contact group. In a long list, ticks on the right edge (the **jump rail**) take you to your favorites, a day or month, the chats without messages, or a part of the alphabet when sorted by name. The preview follows the chat filters: a message hidden by a block, a bot list, the hop-size, spreading factor, malformed, name pattern or spam filter is not shown, and channels without a stored key are never previewed. Chat markup, `@[Name]` mentions and reactions show as plain text. With **In the sidebar**, on narrower screens and on phones, the chats stay in the sidebar as before. See [Interface and settings](interface-and-settings.md#layout-and-navigation).

## Formats from other apps

- **SMAZ-compressed** messages are shown decoded, with an optional compression icon (Settings > Messages and chat). **Send compressed (SMAZ)** in the chat header sends your own text that way, per chat and off by default, in the `s:` form MeshCore Open uses. The byte counter then counts the bytes on air, so a longer text can fit; a message that would not get smaller goes out plain. Receivers whose app does not read SMAZ see unreadable text that starts with `s:`. Pictures, locations, reactions, distress messages and anything sent to a repeater or sensor are never compressed. Chunked meshcore-open image transfers show as an "Image (not supported)" placeholder.
- **Split messages:** a long text a sender cut into numbered parts (`(1/3) ...`, `[1/3] ...` or `... (1/3)`) is shown as one message, with a badge to see the parts and a "2 of 3 received" note when one is missing. Display only; switch it off under Settings > Messages and chat.
- **MeshCore Open chat formatting** (bold, italic, underline, strike, mono, colour tags) and its quote replies are rendered, with a jump to the quoted message. An MCO Advanced (MCMP) reply is tied to the exact message it answers.
- **MCO Advanced:** pictures (MCOimg v3 and v4) and compressed text (MCOtxt, MCMP v2 and v3) are shown in the chat. The **Picture** button sends an MCOimg v3 picture to a channel or a client DM, made small enough for one packet (about 160 bytes) and previewed first.
- **Verified senders:** a signed MCO Advanced (MCMP v3) channel message gets a shield when the signature matches the key of a known contact with that name. A signature proves a key, not a name. Receive only.
- **Sender names:** a channel message carries a name and no proof of it. When exactly one of your contacts has that name the message is tied to that contact, and **Details** (click the hops or the route under a message) says **by name only**. Chat shows a sender name without characters that cannot be seen or that change the reading direction, and your block list, name patterns and bot lists are compared with the name in that form; entries saved earlier keep working.
- **Tracking messages** from MeshCore TEAM and signalk-meshcore (`#TEL:`, `#T:`, `#WAY:`, `#CAP:`) show as cards with a map preview. TEAM waypoints can be shared from the location picker, a single `#TEL:` beacon can be put in the composer from a private channel's Share location menu, and an optional periodic `#TEL:` beacon (off by default) is under Settings > Integrations > MeshCore TEAM beacon.
- **ATAK, SAR and MeshCoreNG trackers:** see [TAK](../integrations/tak.md).

## Sharing a channel

- A channel's info has **Share channel**: a QR code, **Copy link** and **Save QR image**, using the MeshCore channel link `meshcore://channel/add?name=...&secret=...` (plus `region_scope` when the channel has a region). The link holds the channel key, so anyone who has it can read the channel. It is built in the browser and nothing is transmitted. A private channel's code stays hidden until you ask for it.
- Add a channel from such a link under **Add channel/contact > Private channel > Channel link**, or with **Add channel** on a link in a chat message. Both confirm before anything is created, and a channel you already have is left as it is.

## Contacts in chat

- Share and import contacts as `meshcore://` links. Inline `<pubkey:type:Name>` tags render as chips with **Add contact**.
- Paste a node link of one of your analyzer sites (or a bare public key) into the new contact form, or open an `#add-contact?pubkey=...&name=...` link. Both only fill in the form; the contact is added when you click **Create**.
- Join meshcore-open **communities** by code or QR code, and share them again as JSON or QR (the icon next to the Channels heading).
- **Chat parsing** (Settings > Messages and chat, optional): clickable links, link previews loaded on request (a **Show preview** button, or **Always for** a site; the server fetches the page and its picture), public key detection, and GPS or MGRS coordinates as map cards.

## Notifications

- A mention ticker, [sounds per event](#sounds-per-event), browser notifications and Web Push (Web Push needs HTTPS), and optional notifications for newly heard nodes. Settings > Notifications and sound.
- **Distress alerts:** received MECP MAYDAY and URGENT messages, FieldMesh `!SOS` in a channel named with "sos", and optionally a keyword such as `SOS` at the start of a message raise an alarm: a red banner with acknowledge, a siren, Web Push and a desktop buddy line, also for muted chats and in quiet hours. Your own block list still applies. Alarms over a limit (three per sender in 10 minutes, five in a minute, 20 in an hour) are kept in the banner without siren or push, and the banner lists them; acknowledging lifts the hourly limit, and a direct message from a favorite or from somebody you wrote to from this app (not a post in a room) is not held by it. Receive only; nothing is sent.
- **Node watch** and **Route watch** alerts: see [Monitor](monitor.md#watches).

### Sounds per event

Settings > Notifications and sound > **Sounds per event**. Each event has its own switch, sound and **Test** button; volume and the uploaded sound are shared by all events. The settings are stored on the server and count for every browser; with **This device only** a browser keeps its own switches, sounds and volume (see [The same on all your devices](interface-and-settings.md#the-same-on-all-your-devices)).

| Event | Plays when |
|---|---|
| Direct message | A DM arrives |
| Mention | A channel or room message mentions you. Modes: **Always, also on muted channels**, **On**, **Same as a channel message**. Switch off: mentions are silent |
| Channel message | A message arrives on a channel that is not muted |
| Room post | A room server sends a new post |
| Battery low | Your own radio drops under the battery warning level (once, again after it recovered), or Node watch raises a battery alert |
| Packet tick | A packet is heard, at most four a second; quiet while the live feed sound or the soundscape plays |

An install that had the old single sound on keeps it for direct messages, mentions and room posts; the other events start off. Blocked senders, messages hidden by a chat filter, a conversation with muted sound and the conversation you are looking at stay silent.

## Hiding messages

The chat's filter menu can hide spam, duplicates, malformed messages, listed bots and names that match a pattern. See [Protection](protection.md).

## Chat tools

- **Message Search:** full-text search over stored messages, with `user:`, `channel:` and `region:` filters. Newest first, or oldest first with the order switch under the search box. **Sort by** can also order by conversation or sender name.
- **Mentions:** every stored message that mentions you as `@[your radio name]`, in channels and DMs, newest first by default (the order switch at the top reverses it). **Sort by** can also order by conversation or sender name.
- **Bookmarks:** messages you bookmarked (the bookmark icon in chat), with an optional note. Newest bookmark first by default, with an order switch and **Sort by** (bookmarked, message time, conversation, sender). Click to jump, export as Markdown or CSV. A chat's filter menu has **Bookmarked only**. Bookmarked messages are kept by data retention.
- **MeshDeck:** columns side by side, each following a channel, a DM or room, or a keyword across the whole mesh or one channel. Live updates with an "N new" pill, per-column sender and hide filters, per-column order (newest or oldest first, most heard, fewest hops), and reordering by drag, menu or **Sort columns**. The column set is stored on the server, so it follows you to every device; on a phone you switch between columns. Read only.

![MeshDeck with a column for each of three channels](../images/meshdeck.png)

## Share cards

Images (PNG) and, where there is something to play, animations (GIF) for Discord and other chats: how a message reached your radio, a trace result, who your node hears directly, a summary of the mesh around you, and filter results. Message, trace and reach cards have **Hide my position**. They are made in the browser; nothing is sent over the radio.

With the **MCEU Light** and **MCEU Dark** themes a card has the look of the analyzer's share images, light or dark like the theme: the map over the whole picture, your brand name at the top left, the time in UTC at the top right, and the figures in a bar at the bottom. The map then has no place names (satellite and other image maps keep the ones that are part of the picture). A saved basemap of the other brightness makes way for the automatic one. Cards look the same as before in every other theme.

## Chat window

The **Chat window** button in the top bar opens a separate, lighter window with only messaging, laid out like a classic IRC client: conversation list, chat and recent senders. Classic lines or the regular bubbles, a mIRC, dark mIRC or app-theme skin, and a detached window per conversation. Each list section can be sorted and folded, with favorites-only, unread-only and hide-muted toggles. It does not load the map or packet views and skips the raw packet stream.

## On a phone

On a phone the conversation takes the full width, and the message actions sit under each message.

<img src="../images/phone-chat.png" width="300" alt="A channel conversation on a phone, with a reply button beside each message">
