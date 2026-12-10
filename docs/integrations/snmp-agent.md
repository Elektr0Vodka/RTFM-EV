# SNMP agent

RTFM-EV can answer SNMP requests, so a monitoring system such as LibreNMS or Zabbix can poll it like an observer firmware node. It is off by default. Turn it on under **Settings > Integrations > SNMP agent**, where you also set the UDP port (default 161) and the community (default `public`). It is read-only and never uses the radio.

This page is about RTFM-EV being polled. To poll your nodes over SNMP, see [SNMP polling](../features/network-and-assets.md#snmp).

- **Protocol:** SNMPv2c, read-only (GET, GETNEXT, GETBULK). SNMPv1 and SNMPv3 are not spoken.
- **OIDs:** the same 22 scalars as the first observer firmware release, under `1.3.6.1.4.1.99999` (a temporary, unregistered enterprise number that the firmware uses too).
- **Docker:** publish the UDP port next to the web port:

  ```yaml
  ports:
    - "8000:8000"
    - "161:161/udp"
  ```

- **Without Docker:** a port below 1024 needs root. Pick a higher port, for example 1161, or grant the capability yourself. The settings card shows the error when the port cannot be opened.
- **Test it** from another machine:

  ```bash
  snmpwalk -v2c -c public <host> 1.3.6.1.4.1.99999
  ```

- With [several radios](../multiple-radios.md) it can run on one radio only, because it binds one UDP port.

What differs from a firmware node:

| Group | On this host |
|---|---|
| System, radio | From the connected radio and its 60-second stats sample. `0` or empty before the first sample or with no radio |
| MQTT | Connected slots = connected MQTT integrations. Queue depth and skipped publishes are always `0` |
| Memory | The host's available memory, capped at 2147483647 because the OIDs are 32-bit. `0` where `/proc/meminfo` does not exist. PSRAM is `0` |
| Network | WiFi RSSI is always `-127` |

SNMPv2c is not encrypted and the community is the only check. Anyone who can reach the port and knows the community can read these values, so set your own community and do not expose the port to the internet.
