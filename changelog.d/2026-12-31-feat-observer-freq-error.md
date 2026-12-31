## Update 2026-12-31 (LAN observers: the frequency of each relay)

Branch: `feat/observer-freq-error`. Migration `_220` (`lan_receptions.freq_error`).

### LAN observers

- RTFM-EV reads the new `freq_error` that DMC observer firmware sends with each packet: how far the transmitter was beside the frequency, in Hz. The page of an observer has **Frequency per relay**, with per relay the number of packets, the middle value, the lowest and the highest. A packet, its details and **Also reported by** show their own value.
- The firmware does not send it to a broker of your own by itself. Until there is a value, the page shows the command for it, with the number of the MQTT slot when the settings of the observer say which one it is.
- Compare only within one observer: each has a deviation of its own, and it drifts with the temperature. Not measured, older firmware and what was stored before show nothing, never 0.
- **Packet filter** shows how many sender and text rules there are and how many fit, and for how many messages not every rule could be tried. Firmware that does not report this shows nothing.

### Command suggestions

- `get mqtt1.freqerror`, `set mqtt1.freqerror <auto|on|off>`, `filter rules`, `filter sender clear`, `filter text clear`, and a start number for `filter sender list` and `filter text list`.
