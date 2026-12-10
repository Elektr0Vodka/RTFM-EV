## Update 2026-12-11 (Fewer redraws and less boot work in the frontend)

Branch `perf/frontend-redraw-boot`. No migration, no backend change.

### Frontend
- **Live events redraw only what they change.** The sidebar, status bar,
  chat header and message list now skip a redraw when their own data did not
  change. A health update redraws the status bar only; a message in another
  chat redraws the sidebar only; a contact update no longer redraws the status
  bar. Four settings contexts no longer hand out a new value on every render.
  In a test that mounts the whole app, 10 health updates went from 10 redraws
  each of sidebar, chat header and message list (180 message rows) to none.
  In Chrome with 3,000 contacts, 10 health updates took about 530 ms of
  script time before and about 20 ms now; 10 messages in the open chat about
  920 ms before and about 590 ms now.
- **A new message draws one row.** The message list keeps each drawn row and
  reuses it while nothing it shows changed, so a message arriving in the open
  chat draws that row instead of every visible one (10 messages: 270 row
  redraws before, 10 now). Delivery marks, the unread divider, replies and
  contact names and nicknames still update.
- **Recent packets load after the first screen.** The packet history that
  fills the packet views, map and status bar sparkline is now requested once
  the contacts are in and the page is idle, so it no longer competes with what
  the first screen needs (on a test database: 42 KB and one request moved out
  of the startup burst).
- **Settings load per section.** Opening Settings loads the page shell and the
  section on screen instead of every section at once (Settings code on first
  open: 94 KB compressed before, 10 KB plus the section shown now). Settings
  search still finds every section.
