## Update 2026-12-27 (sidebar titles in small caps, Blocked filter)

Branch: `feat/sidebar-titles-blocked`.

### Sidebar

- Section and group titles are 16 px small caps (bold for sections, medium for groups) instead of 13 px capitals. A font without small caps of its own (Tahoma, Aldrich, the three reading fonts and most fonts of made themes) shows the title as written, never with shrunken capitals. The MCEU themes keep their own titles; DarkDutch keeps its title font without capitals in the sidebar. (#617)

### Contacts

- The **Blocked (number)** row of the sidebar and the chat list column is now a **Blocked** pill next to All. It lists the blocked contacts in place, grouped by type in the sidebar, without unread counts, marks, notifications or message previews. A line under the list opens the Contact Manager. The collapsed sidebar, the collapsed chat list strip and **Ctrl+K** still open the Contact Manager. (#645)
- No migration.
