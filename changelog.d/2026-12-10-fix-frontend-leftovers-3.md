## Update 2026-12-10 (frontend leftovers, third batch)

Branch: `fix/frontend-leftovers-3`. Frontend only, no migration.

### Settings

- Leaving a section now asks first for every form with its own Save button, not only the radio, map home point and integration forms: host repeater, the OpenHop connection, policy, rule, radio, MQTT, plugin and CAD forms, SNMP agent, team beacon, name filter, clock-ahead limit, channel sets, radio notes, analyzer site editing, line of sight tiles, tile cache limits and the wardrive calibration and region. Controls that save on change are unchanged.

### Chat

- A mention shows as `@Name` instead of `@[Name]`, in chat and on the Mentions page. What is stored and sent is the same.

### Wording

- Menu, sidebar and settings labels use sentence case in English and Dutch ("Save radio config", "Add channel/contact"). The two page names that differed from the rest are now "Network Scan" and "Knowledge Base". "Advertisement" reads "advert" and "Favourites" reads "Favorites".

### Phone layout

- The status bar no longer runs wider than the screen while the radio is disconnected (Reconnect is an icon there). That overflow also pushed the bottom of the Switch chat sheet off screen.
- Wardrive map: the toolbar takes two rows; the view, group and radio selects open from one button.
- SNMP and Fleet lists: node names are readable and rows are shorter.
- Host repeater: the per-type limits table fits without scrolling sideways.

### Development

- `appStartupHash.test.tsx` no longer loads three real pages, which made one of its tests take up to 12 seconds in a full run.
- The radio config and OpenHop config downloads use `utils/download`.
