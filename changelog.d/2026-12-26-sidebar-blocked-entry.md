## Update 2026-12-26 (the way to blocked contacts)

Branch: `feat/sidebar-blocked-entry`.

### Contacts

- While a contact is blocked, the sidebar's **Contacts** section has a **Blocked (number)** row that opens the Contact Manager on its Blocked view. It is also on the collapsed sidebar, in the phone menu and in the chat list column, and hides with the Contacts section. Blocked contacts still stay out of the lists. (#570)
- **Ctrl+K** marks a blocked contact with **Blocked**, and typing "blocked" offers the Blocked view.
- The chat of a blocked contact, and the page of a blocked repeater on a phone, now say so at the top with **Unblock**.
- No migration.
