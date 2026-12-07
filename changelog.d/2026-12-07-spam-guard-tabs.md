## Update 2026-12-07 (Spam Guard: one tab per protection function)

Branch `feat/spam-guard-tabs`. Frontend only, no migration. Every setting
keeps its value; only where it is shown changed.

### Spam Guard page
- Each protection function has a tab of its own, right after **Overview**:
  **Active blocks**, **Channels**, **Exceptions**, **Blocking by source
  repeater**, **Blocking by message text**, **Duplicate suppression** and
  **Sender names**. Messages, Spam sources, Bot lists, Settings and (OpenHop)
  Policy follow. The **Protection** tab is gone; the active block count moved
  to the Active blocks tab.
- **Timing and limits** is gone from Settings. Each timing is on the tab of
  the function that uses it: **Detection window** and **Repeater blocks last
  for** on Blocking by source repeater, **Remember spam texts for** on
  Blocking by message text, **Most rules at once** on Active blocks and
  **Switch to Protect by itself after watching** on Overview.
- **Long window (slow spam)** (used by source repeater, message text and
  duplicate suppression) and **Automatic blocks last for** (source repeater
  and message text) are on each tab that uses them. They stay one value: a
  note names the other tabs, and changing it on one tab changes it there too.
- **Lockdown** moved to Overview, under Mode and Sensitivity. **Possibly
  genuine, held** and **Block a repeater yourself** are on Blocking by source
  repeater, below its settings; **Block a text yourself** is on Blocking by
  message text. **Known people** is at the top of Exceptions, with the
  known-people settings at the bottom.
- The settings form is shared by the tabs: an edit survives a switch to
  another tab, and **Save settings** stores the edits of every tab together.
  Tabs without a form show the Save bar only while there are unsaved edits.
- Settings keeps the profiles, the evidence log, the rules preview and the
  two resets.

### Docs
- README Spam Guard section and the in-app manual (EN, NL, DE) describe the
  new tabs.
