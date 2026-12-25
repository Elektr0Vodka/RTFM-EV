# Packet tools

The **Packet tools** group in the sidebar: Packets, Trace and Mesh Discovery.

Per-screen detail: User Guide section Tools ([English source](../../frontend/src/content/manual/en.md#tools)).

## Packets

One page with three tabs. Each has its own address: `#packets` (Live feed), `#packets/history` and `#packets/analyze`. The older addresses of the three separate pages still open their tab.

- **Live feed:** every packet as it arrives, decoded.
- **History:** every stored packet, with search, CSV export and a pcapng export for Wireshark with the MeshCore dissector. How far back it reaches depends on raw packet retention ([Data retention](../backup-and-upgrade.md#data-retention)).
- **Analyze:** paste a packet as hex to decode it.

**Source** on the Live feed and History shows the packets of your own radio (always the start), of your [LAN observers](../integrations/lan-observers.md#packets), or both. Packets of LAN observers cannot be selected or exported, and their details offer nothing that sends, shares or looks up the packet. With [Viewpoints](../integrations/lan-observers.md#viewpoints) on, the switch in the top bar takes the place of **Source**.

![Packets, History tab: stored adverts and channel messages with their path, SNR, RSSI and raw bytes](../images/packets-history.png)

Live feed and History filter on packet type, path width and route (Flood, TransportFlood, Direct, TransportDirect; tick Flood and TransportFlood for both). The Live feed's filters also have **Hide malformed**.

Decoding of packets from other firmware and apps:

- Packets with another header version show as **OtherVersion**.
- meshcore_fuota firmware update packets show as **FUOTA** with their fields decoded.
- MeshCoreNG Location and Atlas, CubeCell discovery responses, and RAW_CUSTOM frames from MeshCore SAR, SigurdOS and the Reticulum MeshCore interface are named.
- A channel datagram RTFM-EV does not decode is named after the project it belongs to (for example "MCO Advanced data").
- With an OpenHop radio, each packet shows the policy rule that decides it; see [Protection](protection.md#spam-guard-on-an-openhop-radio).
- With meshcomod Full capture on, damaged frames show with **Show damaged frames**; see [meshcomod](contacts-and-radio.md#meshcomod-dmc-ev-firmware).

**Who heard this,** in every packet breakdown: the packet hash, links to its page on your analyzer sites (Settings > Data and storage > External analyzers), and on request the analyzer's observers that received the same packet, with region, time, RSSI and SNR. Which analyzer is asked is set under Settings > Data and storage > External analyzers (meshcore-analyzer.eu by default).

## Trace

Build a loop of repeaters and trace it back to your radio; results show the SNR per hop and a small map. The **Antenna test** tab traces nearby repeaters directly and saves a TX/RX SNR report per antenna, so you can compare antennas. Both transmit over RF.

The **Records** tab scores every trace that came home, on six boards: longest distance, farthest node, longest single leg, most hops, weakest link that still worked, and largest loop. It only reads stored traces and never sends one.

- Counted: path traces, antenna test traces and direct traces from a chat, from any radio this server has used. Traces run before this feature were not stored.
- A hop is a repeater the trace passed, so an out-and-back over three repeaters is 5 hops and 6 legs.
- Distances use the position each node has now (including [hand-set locations](contacts-and-radio.md)); a deleted contact keeps the position it had when the trace ran. Your radio counts at the position it had then.
- With an unknown position for the radio or any hop (always the case for a custom prefix), a trace is left out of longest distance, farthest node, longest leg and largest loop. The tab says how many.
- A trace that uses a link twice in the same direction does not count for longest distance, most hops and largest loop.
- Largest loop is the biggest single loop inside the trace; walking out and back over the same links encloses nothing.
- On a tie the oldest trace keeps the record. Deleting a trace hands its records to the next best.

## Mesh Discovery

**Discover repeaters**, **Discover sensors** or **Discover both** sends a short discovery request over RF and lists the nodes that answer. **Discover regions** asks nearby repeaters which regions they flood, so you can add them to Known regions. **Direct (0 hop)** and **Flood** advert buttons send your own advert.
