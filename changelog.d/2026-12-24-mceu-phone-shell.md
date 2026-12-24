## Update 2026-12-24 (MCEU themes: phone shell)

Branch `feat/mceu-phone-shell`. No migration. Only MCEU Light and MCEU Dark change, and only up to 768 px wide; the desktop shell and every other theme keep their layout.

### MCEU themes, phones

- The tab bar at the bottom is gone, so a chat and the map are higher.
- One bar on top of every page, 56 px: the menu button (a dot for unread chats), the connection status, a dot that is orange while packets come in, **Chats** with the unread count, and the search, which opens the command palette.
- Tap the connection status for the battery, the radio name and key, the packet rate, **Reconnect** and the soundscape.
- **Chats** opens the list of favorites and recent chats. It replaces the **Switch chat** button beside a chat's name and before page titles.
- One drawer instead of two: your chats, then the tools, then **Settings** with chat window, language and theme. It is up to 320 px wide (was 280). The **Tools** heading stays at the bottom edge of a long chat list and leads to the tools.
- The title of most tool pages scrolls away with the page. A chat, the map, Mesh Health and pages with a list that scrolls by itself keep theirs.
- At exactly 768 px the fixed sidebar no longer shows beside the phone bar.

### Buddy

- The guided walkthrough and the what's-new stops point at the menu button and the **Chats** button instead of the tabs, with their texts in three languages.

### Code

- `shell/AtlasTabBar.tsx` is removed; new `shell/PhoneBarButtons.tsx`, `shell/LiveDot.tsx`, `sidebar/DrawerToolsSection.tsx` and `utils/chatsUnread.ts`. `Sidebar` takes `toolsLast`; the `rows` form of `AtlasSidebarFoot` and the `row` form of `HeaderLanguageMenu` are gone.
