## Update 2026-12-13 (host repeater filter follows the DMC firmware of 12 December)

Branch: `feat/host-repeater-dmc-filter-1212`.

The host repeater's copy of the DMC packet filter is brought up to firmware `dmc-dev` `0ecf6d4c`. Every new setting is off until you set it.

### Host repeater

- Sender and text rules take the firmware's patterns: `a|b`, `[a-z]`, `{n}`, `{n,m}`, `.{n,m}`, a closing `$`, `\s` and `\` escapes. A pattern with broken syntax is refused when you save, with a translated message. Check rules you saved earlier that contain `[ { | \` or `$`: those characters now have a meaning.
- New: allow exceptions. A sender on the list is let past the sender and text rules, on one channel or on all of them, with a count per exception.
- New: minimum SNR. Floods heard below it are not forwarded.
- New: watch a private channel by its key, so the rules and the age limit can read it. The key is stored on the server and never returned. Names of private channels are not published over MQTT.
- The advert window remembers each node by its full public key instead of the first 4 bytes of the last 256 nodes, starts only when the advert is really forwarded, and starts over when you change its length.
- A path prefix longer than the hops in a packet now matches 2- and 3-byte hops on the bytes they hold. Before, it never matched.
- The rules read every watched channel that shares a hash byte, and the malformed scan also refuses Unicode non-characters, like the firmware.
- Removing a rule, exception, path prefix or blocked channel clears its own count; the totals keep it.
- The DMC filter statistics show the new reason and the exceptions that were used. The MQTT `filter` topic carries `totals.snr`, `totals.allow`, `snr` and `allow` like the observer firmware.
