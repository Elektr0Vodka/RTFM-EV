# Library

The **Library** group in the sidebar: Channel Registry, Channel Finder, Knowledge base and the User Guide.

Per-screen detail: User Guide section Tools ([English source](../../frontend/src/content/manual/en.md#tools)).

## Channel Registry

A local catalog of known channels: a reference list, not the channels the app follows. Add, edit, filter, import and export entries, sync from a remote list (sync addresses under Settings > Data and storage), and use **Add to Channels** to start following one. Private entries are never exported. In a channel, the registry icon in the header (or **Edit in Channel Registry** in the channel info) opens that channel's entry in edit mode.

**From catalog** adds channels from:

- the community channel catalog ([meshcore-channels](https://github.com/marcelverdult/meshcore-channels)), per country;
- the **MCCL masterlist** ([MCCL](https://github.com/Elektr0Vodka/MCCL)).

Both sources can be pointed at a fork; see [Catalog sources](../configuration.md#catalog-sources).

## Channel Finder

**Show Channel Finder** (in the Library group) opens a panel that tries to find the names of channels you have no key for, with wordlists and brute force on your GPU. Found channels can decrypt stored packets. It needs a browser with WebGPU (for example Chrome or Edge 113 or newer) and HTTPS when you are not on `localhost`.

- **Wordlists:** built-in English and Dutch lists, **Known channels (MCCL)**, lists you upload, and lists synced from up to 10 addresses (merged). Per-list counts, order, view and edit, and download.
- **Learn from chat** builds wordlists from the words people use in channel chat, live or from stored chat, with review, and counts `#channel` mentions. It only reads stored messages; nothing is sent.
- **Search methods** (wordlist, name guess with lengths) for live and stored packets.
- **Historical scan** of stored group messages that could not be decrypted.
- **Pop out** opens the finder in its own window, so it keeps searching when you switch pages or close the main tab.

## Knowledge base

Your own list of handy links, grouped by category. Pick links from **Settings > About and links > Links and external tools** (the book icon) or add them directly.

## User Guide

The in-app manual, in English, Dutch and German, following the interface language. Open it from the sidebar or with the `#manual` address. It is also published on the [documentation site](https://elektr0vodka.github.io/RTFM-EV/guide/). Sources: [`frontend/src/content/manual/`](../../frontend/src/content/manual/).

The User Guide also starts the **guided walkthrough**: a buddy shows a new user around in 12 steps. See [Interface and settings](interface-and-settings.md#guided-walkthrough).
