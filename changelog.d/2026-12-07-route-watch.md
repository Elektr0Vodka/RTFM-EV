## Update 2026-12-07 (Route watch)

Branch `feat/route-watch` (plan 46). Migration `_185`. Passive: nothing goes
over the air (no traces, pings or path discovery). Builds on Node watch's
alert delivery.

### Mesh Health
- New **Route watch** tab: routes of two or more relays (repeaters or room
  servers) in order. Each route is matched against the packet paths the radio
  already stored: the relays in that order, other hops allowed between them
  (at most 8 from the first to the last), the reverse order too by default,
  copies of one packet counted once, paths with hop ids narrower than the match
  width (default 2 bytes) ignored.
- Judgement over a window (default 6 h, at most 24): **Healthy** from 5
  packets (**clear** from 15, else **marginal**), **Unhealthy** with fewer
  while every relay was seen as a hop, **No coverage** when one was not seen
  at all. A card per route with a traffic light, the counts, the relays, a
  30-day strip (UTC, worst state per day) and the recent matching packets,
  which open in the packet view.
- Editor with the relays (by name, key or hex prefix) and every knob, plus
  **Preview on stored data** before saving. Switch a route off, edit it or
  delete it; changing its relays or numbers starts its judgement over.
- Web Push switch and the last 10 alerts in the same tab.

### Path view and link page
- **Watch route** next to each received path adds its relays as a route
  (a hop with one known relay becomes its key). The link page has the same
  button for both ends of the link.

### Desktop buddy
- The **Watched nodes** group is now **Watched nodes and routes**, with lines
  when a route turns unhealthy or loses coverage and when it is healthy again.

### Backend
- `route_watches`, `route_watch_days` and `route_watch_events` (migration
  `_185`) plus `app_settings.route_watch`. A check every 5 minutes, also with
  no browser open, reads `packet_receptions` once per tick. The day strip is
  stored per day, so it outlives the 48 h reception retention (kept 90 days).
- An alert only when a route that was healthy turns unhealthy or loses
  coverage; it clears with a note when the route is healthy again. One open
  alert per route; turning bad again within 6 hours is stored without push or
  buddy line. A bad state is only judged once the radio has been connected for
  the whole window, so a restart or an outage does not raise every route.
- API: `GET|POST /api/route-watch`, `GET|PUT|DELETE /api/route-watch/{id}`,
  `POST /api/route-watch/preview`, `GET /api/route-watch/events`,
  `GET|PUT /api/route-watch/settings`. WS event `route_watch`. Push through
  `PushManager.dispatch_alert(kind="route_watch")` with locale keys, shown in
  the page's language like Node watch.
