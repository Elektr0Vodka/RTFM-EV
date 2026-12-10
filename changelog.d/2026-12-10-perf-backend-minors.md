## Update 2026-12-10 (backend: WAL limit, cache sizes on small hosts, short reads first)

Branch: `perf/backend-minors`. No migration.

### Database

- The database's write-ahead log file is cut back to 64 MB after a checkpoint.
  Before, a log that grew while a long read was running kept its largest size
  on disk.
- SQLite page caches are sized from the host's memory (the container's memory
  limit when one is set). Hosts with 3 GB or more keep 64 MB per connection
  (256 MB in total). A 1 GB Raspberry Pi now uses 112 MB, a 2 GB one 160 MB.
  The first reader keeps a large cache and serves all sequential reads.
  `MESHCORE_SQLITE_CACHE_KB` sets one size for every connection. The sizes in
  use are logged at start.
- Long analytics reads (map links, channel stats, retention stats, mentions,
  located nodes and a few others) can use at most two of the three reader
  connections at once, so short reads such as settings and the packet path no
  longer wait behind them.

### API

- The first request for `/openapi.json` (the API docs) builds the schema in a
  worker thread instead of blocking every other request for a few seconds.
  The content is unchanged.

### Logging

- New `MESHCORE_ACCESS_LOG`: `quiet` leaves out the per-request lines of
  successful GET requests (mostly the browser's polling), `off` drops all
  access lines. The default `all` logs every request as before.
