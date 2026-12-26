## Update 2026-12-26 (channels can stay on the radio)

Branch `feat/keep-channels-on-radio`. Migration `_209` (one setting, one small table, one column; off by default). Builds on `feat/put-channels-back` (`_208`).

### Radio

- New option **Keep channels on the radio** in Settings > Contacts and channels, below the loadouts. RTFM-EV then copies the channels when it connects and clears nothing, so other apps on the same radio keep seeing them.
- A send uses the slot the channel is in, or a free slot, over USB, Bluetooth and TCP alike. The slot is read again right before every send. A channel RTFM-EV did not load for its own sends is never overwritten; when all slots are in use, sending on another channel gives a clear error.
- Messages the radio also hands over from its own queue are stored, shown and forwarded once.
- A channel deleted in RTFM-EV stays on the radio and out of the app. Names given in RTFM-EV stay. Changes other apps make show up within an hour or at the next connect.
- With **Put channels back when disconnecting** on as well, a planned disconnect only removes what RTFM-EV loaded for its own sends.
- Local radio commands only, nothing is transmitted. With the option off nothing changes on the radio.
- Fixes for **Put channels back when disconnecting**: sending no longer stays blocked until a new connect after a radio left many commands unanswered, turning the option off while connected no longer drops the list before the disconnect, and an answer a TCP proxy passes on for another app no longer hides that RTFM-EV's own one is late.
