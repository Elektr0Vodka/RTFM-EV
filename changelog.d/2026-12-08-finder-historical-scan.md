## Update 2026-12-08 (Channel Finder: historical scan, search methods, list controls, pop-out window)

Branch `feat/finder-historical-scan`. No migration. Read only: it reads stored
packets and changes wordlists; nothing is sent on the radio.

### Channel Finder
- **Historical scan**: puts group messages already stored in the database
  that could not be decrypted into the finder's queue, so channels used in the
  past can be found. Time range (24 h, 7 d, 30 d, everything), how many per
  channel hash (default 3, newest first, busiest hashes first) and the most in
  all (default 500). Live packets go first; a stored packet that a found key
  already decrypted is skipped. **Remove stored messages from the queue**
  takes the waiting ones out. Found channels fill in their old messages
  through **Decrypt historical packets if key found**, as before.
- Fix: a found message older than 30 days was always rejected by the cracker's
  timestamp filter. The window is now the packet's age plus the chosen number
  of days (default 30), so stored packets can be found.
- **Search methods**, separately for live and stored packets: wordlists on or
  off, word pairs, and **Name guess** (brute force) on or off with a minimum
  and maximum length (replaces the single Max Length and the word pairs
  checkbox). Plus how many days older than the packet a found message may be.
- **Wordlists** panel: word count per list, **All on** / **All off**, move
  lists up or down (they are tried in that order, first match wins), view and
  search a list's words, download any list or all words in use, and edit your
  own lists (add words, remove ticked words). The synced lists and "Sync from
  channels" names can be switched off too.
- **Pop out**: the finder in its own window keeps searching when you switch
  pages, reload or close the main tab. The main tab's finder then shows that
  the window is open and does not search itself (no double work); the window
  makes no sounds or notifications.
- Fix: two quick wordlist changes could leave the older list loaded.

### Backend
- `GET /api/packets/undecrypted/group-samples` and
  `POST /api/packets/undecrypted/check` (read only, reader connection, no
  write lock).
- `POST /api/wordlists/{id}/words` and `POST /api/wordlists/{id}/words/remove`
  (normalized like uploads, accented letters converted).
