## Update 2026-12-22 (Live connection, login, room order and map tile fixes)

Branch: `fix/websocket-auth-room-order`

### Live updates

- Fixed: a browser tab that was too slow for a moment was taken off the list of
  receivers without closing its connection. The tab looked connected but got
  nothing until a reload. The server now closes the connection, so the tab
  reconnects by itself.
- Messages to one browser tab are now sent one after the other. A slow tab does
  not delay the others, and a tab that falls too far behind is disconnected
  instead of building up a queue.
- Fixed: a late "closed" event of an old connection could open a second
  connection next to the live one.

### Background work

- Fixed: background jobs such as forwarding to MQTT, message retries and region
  tagging could in rare cases be dropped by Python before they finished. Errors
  in these jobs are now always written to the log.

### Login

- Fixed: a user name or password with letters such as é or ü gave a server error
  at the Basic Auth login. They now work, and a wrong one is refused as usual.

### Room servers

- Fixed: when the clock of a room server is fast or slow, your own post could
  show above or below the wrong post. Live posts and your own posts are now in
  the order they arrived or were sent. Stored posts that the room sends after a
  login keep their original order.

### Map

- Fixed: the Light (OpenStreetMap) layer could show "Access blocked" tiles behind
  a proxy that hides the page address, such as one that sets
  `Referrer-Policy: no-referrer`. Map requests now always send the address of
  the server (for example `https://example.org/`), never the page or path.
- The Light layer now loads from `tile.openstreetmap.org`, the host
  OpenStreetMap asks for.
