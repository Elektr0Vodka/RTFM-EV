## Update 2026-12-28 (Sidebar: Tools heading and Chats entry)

Branch: `feat/sidebar-tools-chats`. No migration.

### Sidebar

- With the chats in their own column, the **Tools** heading looked like a button but did nothing. It is now a plain title there. Where the tools can be folded (chats in the sidebar, the phone drawer) it is still a button.
- **Separate column, only with chats**: clicking **Chats** while a chat is open hides the chat list column completely, and clicking it again shows it. This works in the collapsed sidebar too. A column folded to the strip of avatars comes back as that strip.
- The column stays hidden for other chats and after a reload. **Chats** on another page, or a choice under **Chat list** in the settings, shows it again. The other two choices have no **Chats** entry and are unchanged.

### Tests

- Three event log tests failed when a test run passed midnight UTC. They now use one clock.
