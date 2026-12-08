## Update 2026-12-08 (Channel Finder: Learn from chat and #channel mentions)

Branch `feat/learn-from-chat`. Migration `_187`. Read only: it reads stored
messages and changes wordlists; nothing is sent on the radio.

### Channel Finder
- New **Learn from chat** dialog (button next to **Wordlists**) to build
  wordlists from the words people use in channel chat. Only received channel
  messages are read: no direct messages and none of your own. A word is kept
  when it can be a hashtag channel name (`a-z`, `0-9`, `-`, 2 to 30
  characters, not only digits; accented letters converted, so `zürich` becomes
  `zurich`) and none of your uploaded or learned wordlists holds it.
- **Live learning** (off by default) learns from chat as it comes in, with a
  choice per setting: hold new words for review, or add them straight to the
  wordlist. Words go into a list you pick or a **From chat** list (made
  once, then reused).
  Channels to skip are configurable, starting with `#coredrive` and
  `#wardrive`.
- **Review** of held words (with how many messages used them): add the chosen
  ones to a list, or reject them so they are not offered again (with a way to
  offer rejected words again).
- **Scan stored chat** over the last 24 hours, 7 days, 30 days or everything,
  with the same pick-and-add list. Nothing is stored until you add words.
- **Hide words the finder already has** filters the review and scan lists
  against every word the finder loaded, including the English and Dutch lists.
- **#channel mentions**: every `#name` mentioned in channel chat is counted
  (on by default, stored chat included), with which names are channels you
  already have and which are not found yet, where it was last mentioned and
  the last message. **Mentioned #channels** under **Wordlists** (on by
  default) feeds these names to the finder.

### Backend
- `chat_word_learner`, `chat_words` and `chat_channel_mentions` (migration
  `_187`). A loop every 30 s reads new received channel messages; the mention
  count catches up on stored chat 50,000 messages per tick.
- API: `GET|PUT /api/chat-words/config`, `GET /api/chat-words/pending`,
  `POST /api/chat-words/scan`, `POST /api/chat-words/add`,
  `POST /api/chat-words/reject`, `DELETE /api/chat-words/rejected`,
  `GET /api/chat-words/mentions`, `GET /api/chat-words/mentions/words`.
