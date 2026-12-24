## Update 2026-12-24 (blocked contacts and group editing)

Branch: `feat/contacts-blocked-groups`.

### Contacts

- Contact Manager: a **Blocked (number)** button shows only blocked contacts, says whether the key, the name or both blocks each one, and has **Unblock** on the row. Blocked names and keys that match no contact are counted there, with a link to **Blocked and cleanup**. (#570)
- Contact info of a blocked contact now says so at the top and offers **Unblock**.
- Blocked contacts stay out of the sidebar, chat list and map as before.
- Fixed: in **Blocked and cleanup**, full public keys pushed the **Unblock** buttons out of the dialog.

### Contact groups

- Rename or delete a group from **Contact Manager > Edit groups**, or next to the group on contact and channel info. Before, this was only possible under Customize sidebar. Deleting never deletes a contact or channel. (#571)
- Group names are trimmed and at most 64 characters; the server cuts longer ones. Case is ignored: renaming to another group's name asks to merge the two, and creating a group with a used name adds to the existing one.
- No migration.
