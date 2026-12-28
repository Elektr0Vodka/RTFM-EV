## Update 2026-12-27 (Host repeater: made-up hops and airtime per neighbour)

Branch: `feat/host-repeater-forged-air`. No migration.

### Host repeater filter

- **Made-up hops** and an **Airtime gate** under **More checks**, as `filter forged` and `filter air` in the DMC repeater firmware (`dmc-dev`, 26 December 2026). Both are off by default. They count in shadow mode and in dry-run like the other checks.
- **Made-up hops** drops channel messages and channel data whose first hops are all on a list. The list is empty; **Fill in the 52 known hashes** adds the one from the firmware documentation. Those are real repeaters that had nothing to do with the spam. Ordinary messages can be dropped too, so try the list in dry-run first.
- The **Airtime gate** stops forwarding channel traffic and adverts from a neighbour that used up the limit in the past hour. It is separate from the airtime budget of the host repeater itself.
- The statistics show the airtime per neighbour, also with the gate off, and have buttons to clear it and to forget the remembered adverts.
- **Show names** at both lists shows a hash by the name of the repeater it fits in your contacts. A hash that fits more than one repeater stays, with the names behind it, instead of picking one.
- A blocked or whitelisted channel name can match on its hash byte only.
- The rate window can be 0 seconds, or longer than a day, as in the firmware.
- **Reset the filter to its defaults**, with undo. The choice under **Always pass traffic from or to** stays.
- Existing filter settings decide the same as before.
- Going back to an older version: once the host repeater settings are saved on this version, an older one does not accept them. It then runs with the defaults and logs a warning. The saved settings stay until you save on the older version.

### Filter templates

- A toolbox file with made-up hops, the airtime gate, names on their hash byte or a rate window of 0 seconds is taken over. Such a file used to be refused, or that part skipped.
- A list the file marks as incomplete leaves your own list as it is.

### MQTT

- The `filter` topic has the sections `forged` and `air_gate`, with settings and counts only. The hashes on the list are not published.

### Command suggestions

- `filter forged ...`, `filter air ...` and `filter stats forged` / `filter stats air gate`.
