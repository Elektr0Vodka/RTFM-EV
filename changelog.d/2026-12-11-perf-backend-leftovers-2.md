## Update 2026-12-11 (shared locations no longer stall the server)

Branch `perf/backend-leftovers-2`.

### Performance

- `GET /api/messages/locations` filters candidate messages in SQL and builds
  them off the event loop. The response is unchanged. On a synthetic database
  with 60,000 messages: 1.8 s to 0.57 s, longest event-loop stall 1.36 s to
  49 ms. Not measured on a Raspberry Pi.
