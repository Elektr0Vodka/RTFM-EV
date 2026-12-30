## Update 2026-12-30 (Host repeater: made-up hops in direct messages)

Branch: `branch/forged-dm-option-3f1a72`. Migration `_219` (`lan_filter_history.forged_dm`).

### Host repeater filter

- **Drop direct messages too** under **Made-up hops**, as `filter forged dm` in the DMC repeater firmware. Off by default. It drops flooded direct messages whose first hops are all on your list, with the same list and the same number of hops as for channel messages.
- Direct-routed messages and every other type are never touched. Messages from or to your choice under **Always pass traffic from or to** still pass, and dry-run counts without dropping.
- In the floods of December 2026 the 52 known hashes caught 88 to 89% of the fake direct messages, and 0.26% of ordinary ones (176 of 67,274). Try it in dry-run first.
- These drops are counted apart from the channel floods, and their sender counts for the senders with the most drops.
- With the option on, direct messages with only made-up hops no longer count as airtime of the repeater their last hop names.
- Going back to an older version: once the host repeater settings are saved on this version, an older one does not accept them. It then runs with the defaults and logs a warning. The saved settings stay until you save on the older version.

### Filter templates

- A template file can set the option with `forgedDm`. A file without it turns the option off, as a template sets the whole filter.

### MQTT

- The `filter` topic has `forged.dm` and `totals.forged_dm`. `totals.forged` stays channel floods only.

### LAN observers

- **Packet filter** shows whether an observer drops direct messages with made-up hops too, how many, and a graph once there are any. Firmware without the option shows **unknown**, not 0.

### Command suggestions

- `filter forged dm <on|off>`.
