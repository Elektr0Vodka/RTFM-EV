## Update

Branch: `feat/dmc-cli-catalogue-1212`

### Console suggestions

- The repeater console suggestions now match DMC firmware `dmc-dev` `0ecf6d4c` and `dmc-observer-dev` `9805f288`. New: `clock mesh`, `bat.gate`, `radio2`, `fleet`, `filter allow`, `filter snr`, `filter channel add hash`, private `filter watch` channels, `radio.rxps`, `cpu.freq`, and on observer firmware `get crash`, `wifi.txpower`, `wifi.ipv6`, `mqtt.selfheal`, `mqtt.breaker.interval`, `mqtt.stacks` and the per-slot `neighbors` and `iata` settings.
- Updated: the duty gate (`dc.gate`) is now described as TX duty over the last 60 seconds with the new defaults, and `filter`, `mqtt.neighbors` and `ota branch` show their current syntax. Commands only the observer firmware still has say so.
- The companion command line also suggests the DMC companion commands: receive filter, SNMP, OTA, MAC addresses and `radio.rxps`.

### Companion receive filter

- Fixed: the reply parser now reads the DMC firmware's statistics lists, which put a space after each comma. The filter panel itself is still shown for meshcomod radios only.
