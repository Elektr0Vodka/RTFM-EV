## Update 2026-12-24 (sidebar headings and favorite tools)

Branch `feat/sidebar-headings-favourites`. No migration. Closes #575 and #576.

### Sidebar headings

- Three levels that look the same in every section, Tools included: a section heading (large capitals on a shaded band), a group heading inside it (smaller capitals) and the entries. A heading is never smaller or fainter than what it holds; before, "Favorites" looked the same as "Favorite channels", and the tool group headings were smaller than the tools.
- The node types under **Contacts** and **Owned** (Companions, Sensors, Repeaters, Room servers) are group headings too, and fold. The browser remembers it.
- The whole heading row folds its section, not only the words. On touch screens the rows are higher.
- Headings are real headings for screen readers.
- **MCEU themes** keep the analyzer's look; there a section heading is now in the text colour and its groups are muted, because both looked the same.
- Your order, hidden entries and folded sections stay as they were.

### Favorite tools

- Give a page under **Tools** a star and it also shows under **Favorites > Favorite tools**. The star is at the end of the row on hover and keyboard focus; on a touch screen, hold the row and choose **Add to favorites**. **Customize sidebar** has the stars too, and the order of the list.
- A favorite that you hide under Tools still shows under Favorites. One whose feature is off (Spam Guard, Wardrive) comes back with the feature.
- In every form of the sidebar: classic, MCEU, the phone drawers, beside the chat list column, and as icons on the rail.
- Stored on the server in `sidebar_favorites_order` as `tool:<key>` entries. That setting now accepts plain ids only, at most 200.

### Buddy

- The Tools stop of the guided walkthrough names the star; one what's-new stop.
