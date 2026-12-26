# Network and assets

The **Network and assets** group in the sidebar: Fleet, SNMP and Network Scan. These pages work over your LAN or from stored data; the SNMP and Network Scan pages never use the radio.

Per-screen detail: User Guide section Tools ([English source](../../frontend/src/content/manual/en.md#tools)).

## Fleet

An asset register with one row per device you look after: your own label, organisation and hardware serial, model, role, Wi-Fi and Bluetooth MAC, who has it, the site, a status (in stock, deployed, maintenance, lost, stolen, retired) and notes.

- An asset can carry a node's public key. It then shows that node's name, type, last seen time and position, and what the node last reported: battery, temperature and firmware.
- Add nodes from their contact page, or all nodes you own in one go. Search, filter, sort, and export as CSV or JSON.
- Each asset has a **log** (maintenance, failures, placement, notes; status and holder changes are logged for you).
- **Needs attention** marks lost and stolen devices, and deployed nodes that went silent, run low on battery, or report a firmware other than their target.

All of that comes from data already stored. The register never asks a node anything and never uses the radio.

![The Fleet register: assets with status, serial, model, site, last seen and battery](../images/fleet.png)

### Config files

Each asset keeps its **config files**: the file the Dutch MeshCore toolbox saves for a repeater or room server, or the Settings > Radio export of a companion.

- View one by section, compare two, export it again as a file the toolbox reads, and make **templates** with variables to create a config for another asset.
- Compare a config with what its node last reported (the repeater panes you opened and its SNMP polls, as stored) to see where they differ.
- **Secrets** (the private key, the guest password, and on DMC observer firmware the Wi-Fi password, the alert key, the SNMP community and the broker passwords and tokens) are taken out of a file before it is stored. With the [key vault](#fleet-key-vault) unlocked they go into the vault, labelled like `config vars/prv.key`; with the vault off or locked they are dropped and the page says how many. A stored config never holds a secret.
- **Export with secrets** needs the vault unlocked, writes the secrets in plain text, and is logged as `config_exported`. An export without secrets leaves those keys out. The toolbox still reads it, but when you save such a file to a device there, the toolbox treats a missing alert key as empty and a missing SNMP community as `public`.

### Configs over a USB cable

An asset's config block can read a repeater or room server that is plugged into the PC you use, and apply a stored config to it. The browser opens the USB port (Web Serial) and talks to the device's command line; the server only turns the answers into a config file and a stored config into commands. The server never opens a port itself, and nothing goes over the radio of this app. Companions are not read or written this way: they have no such command line.

It needs **Chrome or Edge** on a desktop (Firefox and Safari have no Web Serial), a **secure page** (`http://localhost:8000` on the PC the device is plugged into, or HTTPS from another PC; that way was not tried), and a **free port** (close the toolbox and any serial monitor).

- **Read** asks the device who it is (`ver`, `board`, role, public key), then every CLI variable its firmware version has, then the packet filter, region, hardware and observer (MQTT) settings where the device answers. The result is a file in the toolbox format. **Store as a snapshot** keeps it with the asset whose public key the device has (an asset without a public key can take the device's when you tick that), with the same secret rules as an imported file.
- **Apply** reads the device again and shows every setting that differs, the commands in order, and the settings it leaves out with the reason. Nothing is sent until you tick that you checked the commands. It sends one command, reads that setting back, checks it, and goes on; at the first unexpected answer it stops. The outcome is written to the asset's log as "Config applied".

Rules that always hold:

- The private key and the radio settings (frequency, bandwidth, SF, CR, one `set radio` command) are only written with their own tick, off every time.
- A device with another public key than the asset's is refused, unless the config holds this asset's own private key and the private key tick is on: then the device takes the asset's identity after its next restart.
- A secret is only written while the key vault is unlocked. On screen and in the log it is `********`; using vault secrets for an apply is logged as `config_apply_planned`.
- Only `ver`, `board`, `get`, `set` (not `set freq`), `filter` and `region` (`home`, `default`, `save`) are ever sent. Never `erase`, `reboot` or an advert.
- The region tree is not changed (the command line can only do that by removing every region first); use the Regions pane or the toolbox. The home and default region are set when that region is already in the device's tree.
- Some settings (radio, private key, Wi-Fi, SNMP) take effect after a restart. The app does not restart the device, because a node that starts sends an advert; restart it yourself.

### Web config on the LAN (DMC observer)

**Web config (LAN)** reads and sets a DMC observer through its web config page. Here the server, not the browser, talks to the observer at the LAN address you type.

- It needs the key vault on and unlocked, with the node's admin password stored in it (kind "admin password").
- Before each call it checks the address (only 10/8, 172.16/12, 192.168/16 and fc00::/7; a name must resolve to those only), that the web config is in LAN mode, and that the node's public key starts with the node id it reports.
- **Read** stores only what the web config shows, which is not a full backup. **Apply** sends each command as its own save, reads the setting back and stops at the first unexpected answer. What the web config cannot set (private key, guest password, packet filter, region, hardware, alerts, owner info) is listed and left out, and a password it hides is only set when the node has none. The node is never told to restart.
- **Start web config** and **Stop web config** each send one command over the radio to the node, after a second click; log in to the node on its repeater page first. On an observer without Wi-Fi settings, starting opens its setup access point, which has no login, and LAN mode keeps running until you stop it.
- The web config is plain HTTP: the admin password crosses your LAN unencrypted.

### Onboard a device

**Onboard a device** walks a new repeater or room server through the steps above in one flow: read the device, find its asset by public key or create one, store a "before" snapshot, make a wanted config from a template, apply it, read back and compare, then set the status and log it. A new device can keep its own key or get a new one from the key vault (vault unlocked). With a new key, the apply needs the private key tick, and the device only takes the new identity after you restart it; its old settings are not stored on the asset, because they belong to the old key.

USB configs, web config and onboarding were built and tested against recorded device answers, not on a real device yet. Try them on a spare device first, never on the radio this app runs on.

### Fleet key vault

Off by default. `MESHCORE_FLEET_VAULT_ENABLED=true` switches on the key vault of the fleet register. Without it the vault does not exist in the app: its section is hidden and its API answers 403.

The vault stores private keys and passwords of your assets in the database, encrypted. The first time you open it you set a passphrase. Unlocking gives the browser tab a session that ends after 15 minutes without use, when you lock it, and when the server restarts. A value is only sent to the browser when you press **Reveal**, and every reveal, failed unlock, export and key generation is written to the vault's audit log with the address it came from.

Read this before you switch it on:

- **A forgotten passphrase cannot be recovered.** Without it the stored secrets are lost. Keep an export file or the passphrase somewhere safe.
- **Use HTTPS.** Over plain HTTP the passphrase and every revealed secret cross your network unencrypted. The app warns when the page is not secure; it does not refuse.
- **There are no user accounts.** Anyone who can reach the app and knows the passphrase can open the vault, and the audit log records an address, not a person (with Basic auth on, also the user name).
- **While unlocked, the key is in the server's memory.** Someone with access to the host can read it.
- **The database and its backups then hold encrypted private keys.** They are only as safe as the passphrase. Unlocking is slow and memory-hungry on purpose (256 MiB, about a second on a desktop PC, longer on a small board), which slows down guessing.
- **Without the vault, the radio's own private key is never written to disk.** A key you store in the vault is.

**Export and import.** **Export** writes a file with every secret, encrypted under a passphrase you choose for that file. **Import** stores those secrets with the assets that have the same public key or organisation serial; entries without such an asset are skipped. An ordinary database backup also carries the vault and opens with the vault's own passphrase.

**Key generation.** For an asset without a public key, the vault can make a new key pair. You can ask for the first hex characters you want, and that the first one or two bytes are not used by any node you know, which avoids path hash collisions. The private key goes into the vault and the public key onto the asset. Nothing is sent to a radio: to put the key on a device, reveal it and enter it on the device (for the connected radio, Settings > Radio).

With [several radios](../multiple-radios.md), each radio has its own database and so its own vault and passphrase. This follows from the storage layout and was not tested with multi-radio on.

## SNMP

SNMP polling over your LAN of observer firmware nodes (repeaters and room servers) and meshcomod companions. Type an IP address or host name on a contact's **SNMP (LAN)** card and read radio, MQTT, memory and Wi-Fi values without using RF.

- Newer DMC observer firmware adds battery, MCU temperature, reset reason, duplicates, duty cycle, error flags, duty gate, packet filter drops and neighbours; a meshcomod companion adds its clients, contacts, channels and receive filter totals. Values a node does not serve are hidden.
- **Use as telemetry** lets a node's SNMP readings count as its telemetry (map popup and overlay, Fleet health, repeater telemetry history, Home Assistant), with RF telemetry only as a fallback while SNMP stops answering. The card also shows whether the node's clock is NTP synced.
- The **SNMP** page lists every node with SNMP set up in one sortable table, with failing polls marked and **Poll now** / **Poll all now**. Each node has its own page with every value it serves (on desktop laid out as a dashboard: traffic table, filter drops as bars, settings as chips) and graphs over a time range you choose (counters as rates or totals, reboots listed with their reset reason).
- DMC dev builds from 26 December 2026 or later (the released v1.19.0.1 does not have them) add the counters of two packet filter rules, **made-up hops** (list size, run, drops) and the **airtime gate** (on/off, limit in percent of an hour, neighbours at the limit, drops). They show as drop counts with the other filter rules, plus their settings. **off** means an empty list or a disabled gate; **unknown** means the node does not report the value, which is not the same as 0. With these rules on, a repeater relays less than it hears, so missing relays of channel messages or adverts can be the filter and not a radio problem. These seven values are not sent to Home Assistant or any other broker.
- Stored polls follow the telemetry retention setting.

To let a monitoring system poll RTFM-EV itself over SNMP, see [SNMP agent](../integrations/snmp-agent.md).

## Network Scan

Find MeshCore devices on your local network, from the server, never over RF.

- **SNMP** (on by default) finds observer repeaters, room servers and meshcomod companions.
- The opt-in **app port check** (companion protocol, TCP 5000) finds any MeshCore device with WiFi app access and names its role, model and firmware. It disconnects an app that is using a stock WiFi companion, so it skips the radio this instance uses.
- The opt-in **web config check** reads a DMC observer's status page (HTTP 80, no login) while its config page runs, also with SNMP off.

Found devices link to their contact, and SNMP can be set up on that contact in one click. In the Home Assistant add-on the scan sees the add-on's own network, not your LAN.

## LAN Observers

Shows the status and settings of observer repeaters and room servers on your own network, read from your own MQTT broker. Off by default. Each observer has [a page of its own](../integrations/lan-observers.md#the-list-and-the-page-of-an-observer) with its state, what it heard, signal, history and settings. With **Read filter statistics** on, the page of a repeater also shows [what its packet filter dropped](../integrations/lan-observers.md#the-packet-filter-of-an-observer). With **Read packets** on, the packets they hear and send show on the [Packets page](packet-tools.md#packets), and with **Viewpoints** on you can look at Packets, the Node Map, the Contact manager and parts of Mesh Health [through an observer or several sources together](../integrations/lan-observers.md#viewpoints). RTFM-EV only reads: nothing goes to the broker, the mesh or an integration. Setup on both sides: [LAN observers](../integrations/lan-observers.md).
