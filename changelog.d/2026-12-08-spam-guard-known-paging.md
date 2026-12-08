## Update 2026-12-08 (Spam Guard: Show more past 200 names)

Branch `fix/spam-guard-known-paging`. Frontend only, no migration.

### Spam Guard page
- **Known people** (Exceptions tab) no longer shows "Could not load the
  list." after Show more passes 200 names. The list asked the backend for
  all shown names in one request, and the backend serves at most 200 per
  request, so the page after 200 was refused. The list is now read 200 at a
  time. Reported by Richard.
- **Trusted contacts** (Exceptions tab) had the same limit and is fixed the
  same way.
