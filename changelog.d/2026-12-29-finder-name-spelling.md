## Update 2026-12-29 (Channel Finder: names with capitals and spaces)

Branch: `feat/finder-name-spelling`. No migration.

A hashtag channel's key follows from its name exactly as typed, so `#Test`, `#TEST` and `#test` are three channels. The finder only tried lowercase names, and the Channel Registry treated the three as one.

### Channel Finder

- Names in your own lists, the synced lists, your registry and chat mentions are tried exactly as written, with capitals, spaces and symbols, next to lowercase as before.
- New search method **Other spellings** (on by default, per live and stored packets): also tries a few likely spellings of the known, mentioned and registry names, such as `#Test`, `#Den Haag` and `#NL-Public`. The large word lists, word pairs and name guess stay lowercase. A name known only in one piece (`denhaag`) is not split into words.
- A found channel that looks like one you already have says so.
- A find under an extra name passes the same checks as any other: it decrypts, the time fits, the text is valid and there is a sender.
- Adding names to a list: one per line, or separated by commas or semicolons. A space no longer separates, because a name can hold one.
- An uploaded or added name is stored as written and in plain lowercase. Lists stored before load unchanged.

### Learn from chat

- `#channel` mentions are counted as typed: `#Ops` and `#ops` are two names. `#Public` counts too; only the bare Public channel is the built-in one. Names counted before keep their lowercase form.

- TEAM messages (`#TEL:`, `#WAY:` and the like) are not counted as mentions.
- The channels to leave out can also be separated by semicolons.

### Chat

- A `#Name` in a message is a link as typed, with capitals, accents and underscores; before, only lowercase names were links. The add dialog it opens keeps the spelling. The option that records mentioned channels in the registry follows the same rule.
- **Bulk add channel** also takes semicolons between names.

### Channel Registry and catalog

- Entries, sync, import, statistics, export and the catalog compare names exactly. A registry saved before loads unchanged. If an entry had other capitals than the channel you have, that channel now gets an entry of its own beside it.
- MCCL: a second spelling of a name is no longer left out.
- A `#channel` in chat is marked as yours or known only when the name is exactly the same.
- MCP: a channel asked for by its exact name is found when another one differs only in capitals.
- The warning for lookalike names still ignores capitals.
