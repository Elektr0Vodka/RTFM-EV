# Home Assistant Integration

Two separate things live here:

- **The RTFM-EV add-on (alpha):** run RTFM-EV itself inside Home Assistant. See [Home Assistant add-on (alpha)](#home-assistant-add-on-alpha) below.
- **MQTT Discovery:** RTFM-EV, wherever it runs, publishes mesh data to Home Assistant. That is the rest of this page.

## Home Assistant add-on (alpha)

> **Alpha.** Expect breakage. Keep Home Assistant backups, and report problems on [Elektr0Vodka/RTFM-EV](https://github.com/Elektr0Vodka/RTFM-EV/issues).

Needs Home Assistant OS or Supervised (installs with **Settings > Add-ons**), on amd64 or aarch64. aarch64 is built by CI but not yet tested on hardware.

1. **Settings > Add-ons > Add-on Store**, three-dot menu, **Repositories**, add `https://github.com/Elektr0Vodka/RTFM-EV-hassio`.
2. Install **RTFM-EV** (follows releases) or **RTFM-EV (edge)** (follows every change on `main`). Run one at a time.
3. On the **Configuration** tab set `tcp_host` (and `tcp_port`, default 5000) to your MeshCore companion radio over TCP. Serial and Bluetooth are not supported in the add-on yet.
4. Start it and open **RTFM-EV** in the sidebar (Home Assistant Ingress).

Notes:

- A companion radio takes one TCP client at a time. Stop any other RTFM-EV or RemoteTerm that uses the same radio first.
- The database lives in the add-on's own storage and is part of Home Assistant backups. The map tile cache is left out of backups.
- Home Assistant handles sign-in; the add-on does not use RTFM-EV's Basic auth. RTFM-EV only answers requests that come through Home Assistant (Ingress). The option `allow_direct_access` lets a mapped port and other add-ons in as well, without any login.
- **Network scan** and other "my network" features see the add-on's own network, not your LAN. Addresses you type in work.

### Coming from the RemoteTerm add-on

RTFM-EV can take over the contacts, channels and messages of the RemoteTerm add-on. Home Assistant keeps each add-on's data private, so the import goes through a Home Assistant backup:

- **Let RTFM-EV make the backup:** **Settings > Data and storage > Import from RemoteTerm**, **Make a backup now**, then **Import** on the new backup.
- **Make it yourself:** in Home Assistant, **Settings > System > Backups**, make a partial backup of only the RemoteTerm add-on, **without a password**. It then shows up under **Import from RemoteTerm**.

The import replaces RTFM-EV's database when the add-on restarts (**Restart the add-on now**); the current database is saved first. Encrypted backups cannot be imported. A RemoteTerm database newer than RTFM-EV understands (schema above 63) is refused.

## MQTT Discovery

RemoteTerm can publish mesh network data to Home Assistant via MQTT Discovery. Devices and entities appear automatically in HA -- no custom component or HACS install needed.

## Prerequisites

- Home Assistant with the [MQTT integration](https://www.home-assistant.io/integrations/mqtt/) configured
- An MQTT broker (e.g. Mosquitto) accessible to both HA and RemoteTerm
- RemoteTerm running and connected to a radio

## Setup

1. In RemoteTerm, go to **Settings > Integrations > Add Integration > Home Assistant MQTT Discovery**
2. Enter your MQTT broker host and port (same broker HA is connected to)
3. Optionally enter broker username/password and TLS settings
4. Select contacts for GPS tracking and repeaters for telemetry (see below)
5. Configure which messages should fire events (scope selector at the bottom)
6. Save and enable

Devices will appear in HA under **Settings > Devices & Services > MQTT** within a few seconds.

## How MeshCore IDs Map Into Home Assistant

RemoteTerm uses each node's public key to derive a stable short identifier for MQTT topics:

- Full public key: `ae92577bae6c4f1d...`
- Node ID: `ae92577bae6c` (the first 12 hex characters, lowercased)
- Example MQTT topic: `meshcore/ae92577bae6c/gps`

When this README shows `<node_id>`, it always means that 12-character value. Node IDs appear in:

- MQTT discovery topics under `homeassistant/...`
- Runtime MQTT state topics under your configured prefix, usually `meshcore/...`

**Entity IDs** are different - HA auto-generates them from the device name and entity name, not from the node ID. For example, a radio named "MyRadio" produces entities like `binary_sensor.myradio_connected` and `event.myradio_messages`. A contact named "Alice" produces `device_tracker.alice`. You can find your actual entity IDs in **Settings > Devices & Services > MQTT** in HA, and you can rename them in HA's UI without affecting the integration.

You can also see the MQTT topic IDs in RemoteTerm's Home Assistant integration UI:

- `What gets created in Home Assistant`
- `Published topic summary`

### With several radios

In [multi-radio mode](README_ADVANCED.md#multiple-radios-experimental) every radio has its own workspace and its own Home Assistant integration: set it up under Settings > Integrations in each workspace you want in Home Assistant. Node IDs come from public keys, so two radios with different keys publish under different topics and device ids and can share one broker. Two radios that carry the same key would publish the same local radio device. Running two radios against one broker has not been tested yet.

## What Gets Created

### Local Radio Device

Always created. Updates every 60 seconds.

| Entity | Type | Description |
|--------|------|-------------|
| `binary_sensor.<radio_name>_connected` | Connectivity | Radio online/offline |
| `sensor.<radio_name>_noise_floor` | Signal strength | Radio noise floor (dBm) |
| `sensor.<radio_name>_battery` | Voltage | Radio battery (V) |
| `sensor.<radio_name>_uptime` | Duration | Uptime (s) |
| `sensor.<radio_name>_last_rssi` | Signal strength | Last received signal strength (dBm) |
| `sensor.<radio_name>_last_snr` | -- | Last signal-to-noise ratio (dB) |
| `sensor.<radio_name>_tx_airtime` | Duration | Cumulative TX airtime (s) |
| `sensor.<radio_name>_rx_airtime` | Duration | Cumulative RX airtime (s) |
| `sensor.<radio_name>_packets_received` | -- | Total packets received |
| `sensor.<radio_name>_packets_sent` | -- | Total packets sent |

### Repeater Devices

One device per tracked repeater selected in the HA integration. Updates when telemetry is collected (auto-collect cycle (~8 hours or variable in settings), or when you manually fetch from the repeater dashboard).

Repeaters must first be added to the auto-telemetry tracking list in RemoteTerm's **Settings > Contacts and channels** section. Only auto-tracked repeaters appear in the HA integration's repeater picker.

| Entity | Type | Unit | Description |
|--------|------|------|-------------|
| `sensor.<repeater_name>_battery_voltage` | Voltage | V | Battery level |
| `sensor.<repeater_name>_noise_floor` | Signal strength | dBm | Local noise floor |
| `sensor.<repeater_name>_last_rssi` | Signal strength | dBm | Last received signal strength |
| `sensor.<repeater_name>_last_snr` | -- | dB | Last signal-to-noise ratio |
| `sensor.<repeater_name>_packets_received` | -- | count | Total packets received |
| `sensor.<repeater_name>_packets_sent` | -- | count | Total packets sent |
| `sensor.<repeater_name>_rx_errors` | -- | count | Total receive errors |
| `sensor.<repeater_name>_uptime` | Duration | s | Uptime since last reboot |

If the repeater's telemetry also includes CayenneLPP readings, a numeric sensor is created per reading (same auto-detection as for contacts below).

An LPP-only reading for a repeater (the **Request** button on its contact info page, or LPP interval tracking) updates only the LPP sensors. The status sensors above keep their last values; HA may log a `Template variable warning` for each status field missing from that update.

If RemoteTerm already has a cached telemetry snapshot for that repeater, it republishes it on startup so HA can populate the sensors immediately instead of waiting for the next collection cycle.

#### SNMP sensors (observer firmware)

A tracked repeater that also has **SNMP (LAN)** set up on its contact page gets 22 more sensors on the same device, plus one for each value that newer DMC observer firmware adds and the node serves (see the second table). They come from the SNMP agent of the DMC observer and agessaman observer firmware, polled over your network, and update on every good poll (scheduled or **Poll now**).

| Entity | Type | Unit | Description |
|--------|------|------|-------------|
| `sensor.<repeater_name>_snmp_uptime` | Duration | s | Uptime since last reboot |
| `sensor.<repeater_name>_snmp_firmware_version`, `_snmp_node_name` | -- | -- | Text reported by the node |
| `sensor.<repeater_name>_snmp_packets_received`, `_snmp_packets_sent`, `_snmp_receive_errors` | -- | count | Radio counters |
| `sensor.<repeater_name>_snmp_flood_packets_sent`, `_snmp_direct_packets_sent`, `_snmp_flood_packets_received`, `_snmp_direct_packets_received` | -- | count | Radio counters by route type |
| `sensor.<repeater_name>_snmp_noise_floor`, `_snmp_last_rssi` | Signal strength | dBm | Radio levels |
| `sensor.<repeater_name>_snmp_last_snr` | -- | dB | Last signal-to-noise ratio |
| `sensor.<repeater_name>_snmp_total_air_time` | Duration | s | Total transmit time |
| `sensor.<repeater_name>_snmp_mqtt_connected_slots`, `_snmp_mqtt_queue_depth`, `_snmp_mqtt_skipped_publishes` | -- | count | The node's own MQTT bridge |
| `sensor.<repeater_name>_snmp_free_heap`, `_snmp_largest_free_block`, `_snmp_free_internal_ram`, `_snmp_free_psram` | Data size | B | Memory |
| `sensor.<repeater_name>_snmp_wifi_rssi` | Signal strength | dBm | WiFi signal of the node |

Newer DMC observer firmware serves more values. A sensor is only created once the node has served its value; room servers have no duty gate or filter sensors.

| Entity | Type | Unit | Description |
|--------|------|------|-------------|
| `sensor.<repeater_name>_snmp_battery` | Voltage | mV | Battery; left empty when the board cannot measure it (0 mV) |
| `sensor.<repeater_name>_snmp_mcu_temperature` | Temperature | °C | MCU die temperature; left empty without a sensor (-127) |
| `sensor.<repeater_name>_snmp_reset_reason`, `_snmp_reset_reason_code` | -- | -- | Why the node last restarted (ESP-IDF reset reason) |
| `sensor.<repeater_name>_snmp_tx_queue`, `_snmp_tx_duty_cycle` | -- | count, % | Transmit queue and duty cycle over about 60 s |
| `sensor.<repeater_name>_snmp_duplicate_flood_packets`, `_snmp_duplicate_direct_packets` | -- | count | Duplicate packets received |
| `sensor.<repeater_name>_snmp_rx_air_time` | Duration | s | Total receive time |
| `sensor.<repeater_name>_snmp_error_flags` | -- | -- | Bitmask since boot: 1 packet pool full, 2 CAD timeout, 4 start-RX timeout, 8 radio watchdog |
| `sensor.<repeater_name>_snmp_ntp_synced` | -- | -- | 1 when the clock was set by NTP |
| `sensor.<repeater_name>_snmp_lowest_free_heap` | Data size | B | Lowest free heap since boot |
| `sensor.<repeater_name>_snmp_duty_gate_*` | -- | -- / % | Duty gate state (repeaters only) |
| `sensor.<repeater_name>_snmp_filter_*` | -- | count | Packet filter state and drops per rule (repeaters only) |
| `sensor.<repeater_name>_snmp_filter_air_time_saved` | Duration | ms | Estimated transmit time the drops saved |
| `sensor.<repeater_name>_snmp_neighbours` | -- | count | Neighbours in the neighbour table |

With **Poll on a schedule** on, these sensors go unavailable after three missed polls (at least 10 minutes). A node you only poll by hand keeps its last values. The counters reset when the node reboots (the newer filter and duplicate counters also on `clear stats`). The node's address and SNMP community are never published.

With **Use as telemetry** ticked on the contact's SNMP card, the repeater's regular telemetry sensors (above) are also fed from SNMP, at most once an hour, so they keep updating while RTFM-EV skips the RF status request. Values SNMP does not have (for example `full_events`, region count, LPP sensors) are left out of those updates, not set to empty.

### Contact Devices

One HA device per tracked contact, which can expose two kinds of entities.

**GPS tracker** -- one `device_tracker`, populated from two sources:

- **Advertisements** -- updates passively whenever RemoteTerm hears an advert carrying GPS coordinates from that contact. No radio commands are sent; it piggybacks on normal mesh traffic.
- **CayenneLPP telemetry** -- if the contact also reports a GPS reading in its LPP telemetry (and is tracked for contact telemetry collection), that reading updates the tracker too. GPS is routed to the tracker, not exposed as a numeric sensor.

**CayenneLPP sensors** -- if the contact is tracked for telemetry collection and reports LPP readings, a numeric sensor is created per reading, auto-detected from the data (e.g. `sensor.<contact_name>_lpp_temperature_ch1`, `_lpp_voltage_ch1`).

| Entity | Description |
|--------|-------------|
| `device_tracker.<contact_name>` | GPS position (`latitude`/`longitude` attributes, plus `altitude` when a telemetry reading includes it) |
| `sensor.<contact_name>_lpp_<type>_ch<n>` | CayenneLPP sensor reading (auto-detected; GPS excluded -- see tracker above) |

### Message Event Entity

A single radio-scoped event entity, `event.<radio_name>_messages`, fires for each message matching your configured scope. Each event carries these attributes:

| Attribute | Example | Description |
|-----------|---------|-------------|
| `event_type` | `message_received` | Always `message_received` |
| `sender_name` | `Alice` | Display name of the sender |
| `sender_key` | `aabbccdd...` | Sender's public key |
| `text` | `hello` | Message body |
| `message_type` | `PRIV` or `CHAN` | Direct message or channel |
| `channel_name` | `#general` | Channel name (null for DMs) |
| `conversation_key` | `aabbccdd...` | Contact key (DM) or channel key |
| `outgoing` | `false` | Whether you sent this message |

## Entity Naming

HA auto-generates entity IDs by slugifying the device name and entity name. For a radio named "My Radio", entities look like `binary_sensor.my_radio_connected` and `event.my_radio_messages`. For a repeater named "Hilltop", `sensor.hilltop_battery_voltage`. For a contact named "Alice", `device_tracker.alice`. You can rename entities in HA's UI without affecting the integration.

MQTT topic paths use the 12-character node ID (first 12 hex characters of the public key). For example:

- Local radio health: `meshcore/<radio_node_id>/health`
- Repeater telemetry: `meshcore/<repeater_node_id>/telemetry`
- Contact GPS: `meshcore/<contact_node_id>/gps`
- Message events: `meshcore/<radio_node_id>/events/message`

## What Appears When

- Always created: the local radio device and its entities
- Created when selected in the HA integration: tracked repeater devices and tracked contact device trackers
- Populated only after data exists: contact GPS trackers need an advert with GPS or a GPS reading in collected LPP telemetry; repeater sensors need telemetry, although cached repeater telemetry is replayed on startup when available
- Message event entity: always created once the HA integration is enabled for a connected radio

## Common Automations

### Low repeater battery alert

Notify when a tracked repeater's battery drops below a threshold.

**GUI:** Settings > Automations > Create > Numeric state trigger on `sensor.<repeater_name>_battery_voltage`, below `3.8`, action: notification.

**YAML:**
```yaml
automation:
  - alias: "Repeater battery low"
    trigger:
      - platform: numeric_state
        entity_id: sensor.hilltop_battery_voltage
        below: 3.8
    action:
      - service: notify.mobile_app_your_phone
        data:
          title: "Repeater Battery Low"
          message: >-
            {{ state_attr('sensor.hilltop_battery_voltage', 'friendly_name') }}
            is at {{ states('sensor.hilltop_battery_voltage') }}V
```

### Radio offline alert

Notify if the radio has been disconnected for more than 5 minutes.

**GUI:** Settings > Automations > Create > State trigger on `binary_sensor.<radio_name>_connected`, to `off`, for `00:05:00`, action: notification.

**YAML:**
```yaml
automation:
  - alias: "Radio offline"
    trigger:
      - platform: state
        entity_id: binary_sensor.myradio_connected
        to: "off"
        for: "00:05:00"
    action:
      - service: notify.mobile_app_your_phone
        data:
          title: "MeshCore Radio Offline"
          message: "Radio has been disconnected for 5 minutes"
```

### Alert on any message from a specific room

Trigger when a message arrives in a specific channel. Two approaches:

#### Option A: Scope filtering (fully GUI, no template)

If you only care about one room, configure the HA integration's message scope to "Only listed channels" and select that room. Then every event fire is from that room.

**GUI:** Settings > Automations > Create > State trigger on `event.<radio_name>_messages`, action: notification.

**YAML:**
```yaml
automation:
  - alias: "Emergency channel alert"
    trigger:
      - platform: state
        entity_id: event.myradio_messages
    action:
      - service: notify.mobile_app_your_phone
        data:
          title: "Message in #emergency"
          message: >-
            {{ trigger.to_state.attributes.sender_name }}:
            {{ trigger.to_state.attributes.text }}
```

#### Option B: Template condition (multiple rooms, one integration)

Keep scope as "All messages" and filter in the automation. The trigger is GUI, but the condition uses a one-line template.

**GUI:** Settings > Automations > Create > State trigger on `event.<radio_name>_messages` > Add condition > Template > enter the template below.

**YAML:**
```yaml
automation:
  - alias: "Emergency channel alert"
    trigger:
      - platform: state
        entity_id: event.myradio_messages
    condition:
      - condition: template
        value_template: >-
          {{ trigger.to_state.attributes.channel_name == '#emergency' }}
    action:
      - service: notify.mobile_app_your_phone
        data:
          title: "Message in #emergency"
          message: >-
            {{ trigger.to_state.attributes.sender_name }}:
            {{ trigger.to_state.attributes.text }}
```

### Alert on DM from a specific contact

**YAML:**
```yaml
automation:
  - alias: "DM from Alice"
    trigger:
      - platform: state
        entity_id: event.myradio_messages
    condition:
      - condition: template
        value_template: >-
          {{ trigger.to_state.attributes.message_type == 'PRIV'
             and trigger.to_state.attributes.sender_name == 'Alice' }}
    action:
      - service: notify.mobile_app_your_phone
        data:
          title: "DM from Alice"
          message: "{{ trigger.to_state.attributes.text }}"
```

### Alert on messages containing a keyword

**YAML:**
```yaml
automation:
  - alias: "Keyword alert"
    trigger:
      - platform: state
        entity_id: event.myradio_messages
    condition:
      - condition: template
        value_template: >-
          {{ 'emergency' in trigger.to_state.attributes.text | lower }}
    action:
      - service: notify.mobile_app_your_phone
        data:
          title: "Emergency keyword detected"
          message: >-
            {{ trigger.to_state.attributes.sender_name }} in
            {{ trigger.to_state.attributes.channel_name or 'DM' }}:
            {{ trigger.to_state.attributes.text }}
```

### Track a contact on the HA map

No automation needed. Once a contact is selected for GPS tracking, their `device_tracker` entity automatically appears on the HA map. Go to **Settings > Dashboards > Map** (or add a Map card to any dashboard) and the tracked contact will show up when they advertise their GPS position.

### Dashboard card showing repeater battery

Add a sensor card to any dashboard:

```yaml
type: sensor
entity: sensor.hilltop_battery_voltage
name: "Hilltop Repeater Battery"
```

Or an entities card for multiple repeaters:

```yaml
type: entities
title: "Repeater Status"
entities:
  - entity: sensor.hilltop_battery_voltage
    name: "Hilltop"
  - entity: sensor.valley_battery_voltage
    name: "Valley"
  - entity: sensor.ridge_battery_voltage
    name: "Ridge"
```

### Full monitoring dashboard with message feed

This example creates a dashboard with repeater vitals, a live message feed, and a network activity graph. Replace the three slug values below to match your setup - find your entity IDs in **Settings > Devices & Services > MQTT**.

```yaml
# ┌─────────────────────────────────────────────────────┐
# │  Replace these three values to match your entities  │
# │                                                     │
# │  radio_slug:    the prefix on your radio sensors    │
# │                 e.g. sensor.MYRADIO_noise_floor     │
# │  repeater_slug: the prefix on your repeater sensors │
# │                 e.g. sensor.HILLTOP_battery_voltage  │
# │  message_event: your message event entity ID        │
# │                 e.g. event.MYRADIO_messages          │
# └─────────────────────────────────────────────────────┘
#
#   radio_slug:    myradio
#   repeater_slug: hilltop
#   message_event: event.myradio_messages
```

**Step 1 - Dashboard YAML** (Settings > Dashboards > Add > edit in YAML):

```yaml
views:
  - title: MeshCore
    icon: mdi:radio-tower
    cards:
      - type: entities
        title: Hilltop - Current                     # ← repeater name
        state_color: true
        entities:
          - entity: sensor.hilltop_battery_voltage    # ← repeater_slug
            name: Battery
          - entity: sensor.hilltop_noise_floor        # ← repeater_slug
            name: Noise Floor
          - entity: sensor.hilltop_last_rssi          # ← repeater_slug
            name: Last RSSI
          - entity: sensor.hilltop_last_snr           # ← repeater_slug
            name: Last SNR
          - entity: sensor.hilltop_uptime             # ← repeater_slug
            name: Uptime
          - entity: sensor.hilltop_packets_received   # ← repeater_slug
            name: Packets Rx
          - entity: sensor.hilltop_packets_sent       # ← repeater_slug
            name: Packets Tx

      - type: statistics-graph
        title: Battery Voltage
        entities:
          - sensor.hilltop_battery_voltage            # ← repeater_slug
        stat_types: [mean, min, max]
        days_to_show: 7
        period: hour

      - type: statistics-graph
        title: Noise Floor
        entities:
          - sensor.hilltop_noise_floor                # ← repeater_slug
        stat_types: [mean, min, max]
        days_to_show: 7
        period: hour

      - type: markdown
        title: Message Feed (Last 10)
        content: |
          {% for i in range(1, 11) %}
          {% set msg = states('input_text.meshcore_msg_' ~ i) %}
          {% if msg and msg not in ['unknown', '', 'unavailable'] %}
          {{ msg }}

          {% endif %}
          {% endfor %}
          {% if states('input_text.meshcore_msg_1') in ['unknown', '', 'unavailable'] %}
          *No messages yet.*
          {% endif %}

      - type: statistics-graph
        title: Overall Packets Received
        entities:
          - sensor.myradio_packets_received           # ← radio_slug
        stat_types: [change]
        days_to_show: 7
        period: hour
```

**Step 2 - Message feed helpers**: create 10 text helpers named `MeshCore Msg 1` through `MeshCore Msg 10` (Settings > Helpers > Add > Text). These act as a rolling buffer for the Markdown card above.

**Step 3 - Message feed automation** (Settings > Automations > Create > edit in YAML):

```yaml
alias: MeshCore Message Feed Buffer
description: Rolling buffer of recent mesh messages for dashboard display
mode: queued
max: 10
triggers:
  - trigger: state
    entity_id: event.myradio_messages               # ← message_event
actions:
  - action: input_text.set_value
    target:
      entity_id: input_text.meshcore_msg_10
    data:
      value: "{{ states('input_text.meshcore_msg_9') }}"
  - action: input_text.set_value
    target:
      entity_id: input_text.meshcore_msg_9
    data:
      value: "{{ states('input_text.meshcore_msg_8') }}"
  - action: input_text.set_value
    target:
      entity_id: input_text.meshcore_msg_8
    data:
      value: "{{ states('input_text.meshcore_msg_7') }}"
  - action: input_text.set_value
    target:
      entity_id: input_text.meshcore_msg_7
    data:
      value: "{{ states('input_text.meshcore_msg_6') }}"
  - action: input_text.set_value
    target:
      entity_id: input_text.meshcore_msg_6
    data:
      value: "{{ states('input_text.meshcore_msg_5') }}"
  - action: input_text.set_value
    target:
      entity_id: input_text.meshcore_msg_5
    data:
      value: "{{ states('input_text.meshcore_msg_4') }}"
  - action: input_text.set_value
    target:
      entity_id: input_text.meshcore_msg_4
    data:
      value: "{{ states('input_text.meshcore_msg_3') }}"
  - action: input_text.set_value
    target:
      entity_id: input_text.meshcore_msg_3
    data:
      value: "{{ states('input_text.meshcore_msg_2') }}"
  - action: input_text.set_value
    target:
      entity_id: input_text.meshcore_msg_2
    data:
      value: "{{ states('input_text.meshcore_msg_1') }}"
  - action: input_text.set_value
    target:
      entity_id: input_text.meshcore_msg_1
    data:
      value: >-
        {{ as_timestamp(trigger.to_state.last_changed) |
        timestamp_custom('%-I:%M %p') }} |
        **{% if trigger.to_state.attributes.channel_name %}{{
        trigger.to_state.attributes.channel_name }}{% else %}DM{% endif %}** |
        {{ trigger.to_state.attributes.sender_name or 'Unknown' }}:
        {{ (trigger.to_state.attributes.text or '')[:180] }}
```

> **Mesh text is untrusted.** `sender_name`, `text` and contact names reach Home Assistant exactly as they were received over the air, and any node in range can pick its own name and message. The Markdown card above renders them as markdown, so a message can add its own formatting, links or images to the feed. Never show these values in a custom card or panel that builds HTML from them without escaping: that is how the [MeshCore XSS in Home Assistant](https://mxsasha.eu/posts/meshcore-xss-home-assistant/) worked.

## Troubleshooting

### Devices don't appear in HA

- Verify the MQTT integration is configured in HA (**Settings > Devices & Services > MQTT**) and shows "Connected"
- Verify RemoteTerm's HA integration shows "Connected" (green dot)
- Check that both HA and RemoteTerm are using the same MQTT broker
- Subscribe to discovery topics to verify messages are flowing:
  ```
  mosquitto_sub -h <broker> -t 'homeassistant/#' -v
  ```

### Stale or duplicate devices

If you see unexpected devices (e.g. a generic "MeshCore Radio" alongside your named radio), clear the stale retained messages:
```
mosquitto_pub -h <broker> -t 'homeassistant/binary_sensor/meshcore_unknown/connected/config' -r -n
mosquitto_pub -h <broker> -t 'homeassistant/sensor/meshcore_unknown/noise_floor/config' -r -n
```

### Repeater sensors show "Unknown" or "Unavailable"

Repeater telemetry only updates when collected. Trigger a manual fetch by opening the repeater's dashboard in RemoteTerm and clicking "Status", or wait for the next auto-collect cycle (~8 hours).

If RemoteTerm already has cached telemetry for that repeater, it republishes the last known values on startup. If the sensors are still unknown or unavailable, it usually means no telemetry has ever been collected for that repeater yet.

### Contact device tracker shows "Unknown"

The contact's GPS position only updates when RemoteTerm hears an advertisement from that node that includes GPS coordinates. If the contact's device doesn't broadcast GPS or hasn't advertised recently, the tracker will show as unknown.

### Entity is "Unavailable"

Radio health entities have a 120-second expiry. If RemoteTerm stops sending health updates (e.g. it's shut down or loses connection to the broker), HA marks the entities as unavailable after 2 minutes. Restart RemoteTerm or check the broker connection.

## Removing the Integration

Disabling or deleting the HA integration in RemoteTerm's settings publishes empty retained messages to all discovery topics, which removes the devices and entities from HA automatically.

## Local Test Environment

For local development, RemoteTerm includes a helper that starts Mosquitto and Home Assistant with MQTT preconfigured:

```bash
./scripts/setup/start_ha_test_env.sh
```

That gives you:

- Home Assistant at `http://localhost:8123`
- Mosquitto at `localhost:1883`
- A pre-created HA MQTT integration using that broker

To watch all MQTT traffic during testing:

```bash
docker exec ha-test-mosquitto mosquitto_sub -h 127.0.0.1 -t '#' -v
```

To stop and clean up:

```bash
./scripts/setup/stop_ha_test_env.sh --clean
```

## MQTT Topics Reference

Runtime/state topics (where data is published):

| Topic | Content | Update frequency |
|-------|---------|-----------------|
| `meshcore/{node_id}/health` | `{"connected": bool, "noise_floor_dbm": int, "battery_volts": float, ...}` (also `uptime_secs`, `last_rssi`, `last_snr`, `tx_air_secs`, `rx_air_secs`, `packets_recv`, `packets_sent`) | Every 60s |
| `meshcore/{node_id}/telemetry` | `{"battery_volts": float, ...}` | ~8h or manual |
| `meshcore/{node_id}/snmp` | `{"free_heap": int, "wifi_rssi": int, ...}` (the values the node served, keys as in `app/snmp/mib.py`) | Every good SNMP poll |
| `meshcore/{node_id}/gps` | `{"latitude": float, "longitude": float, ...}` | On advert |
| `meshcore/{node_id}/events/message` | `{"event_type": "message_received", ...}` | On message |

Discovery topics (entity registration, under `homeassistant/`):

| Pattern | Entity type |
|---------|------------|
| `homeassistant/binary_sensor/meshcore_<node_id>/connected/config` | Radio connectivity |
| `homeassistant/sensor/meshcore_<node_id>/noise_floor/config` | Noise floor sensor (radio and repeaters) |
| `homeassistant/sensor/meshcore_<node_id>/battery_voltage/config` | Repeater battery |
| `homeassistant/sensor/meshcore_<node_id>/*/config` | Other radio, repeater, and LPP sensors |
| `homeassistant/sensor/meshcore_<node_id>/snmp_*/config` | SNMP sensors of a tracked repeater with SNMP set up |
| `homeassistant/device_tracker/meshcore_<node_id>/config` | Contact GPS tracker |
| `homeassistant/event/meshcore_<node_id>/messages/config` | Message event entity |

The `{node_id}` is always the first 12 characters of the node's public key, lowercased.
