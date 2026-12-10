# TAK, SAR and tracker apps

RTFM-EV reads the positions and messages of ATAK, MeshCore SAR and MeshCoreNG trackers that travel over MeshCore, and can feed the positions it knows to ATAK or WinTAK.

## See ATAK users in RTFM-EV

The ATAK plugin for MeshCore ([TAK-MESHCORE](https://github.com/atakmaps/TAK-MESHCORE)) talks on a private channel named `ATAK_DATA`. Its key is published in the plugin's source. Add it as a private channel:

- Name: `ATAK_DATA`
- Key: `A3741E6A529CCF31D04B89FE1763B82D`

RTFM-EV then decodes what the ATAK users send: positions go to the map's **Trackers** overlay, GeoChat lines appear in the channel, and shared map objects show as pins. If the ATAK users set an encryption passphrase in the plugin, their traffic cannot be read; it is only counted, and the Trackers overlay says how many messages could not be read.

MeshCore SAR `S:` markers show as location cards, and its fast-GPS beacons as tracker positions; the beacons are decoded on any channel you have added.

## MeshCoreNG trackers

MeshCoreNG GPS trackers send their position reports on a channel with a fixed key and no name. To see them, add a private channel with any name and this key:

- Key: `5F303AC5075F800F0F47113199D51053`

Their reports then show on the **Trackers** overlay with the node's name. The older MeshCoreNG Location packets (payload type 0x0D) are not encrypted and show there without a channel.

These decoders were written from the source of the projects and have not been checked against captured traffic yet.

## Feed ATAK or WinTAK from RTFM-EV

Set `MESHCORE_TAK_STREAM_ENABLED=true` and restart. RTFM-EV then listens on TCP port 8088 (`MESHCORE_TAK_STREAM_PORT`) and streams Cursor-on-Target events: your positioned nodes (heard in the last hour), ATAK, SAR and MeshCoreNG trackers and MeshCore TEAM beacons (last 15 minutes), and ATAK map objects. A client gets everything on connect and again every 30 seconds, plus new trackers as they are decoded. Whatever a client sends is ignored; nothing reaches the mesh.

- **Docker:** publish the port next to the web port:

  ```yaml
  ports:
    - "8000:8000"
    - "8088:8088"
  environment:
    MESHCORE_TAK_STREAM_ENABLED: "true"
  ```

- In ATAK or WinTAK, add a network input (streaming input) with protocol **TCP**, the RTFM-EV host as address and port 8088. The menu path differs between versions; look for the inputs list in the network settings.
- **Settings > Integrations > TAK Stream** shows whether it runs and how many clients are connected.

The stream has no password and no encryption, and it carries node and tracker positions. Keep the port on a trusted network and never expose it to the internet. At most 16 clients can connect; a client that stops reading is disconnected.

With [several radios](../multiple-radios.md), the gateway does not pass `MESHCORE_TAK_STREAM_*` on to the radios, because they would all try to open the same port. To stream a radio, set `MESHCORE_TAK_STREAM_ENABLED=true` and its own `MESHCORE_TAK_STREAM_PORT` in that radio's `env` in `data/radios.json`, and publish each port.
