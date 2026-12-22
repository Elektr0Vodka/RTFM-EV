## Update 2026-12-22 (small follow-up fixes)

Branch: `fix/small-followups`

### Chat

- Fixed: a channel message typed in its compressed `s:` form showed up twice,
  because its own echo did not match it. It is now stored as readable text.
- Fixed: the tab labels in New conversation overlapped on a phone and with long
  Dutch or German labels. They wrap now, two tabs per row on a phone.

### Companion bridge

- Fixed: with an app's own flood scope, the answer to a request could reach the
  app before the radio's "sent" reply.

### Internal

- The reply prefix pattern no longer backtracks over long runs of spaces (CodeQL).
- On Windows the app can be imported without an event loop.
- Tests: three timing-dependent tests wait for the event they check.
