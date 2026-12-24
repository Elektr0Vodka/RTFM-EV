## Update 2026-12-24 (trace records)

Branch: `feat/trace-records`.

### Trace

- New **Records** tab on the Trace page with your best traces that came home: longest distance, farthest node, longest single leg, most hops, weakest link that still worked, and largest loop. Each card shows the value, the hops, the date and a short note; **Show on map** draws the trace and the bin deletes it. Nothing is sent from this tab.
- Every completed trace is now stored on the server: path traces, antenna test traces and direct traces from a chat. Traces run before this update were not stored, so the tab starts empty.
- A trace with an unknown position for your radio or a hop is left out of the distance and loop boards, and the tab says how many. A trace that uses a link twice in the same direction does not count for longest distance, most hops and largest loop. On a tie the oldest trace keeps the record.
- API: `GET /api/trace-records`, `GET` and `DELETE /api/trace-records/{id}`.
- Migration `_195` (table `completed_traces`).
- Not tried with a trace over a real radio.
