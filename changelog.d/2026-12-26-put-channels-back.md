## Update 2026-12-26 (channels go back on the radio at a disconnect)

Branch `feat/put-channels-back`. Migration `_208` (three settings, two small tables; off by default).

### Radio

- New option **Put channels back when disconnecting** in Settings > Contacts and channels, below the loadouts. RTFM-EV clears the radio's channel slots when it connects. With the option on it first stores what was there, per radio, and puts it back in the same slots when you press **Disconnect** or when RTFM-EV shuts down normally.
- **What goes on the radio** can be the channels that were on it, a **default loadout** you made yourself, or both. The Disconnect dialog starts on the default loadout. A loadout loaded by hand just before disconnecting stays on the radio as well.
- What RTFM-EV loaded only for its own sends is removed again. A channel another app puts in a slot that RTFM-EV needs for sending is saved first and goes back too. When putting back, every slot is read right before it is written, and a slot with another app's channel is left alone.
- After a dropped connection, a radio restart or a crash the list is kept and used at the next planned disconnect. A channel deleted in RTFM-EV does not go back.
- After **Disconnect** a message says how many channels are back and names the ones that are not, with the reason. A radio that does not answer holds up the disconnect for at most 15 seconds, a shutdown for at most 6.
- Local radio commands only, nothing is transmitted. With the option off nothing changes on the radio.
