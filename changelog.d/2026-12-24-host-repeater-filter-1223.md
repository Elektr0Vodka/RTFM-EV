## Update 2026-12-24 (host repeater filter follows the current DMC firmware)

Branch: `feat/host-repeater-filter-1223`. No migration.

### Host repeater

- The packet filter now follows the `dmc-dev` repeater firmware of 23 December 2026. Every new option is off until you set it, and shadow mode and dry-run count what it would have done.
- New under **More checks**: a **loop check**, an **advert time check**, a **hop limit for floods without a region** per packet type, and a **channel whitelist** with an optional daily limit for channels that are not on it.
- Blocked path prefixes: 16 instead of 8, and they can be limited to the first 1, 2 or 3 hops.
- **Changed:** blocked channels now apply to group data as well as to group messages. An armed repeater with a blocked channel forwards less after this update.
- **Changed:** the host repeater now sizes its forwarding budget to the duty-cycle limit of the band in use. On a 1% band forwarding can pause for a while after a busy period and then picks up again by itself. The statistics show how much of the hour is used.
- The statistics have a line for each new check, and a button to reset the daily counts.
- Filter templates now also turn on the loop check where they ask for it. The share of ordinary traffic shown for them was measured without it.
- Not ported: the firmware's limiter per sender and destination, its login checks, its rules on full keys, and its multipart check, which has no effect with the current routing.
- **Going back to an older version:** once the host repeater settings were saved on this version, an older one cannot read them and runs with the defaults: shadow mode, the admin switch and every filter off. They come back when you upgrade again, unless you saved them on the older version. See `docs/backup-and-upgrade.md`.
- Known gap: the MQTT `filter` topic does not carry the new counters yet. Its existing fields are unchanged.
- Compared with the firmware's own filter code on 900,000 generated packets. Not tested on air.

### Repeater console

- Suggestions for the new packet filter commands of the DMC firmware, including `filter help <group>`, `filter whitelist`, `filter flow` and `filter key`.
