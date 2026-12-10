## Update 2026-12-10 (Contact Manager page and local contact names)

Branch `feat/contacts-page`. Migration `_189` (`contacts.nickname`). No new dependency.

### Contact Manager
- New page **Contact Manager** in the Library group (`#contacts`; sidebar, rail
  and command palette): every contact in one table with name, type, public key
  (short, copy button), last heard, first heard, hops, on radio (with pinned or
  app only), favorite, blocked and groups. Search by name, local name or key;
  filter by type, state (favorite, blocked, on radio, pinned, app only) and
  group; sort on every column. Rows are windowed, so a few thousand contacts
  stay smooth. On a phone the rows become cards with a sort menu.
- Bulk actions on the selection: favorite and unfavorite, block and unblock,
  add to or remove from a contact group, radio residency (auto, pinned, app
  only) and delete (with the same scope choice as the existing bulk delete).
  Favorite, radio residency, block and delete ask first and say when the
  radio's contact list changes. Long runs show progress and a list of the
  contacts that failed. Nothing on the page transmits.
- Export the selection, or everything the filters show, as CSV or JSON:
  the table fields plus local name, notes, owner, owner key, positions and
  power source. Contacts hold only public keys; nothing secret is exported.
- **Add contact** and **Import link** buttons open the existing New message
  dialog on its contact tabs. A row opens Contact info.
- **Blocked and cleanup** holds the blocked keys and names with unblock, the
  bulk delete by date and the name lookup for unnamed contacts. These moved
  from Settings > Contacts and channels, which now links to the page.

### Local contact names
- Rename a contact from its row or from the Contact info header. The name is
  stored in the app (`contacts.nickname`), adverts never change it, and
  clearing it shows the advertised name again. The sidebar, chat, Contact
  info, Node Map, Message Search, the command palette and Web Push DM titles
  show it; the advertised name stays visible as "Advertises as ..." and stays
  searchable.
- A local name is never sent over the air: a click on a sender and a DM reply
  mention the advertised name, and fanout keeps the advertised name.

### Backend
- `POST /contacts/bulk-favorite` and `POST /contacts/bulk-radio-policy`:
  database only, plus loading new favorites onto the radio's contact list as
  the single toggle does.
- `POST /contacts/{key}/annotations` takes `nickname` (max 64, blank clears).

### Docs
- User Guide (EN/NL/DE) Contacts and nodes: Contact Manager and local names.
  README feature list, `frontend/AGENTS.md`, `app/AGENTS.md`.
