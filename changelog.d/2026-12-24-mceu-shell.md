## Update 2026-12-24 (MCEU themes: desktop shell)

Branch `feat/mceu-shell`. No migration. Only MCEU Light and MCEU Dark change, and only from 769 px wide; phones and every other theme keep their layout.

### MCEU themes, desktop

- The top bar is 44 px high (was 56). Left: connection status, radio menu, battery and **Reconnect**. Middle: **Search anything**, which opens the command palette. Right: packet rate, the **Repeating** badge, soundscape, the report button when it is on, and the radio name with its key. In a narrow bar the search gets smaller first, then the radio name, the packet rate and the battery figures drop out.
- The search moved out of the sidebar. The brand row is level with the top bar and holds the button that collapses the sidebar. **Add Channel/Contact** and **Customize sidebar** are in the row below it.
- The foot of the sidebar is a **Settings** row (with the update dot) and one row of icon buttons: chat window, language as its two-letter code, and theme. The language menu opens upwards.
- Headings of tool groups and chat sections are 12 px capitals, tool rows are 32 px high, icons have a thinner line, and the open page has an accent icon.
- The collapsed sidebar is 56 px wide (was 48), and the menu of a group icon has the same headings and corners.

### Code

- `StatusBar` builds its parts once and the Atlas top bar places them in its own grid; new `shell/TopBarSearch.tsx`. `AtlasSidebarFoot` takes `form` (`icons`, `rail`, `rows`) in place of `rail`.
