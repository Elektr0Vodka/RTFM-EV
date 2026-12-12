## Update 2026-12-13 (region gate reads the last 60 seconds)

Branch: `feat/host-repeater-duty-gate-60s`.

### Upgrade note

The host repeater's region gate now measures how much of the last 60 seconds the radio spent transmitting, like the DMC firmware. Before, it measured how much of an hourly airtime budget was used. If you had region gating on, it stays on, but your earlier threshold and hysteresis (70 and 10 by default) are not carried over: they are replaced by 5 and 2. Expect it to close regions much sooner than before. Check the values under **Settings > Host repeater > Regions and region gating**.

### Host repeater

- New settings `dc_gate_duty_threshold` (5) and `dc_gate_duty_hysteresis` (2). `dc_gate_threshold` and `dc_gate_hysteresis` are ignored wherever they still occur and leave the stored settings at the next save.
- The gate also works outside the EU 863-870 MHz band, where there was no budget to measure.
- In armed mode a forward no longer counts twice for the gate (once when decided, once in the radio's transmit counter), and a forward that was never sent no longer counts at all.
- The settings show what the threshold means in seconds and when regions open again, and warn when the hysteresis is so high that they never would.
- Statistics API: `region_gate.duty_percent` replaces `budget_used_percent` and `budget_max_ms`. On MQTT the field names are unchanged; `region_gate.duty` in the `filter` topic now is the transmit duty cycle, as in the observer firmware.
