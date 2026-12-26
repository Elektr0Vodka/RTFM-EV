## Update 2026-12-26

Branch: `feat/chat-list-width`

### Interface

- The width of the chat list column can be changed: drag its right edge, or use the arrow keys on the focused edge. Double-click or **Reset to defaults** puts it back to 300 px. 240 to 640 px, saved per browser.
- The conversation now always keeps at least 460 px. On a narrower window the chat list column shrinks first, then the sidebar; your widths come back on a wider window. This replaces the limit of 45% of the window on the sidebar.
