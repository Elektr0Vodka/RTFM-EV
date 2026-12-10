## Update 2026-12-11 (frontend minors, round 4)

Branch `fix/frontend-minors-4`. No migration.

### Navigation

- The classic header has a "Search anything" button (desktop widths) that opens the command palette.
- The Channel Finder row in the sidebar is marked as a panel toggle (pressed state and a panel icon).
- Customize sidebar says how to switch on Spam Guard and Wardrive while they are off.
- The sidebar scrolls the open page's row into view.

### Chat and desktop

- The analyzer button's tooltip is shorter, and an empty direct chat says how to start it.
- The message box is no longer focused automatically on touch screens, so tablets do not open the keyboard.
- The last hand-formatted dates follow the date and time setting.
- Mentions shows how many there are.

### Phone

- A message shows its actions when tapped; Reply stays visible.
- Tool pages have a "Switch chat" button.
- The app name is no longer cut off: the language button shows the flag only.
- A link to a Settings section opens that section.
- The Power outage table drops the Role and Island columns; time range chips are easier to hit.
- Integration status is written out, not only a colored dot.

### Language

- Error pop-ups have a translated title, with the server's own text underneath.
- Two texts named the old "Radio-App Management" section; they point at the current ones.
- English uses American spelling. One shared key each for Cancel and Save; 88 unused translation keys removed.
- Lint now fails on English attribute text and on raw error text as a toast title.
