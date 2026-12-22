## Update 2026-12-22 (MQTT brokers no longer reconnect in a loop)

Branch: `fix/mqtt-reconnect-loop`

### MQTT integrations

- Fixed: with "Show the broker's refusal messages" on, a broker that does not
  answer that subscription went silent, and the integration reconnected about
  every two minutes without end. The app now reconnects once without the
  subscription and does not ask again until the integration restarts.
- Fixed: a dropped MQTT connection stayed "connected" until the next publish
  failed. The app now notices as soon as the MQTT library reports the drop.
- Fixed: a dropped connection was not counted in the reconnects of the
  integration (Mesh Trends and `rtfm_mqtt_*` metrics).
- Changed: a drop that heals on the first retry no longer shows a "connected"
  message. After a failed retry you still see the error and the recovery.
- Changed: after a drop the app waits 5 seconds before it reconnects, and longer
  each time when a broker keeps dropping the connection within a minute.
