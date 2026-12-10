## Update 2026-12-10 (frontend minor fixes, second batch)

Branch `fix/frontend-minors-2`. Frontend only, no migration.

### Chat and wording

- The Mentions page draws `@[Name]` the same way chat does, for every name, not only your own.
- The login status on repeaters and room servers, new message notification titles and the "x ago" text in the Mesh Visualizer are translated (EN, NL, DE).
- Labels, headings and buttons inside pages use sentence case ("Last heard", "Add channel"). Page names keep their capitals. One term per concept: "advert", "favorite", "Sync now", and `...` for the ellipsis.
- More timestamps follow the date and time setting: antenna test runs, chat word learning, remote CLI commands, sensor push, Spam Guard and the Wardrive drivers list.
- The Public channel is labelled "Public" in its info pane instead of "Private key".

### New

- A list of keyboard shortcuts. Press `?`, or use **Keyboard shortcuts** at the top of the User Guide.
- The map shows "Loading map..." until its first full render.

### Phone

- Mesh Visualizer: the controls and legend start closed, so the graph is visible. A choice you saved earlier is kept.
- Channel Registry: the channel name column no longer shrinks to nothing; the table scrolls sideways inside its own box.
- Wardrive map tab: the introduction is hidden and the empty "On the road now" list takes one line, so the map starts higher.
- Larger axis labels on the My Node charts, and 10px instead of 8 to 9px on the labels around them and the advert heatmap.

### Small fixes

- Mesh Health no longer shows the refresh note on tabs that have no time range.
- The telemetry history tooltip in the map popup follows the theme.
