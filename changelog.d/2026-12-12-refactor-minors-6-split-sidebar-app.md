## Update 2026-12-12 (Sidebar and App split into smaller files)

Branch `refactor/minors-6-split-sidebar-app`. No migration, no backend change, no change in behaviour or layout.

### Frontend (code structure)
- **Sidebar**: `components/Sidebar.tsx` went from 2555 to about 570 lines and stays the memo boundary. Its state and derivations are now hooks in `components/sidebar/` (layout, contact groups, rail, section folds, lists, rows) and its markup is components there (chat sections, section heading, conversation row, tool rows, Chats entry, Customize panel, rail).
- **App**: `App.tsx` went from 1597 to about 700 lines. Handlers and state moved into small hooks in `hooks/`, in the same effect order; the prop bundles for the conversation pane, the info panes and the settings view are built by plain functions in the new `app/` folder.
- **Registry names**: the list of Channel Registry names used for #hashtag links is now read again when a mention adds a channel, instead of through a memo with a cache-busting dependency and a disabled lint rule. `npm run lint` shows no warnings.
- `resolveUnreadMarkerId` can still be imported from `App`.
