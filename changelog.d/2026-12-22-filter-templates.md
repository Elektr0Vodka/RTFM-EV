## Update 2026-12-22 (filter templates against spam)

Branch: `feat/filter-templates`.

### Host repeater

- **Filter templates** in the packet filter: seven ready-made settings against the spam seen on the Dutch mesh in 2026, three for one kind of spam (persona names, direct-message floods, 1-byte floods) and four for a kind of place (entry area, busy city repeater, high site, rural relay). They are the spam templates of the Dutch MeshCore toolbox, and other template files from the toolbox can be loaded too.
- Choosing a template shows every setting it changes and how much ordinary traffic it also stopped in our test on stored packets. It starts in dry-run unless you untick that, and nothing is in use until you save. Watched channels, their keys and allow exceptions stay.
- **Undo template** fills in the filter from before the template, also after a save and a reload in the same browser.
- Settings the host repeater does not have, such as the loop check, are skipped and named. Not tested on air.

### Chat filters

- **Hide by name pattern** has a button that adds the six persona name families to your patterns, and removes them again. It hides those messages for you; they are still forwarded.
