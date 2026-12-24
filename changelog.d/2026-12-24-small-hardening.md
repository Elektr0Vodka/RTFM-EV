## Update 2026-12-24 (small hardening fixes)

Branch: `fix/small-hardening`. No migration.

### Chat

- Link previews now load on request and keep a bounded cache. A link shows **Show preview**; **Always for** a site lets its previews load by themselves in that browser. If you had previews on, press it once per site.

### Repeaters

- Reading a repeater's neighbour list now stops after a fixed number of pages.

### Exports, logs and imports

- All CSV exports now mark cells that a spreadsheet could read as a formula. The bookmarks Markdown export shows received text as written.
- Log lines no longer carry control characters from received text.
- Log lines also leave out full contact keys, clock reply text and the links and search words of requests; a key in a request line keeps its first eight characters.
- A pasted dashboard code has a size limit.

### Web app

- The web app now sends a content security policy, a frame policy and `nosniff`. Showing the app in a frame on another address is no longer possible; Home Assistant Ingress works.
- Name patterns that could take very long to evaluate are refused (hidden names, Spam Guard names, host repeater `matches` rules). Spam Guard leaves such a stored name pattern out when it loads.

### Integrations and packaging

- Analyzer lookups and sync requests send the project's own User-Agent, `RTFM-EV/<version> (+https://github.com/Elektr0Vodka/RTFM-EV)`. No new requests are made.
- The bundled fonts now come with their licence texts.
