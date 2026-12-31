## Update 2026-12-31 (the frequency error of packets your own radio hears)

Branch: `feat/own-freq-error`. Migration `_221` (`raw_packets.freq_error`, `packet_receptions.freq_error` and `freq_radio`).

### Radio

- With DMC companion firmware that measures it, RTFM-EV gets how far each transmitter is beside the frequency of your radio, in Hz. It asks on every connect; there is nothing to set and nothing is transmitted. Other firmware goes on as before.
- Packets of 174 bytes and longer come in as well with this firmware.

### Packets and Mesh Health

- A packet shows its **Frequency error** in the list and the details, and the CSV of the packet history has it as a new last column.
- **Relay reception** has the middle value per relay, with the lowest and highest in the details of a relay. The column is only there when something was measured.
- Only compare values of the same radio: it has a deviation of its own. After a change of radio, Relay reception uses the newest one only. Not measured shows nothing, never 0.

### MQTT

- Community MQTT sends `freq_error` along to the DutchMeshCore collectors and meshcore-analyzer.eu, as the DMC observer firmware does by itself. Other community brokers do not get it. Private MQTT has it in the raw packet message.
