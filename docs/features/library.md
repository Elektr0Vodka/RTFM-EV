# Library

The **Library** group in the sidebar: Contact Manager, Channel Registry, Channel Finder, Knowledge Base, Event log and the User Guide.

Per-screen detail: User Guide section Tools ([English source](../../frontend/src/content/manual/en.md#tools)).

## Contact Manager

![Contact Manager: every contact in one table with type, key, last and first heard, hops and favorite](../images/contact-manager.png)

Every contact the app knows in one table (`#contacts`): name, type, shortened public key, last and first heard, hops, whether it is on the radio, favorite, blocked and groups. Search by name, local name or key, filter by type, state and group, and sort on any column. On a phone the rows become cards with a **Sort by** menu.

- **Jump rail:** ticks beside the list, one per group of the column you sort on (dates, parts of the alphabet, hops, types, groups), following every filter and the search. Click a tick to go there; the rail fades when you do not use it. Needs a screen of 1024 px or wider and a mouse or touchpad. On by default; **Settings > Appearance and accessibility > Jump rail** switches it off for that browser, together with the rails on the chat list column and inside a chat.
- **Bulk actions:** tick contacts to favorite or unfavorite, block or unblock, add to or remove from a group, set radio residency (Auto, Pinned, App only) or delete them (Shift-click a second box to tick everything in between), with a progress bar and a list of what failed. These change only your own radio's contact list; nothing is sent over the air.
- **Blocked contacts:** they are left out of the sidebar, chat list and map but stay in this table. **Blocked (number)** shows only them, with whether the key, the name or both is blocked and **Unblock**. Blocked names and keys that belong to no contact are under **Blocked and cleanup**. While a contact is blocked, the sidebar's Contacts section and the chat list column have a **Blocked** filter pill that lists the blocked contacts, with a line under the list that opens this view; the collapsed sidebar has a **Blocked (number)** icon for it. **Ctrl+K** marks blocked contacts and offers the view for "blocked", and a blocked contact's chat or repeater page says so at the top with **Unblock**.
- **Groups:** **Edit groups** renames or deletes contact groups; deleting a group never deletes a contact or channel. Names have at most 64 characters and ignore case, so renaming to another group's name asks to merge the two. The same buttons are next to each group on contact and channel info.
- **Export:** **CSV** and **JSON** of the ticked contacts, or of everything the filters show.
- **Local names:** give a contact a name of your own (the pencil on its row, or next to the name in Contact info). It is shown across the app; the advertised name stays visible and searchable, and only the advertised name ever goes over the air. **Use advertised name** removes it.
- **Blocked and cleanup:** the blocked keys and names with **Unblock**, the bulk delete by date and **Resolve unnamed contacts**. These used to be under Settings > Contacts and channels.

## Channel Registry

A local catalog of known channels: a reference list, not the channels the app follows. Add, edit, filter, import and export entries, sync from a remote list (sync addresses under Settings > Data and storage), and use **Add to channels** to start following one. Private entries are never exported. In a channel, the registry icon in the header (or **Edit in Channel Registry** in the channel info) opens that channel's entry in edit mode.

**From catalog** adds channels from:

- the community channel catalog ([meshcore-channels](https://github.com/marcelverdult/meshcore-channels)), per country;
- the **MCCL masterlist** ([MCCL](https://github.com/Elektr0Vodka/MCCL)).

Both sources can be pointed at a fork; see [Catalog sources](../configuration.md#catalog-sources).

## Channel Finder

**Show Channel Finder** (in the Library group) opens a panel that tries to find the names of channels you have no key for, with wordlists and brute force on your GPU. Found channels can decrypt stored packets. It is fastest with WebGPU (for example Chrome or Edge 113 or newer, and HTTPS when you are not on `localhost`); without WebGPU it searches on CPU workers in the browser, which is much slower. Its **Performance** block sets GPU use (Auto or Off), GPU intensity (Light, Normal or Turbo) and the number of CPU workers (Auto = logical cores minus one); the defaults behave as the finder did before these settings. They are kept in the browser (`localStorage` key `meshcore-finder-performance`).

- **Wordlists:** built-in English and Dutch lists, **Known channels (MCCL)**, lists you upload, and lists synced from up to 10 addresses (merged). Per-list counts, order, view and edit, and download.
- **Learn from chat** builds wordlists from the words people use in channel chat, live or from stored chat, with review, and counts `#channel` mentions. It only reads stored messages; nothing is sent. Messages a filter flagged (spam, repeats, malformed, hidden names, listed bots) and senders you blocked are skipped, and it takes at most 300 new words per hour and 300 new channel names for each hour of chat.
- **Search methods** (wordlist, other spellings, name guess with lengths) for live and stored packets.
- **Names with capitals and spaces:** `#Test` and `#test` are different channels with different keys. Names in your lists, your registry and chat mentions are tried as written and in lowercase; **Other spellings** also tries a few likely ones of the known names, such as `#Test` and `#Den Haag`. A name known only as `denhaag` is not split into words.
- **Historical scan** of stored group messages that could not be decrypted.
- **Pop out** opens the finder in its own window, so it keeps searching when you switch pages or close the main tab.

## Knowledge Base

Your own list of handy links, grouped by category. Pick links from **Settings > About and links > Links and external tools** (the book icon) or add them directly.

## Event log

Write down what you changed or noticed and see it as marks on the graphs. Nothing is recorded by itself. See [Event log and marks on graphs](event-log.md).

## User Guide

The in-app manual, in English, Dutch and German, following the interface language. Open it from the sidebar or with the `#manual` address. It is also published on the [documentation site](https://elektr0vodka.github.io/RTFM-EV/guide/). Sources: [`frontend/src/content/manual/`](../../frontend/src/content/manual/).

The User Guide also starts the **guided walkthrough**: a buddy shows a new user around in 12 steps. See [Interface and settings](interface-and-settings.md#guided-walkthrough).
