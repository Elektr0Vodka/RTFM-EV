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
- **Mark unread from here** (stored on the server) and **Delete** from your local history (nothing is sent). Read state is shared live: read a conversation on one device and its unread badge clears in every other open browser.
- **Message details** (click the hop count or tick on a message): the sender's own send time next to the time it was received, with a note when the sender's clock is a minute or more off, hop count, path hash size and region, above the routes it came in on.
- **Translate** a message with a model on your own Ollama server (the one set for unread summaries under Settings > Messages and chat). One message per click; the text of that message is sent to your Ollama server, nothing goes over the radio.
- **Unread channel summaries** (off by default) are written by the same Ollama model. When on, the unread text of the channel you open is sent to that server.

## Chat list

On a desktop screen 1100 px or wider the chats have their own column next to the sidebar (setting **Chat list** under Appearance and accessibility). A new browser starts with **Separate column, only with chats**; browsers that used the app before that keep **Separate column**. With **only with chats** the column shows only while a chat is open, and a **Chats** entry in the sidebar, with the unread count, takes you back from other pages. Every channel and contact is listed with the last message as a one-line preview, newest first and favorites on top, with filter pills for All, Channels, Contacts, Favorites and each contact group. The preview follows the chat filters: a message hidden by a block, a bot list, the hop-size, spreading factor, malformed, name pattern or spam filter is not shown, and channels without a stored key are never previewed. Chat markup, `@[Name]` mentions and reactions show as plain text. With **In the sidebar**, on narrower screens and on phones, the chats stay in the sidebar as before. See [Interface and settings](interface-and-settings.md#layout-and-navigation).

## Formats from other apps

- **SMAZ-compressed** messages are shown decoded, with an optional compression icon (Settings > Messages and chat). **Send compressed (SMAZ)** in the chat header sends your own text that way, per chat and off by default, in the `s:` form MeshCore Open uses. The byte counter then counts the bytes on air, so a longer text can fit; a message that would not get smaller goes out plain. Receivers whose app does not read SMAZ see unreadable text that starts with `s:`. Pictures, locations, reactions, distress messages and anything sent to a repeater or sensor are never compressed. Chunked meshcore-open image transfers show as an "Image (not supported)" placeholder.
- **Split messages:** a long text a sender cut into numbered parts (`(1/3) ...`, `[1/3] ...` or `... (1/3)`) is shown as one message, with a badge to see the parts and a "2 of 3 received" note when one is missing. Display only; switch it off under Settings > Messages and chat.
- **MeshCore Open chat formatting** (bold, italic, underline, strike, mono, colour tags) and its quote replies are rendered, with a jump to the quoted message. An MCO Advanced (MCMP) reply is tied to the exact message it answers.
- **MCO Advanced:** pictures (MCOimg v3 and v4) and compressed text (MCOtxt, MCMP v2 and v3) are shown in the chat. The **Picture** button sends an MCOimg v3 picture to a channel or a client DM, made small enough for one packet (about 160 bytes) and previewed first.
- **Verified senders:** a signed MCO Advanced (MCMP v3) channel message gets a shield when the signature matches the key of a known contact with that name. A signature proves a key, not a name. Receive only.
- **Tracking messages** from MeshCore TEAM and signalk-meshcore (`#TEL:`, `#T:`, `#WAY:`, `#CAP:`) show as cards with a map preview. TEAM waypoints can be shared from the location picker, a single `#TEL:` beacon can be put in the composer from a private channel's Share location menu, and an optional periodic `#TEL:` beacon (off by default) is under Settings > Integrations > MeshCore TEAM beacon.
- **ATAK, SAR and MeshCoreNG trackers:** see [TAK](../integrations/tak.md).

## Contacts in chat

- Share and import contacts as `meshcore://` links. Inline `<pubkey:type:Name>` tags render as chips with **Add contact**.
- Paste a node link of one of your analyzer sites (or a bare public key) into the new contact form, or open an `#add-contact?pubkey=...&name=...` link. Both only fill in the form; the contact is added when you click **Create**.
- Join meshcore-open **communities** by code or QR code, and share them again as JSON or QR (the icon next to the Channels heading).
- **Chat parsing** (Settings > Messages and chat, optional): clickable links with previews (the server fetches the page), public key detection, and GPS or MGRS coordinates as map cards.

## Notifications

- A mention ticker, a mention and DM sound, browser notifications and Web Push (Web Push needs HTTPS), and optional notifications for newly heard nodes. Settings > Notifications and sound.
- **Distress alerts:** received MECP MAYDAY and URGENT messages, FieldMesh `!SOS` in a channel named with "sos", and optionally a keyword such as `SOS` at the start of a message raise an alarm: a red banner with acknowledge, a siren, Web Push and a desktop buddy line, also for muted chats and in quiet hours. Your own block list still applies. Receive only; nothing is sent.
- **Node watch** and **Route watch** alerts: see [Monitor](monitor.md#watches).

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

## Chat window

The **Chat window** button in the top bar opens a separate, lighter window with only messaging, laid out like a classic IRC client: conversation list, chat and recent senders. Classic lines or the regular bubbles, a mIRC, dark mIRC or app-theme skin, and a detached window per conversation. Each list section can be sorted and folded, with favorites-only, unread-only and hide-muted toggles. It does not load the map or packet views and skips the raw packet stream.

## On a phone

On a phone the conversation takes the full width, and the message actions sit under each message.

<img src="../images/phone-chat.png" width="300" alt="A channel conversation on a phone, with a reply button beside each message">
