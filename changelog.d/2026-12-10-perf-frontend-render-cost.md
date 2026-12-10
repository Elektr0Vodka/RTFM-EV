## Update 2026-12-10 (Less render and per-event work in the frontend)

Branch `perf/frontend-render-cost`. No migration, no backend change.

### Frontend
- **Unchanged health events no longer re-render the app.** The server sends
  `health` on many events, often with the same content. The app now keeps the
  current health object when nothing in it changed, so the tree below it does
  not re-render (in a test: 10 identical events caused 10 child renders before,
  0 now). A changed field (radio stats, a fanout status) still updates as before.
- **Sidebar contact list builds faster.** Duplicate contacts and channels are
  dropped with a set instead of a scan per item, and every name sort shares one
  collator. Same order as before. On a real list of 1,304 contacts the contact
  dedupe and sort went from about 11 ms to about 2 ms.
- **Message list looks contacts up by key and name.** Lookups go through an
  index built once per contact list instead of a linear search per row and per
  token. With 1,304 contacts and 200 direct messages one re-render compared
  about 335,000 contacts before, none now.
- **Live packet statistics cost the same at any session length.** Recording a
  packet no longer copies and scans up to 20,000 stored observations; the copy
  is made only when a stats view reads it. The top bar packet sparkline counts
  only what it draws instead of building the full statistics every 2 seconds.
  The numbers shown are unchanged. At the 20,000 cap a packet took about
  0.78 ms before and 0.02 ms now; a sparkline refresh about 7 ms before and
  about 1.3 ms now.
- **One unread-counts request at startup instead of three.** Opening the
  default conversation at startup and the contact and channel lists arriving
  no longer trigger extra `/api/read-state/unreads` requests. Leaving a
  conversation while a request is in flight still fetches a fresh answer, so a
  stale snapshot is never applied.
- **Polling pauses in a background tab.** Views that poll the server (Mesh
  Health panels, Spam Guard, host repeater stats, OpenHop system, SNMP pages,
  network scan, sensor push, map advert paths, My Node noise floor, dashboard
  card refresh, gateway radio list, buddy battery and SNMP checks) and the top
  bar sparkline stop while the page is hidden. When the page shows again they
  refresh once if a refresh was missed, then carry on at their normal pace.
