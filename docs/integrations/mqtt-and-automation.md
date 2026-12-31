# MQTT, webhooks and other integrations

Open **Settings > Integrations**, block **MQTT and automation**, and choose **Add integration**. Each integration can be switched on and off on its own and has its own **Message scope**: all messages, none, only listed channels and contacts, or all except listed ones.

On Windows, start the server with `--loop asyncio:SelectorEventLoop` when you use any MQTT integration, or MQTT connections fail ([details](../troubleshooting.md#mqtt-does-not-connect-on-windows)).

| Type | What it does |
|---|---|
| **Private MQTT** | Forwards messages to your own broker, raw and/or decrypted. Decrypted messages are sent in plain text, so use a broker you trust. |
| **Home Assistant MQTT Discovery** | Devices and entities in Home Assistant. See [Home Assistant MQTT discovery](home-assistant.md). |
| **Community MQTT/meshcoretomqtt** | A raw packet feed for community aggregators, so your radio acts as an observer. Regional presets are built in (about 30, for example MeshRank, MeshMapper and the DutchMeshCore collectors). **Publish packets** picks the payload types to send (none ticked sends all). Packets heard while the broker is out of reach are kept (500 by default) and sent with the time they were heard once the connection is back. **Show the broker's refusal messages** reads the broker's error topic for your node, for brokers that publish one. When your radio [measures the frequency error](../features/contacts-and-radio.md#dmc-companion-firmware-frequency-error), the DutchMeshCore collectors and meshcore-analyzer.eu get it as `freq_error`; other brokers do not. With the [host repeater](../features/protection.md#host-repeater) on, it can also publish the DMC observer `filter` and `neighbors` topics. |
| **Webhook** | Decrypted messages to a URL, optionally signed. |
| **Apprise** | Messages to Discord, Telegram, email and many other services. |
| **Amazon SQS** | Raw or decrypted packets to a queue. |
| **Map upload** | Uploads heard repeaters and room servers to map.meshcore.io or a compatible endpoint, with a dry-run mode and an optional geofence. Only adverts whose signature fits are sent, each node at most once an hour and at most 600 uploads an hour in all. |
| **Observer poll readings** | Receive only: signed repeater telemetry published by DMC observer poll firmware. See below. |

The Meshcomod contact's chat is never sent to any integration. Mesh text is untrusted: if a receiving system shows names or messages as HTML, it must escape them.

With [several radios](../multiple-radios.md), integrations are set up per workspace.

## Apprise

Enter one [Apprise URL](https://github.com/caronc/apprise/wiki#supported-notifications) per line. The message scope picks which channels and contacts are sent.

- **Only channel messages that mention me** (off by default): a channel message is sent only when it contains `@[your radio name]`, in any case. It uses the radio's current name and the same match as the unread mention flag, so reactions do not count. While no radio name is known, no channel messages are sent. Direct messages are not affected.
- **Delivery:** each URL is sent and retried on its own (3 attempts), so one failing service does not repeat the alert on the others.
- **Errors:** a URL that Apprise refuses, or that stays unreachable, shows as an error on the integration. URLs hold tokens, so errors and logs name them by position and scheme only, for example `URL 2 (tgram://)`.

## Observer poll readings

Observer repeaters running the DMC / agessaman poll firmware (testing channel only) log in to nearby repeaters as a guest, read their battery, temperature and status, and publish each reading over MQTT, signed with the observer's own key. RTFM-EV can read those messages and add them to the repeater telemetry history, so a repeater's charts fill in even when your own radio never polls it. It never transmits for this.

Add it with **Add integration > Observer poll readings**:

| Field | Meaning |
|---|---|
| Broker host, port, transport, user, password, TLS | The broker the observers publish to (often your own broker in the firmware's Local mode) |
| Topic prefix | Default `meshcore` |
| Region (IATA) | Three letters, or blank for every region |
| Only these observers | Optional observer public keys, one per line. Blank accepts any observer whose signature verifies |

Topics: `<prefix>/<IATA or +>/+/telemetry` (readings) and `<prefix>/<IATA or +>/+/pollkey` (the retained polling-key binding).

A reading is stored only when all of these hold:

- the JSON is strict (no duplicate keys, `NaN` or `Infinity`) and every signed field has its exact shape, with temperature and SNR at one decimal at most;
- the Ed25519 signature by the observer's key over `corescope-reading/v2|...` verifies (readings from builds that signed `corescope-reading/v1` are refused);
- `sampled_at` is at most an hour old and at most 300 s ahead of this host's clock;
- it is newer than the last stored reading from that observer for that repeater;
- the repeater is a repeater or room server in your contacts.

Each stored point is marked as an observer poll in the telemetry chart tooltip, with the observer's name, its SNR and RSSI to the repeater, the login access the repeater granted, and whether the polling key in the reading matched a binding that verified with both the observer key and the polling key. The integration editor lists every observer seen, its reading count and its binding state.

What a valid signature proves: the observer holding that key published these values. It does not prove the repeater measured them. The standard is a draft ([CoreScope#2502](https://github.com/Kpa-clawbot/CoreScope/issues/2502)); RTFM-EV reads only its core (readings and bindings), not claims or the HTTP extension.
