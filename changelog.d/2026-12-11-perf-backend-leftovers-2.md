## Update 2026-12-11 (backend audit leftovers)

Branch `perf/backend-leftovers-2`. No migration.

### Performance

- `GET /api/messages/locations` filters candidate messages in SQL and builds
  them off the event loop. The response is unchanged. On a synthetic database
  with 60,000 messages: 1.8 s to 0.57 s, longest event-loop stall 1.36 s to
  49 ms. Not measured on a Raspberry Pi.
- Measured and left alone: GZip already runs in a worker thread for large
  responses, and JSON encoding is a small share of the largest endpoints.

### Logging

- Map upload dry run: INFO now has one summary line per upload; the signed
  payload moved to DEBUG (`MESHCORE_LOG_LEVEL=DEBUG`). The settings text says so.

### Code and docs

- `BatteryChemistry` is defined once, in `frontend/src/types.ts`.
- `docs/sources-of-truth.md` says that file paths belong to the repository named
  in their entry.
