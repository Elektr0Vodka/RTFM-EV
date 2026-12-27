# Troubleshooting and FAQ

The in-app User Guide has a short troubleshooting section too (**Tools > User Guide**, Troubleshooting). This page covers the server side.

## The page is blank or old after an upgrade

The server serves the built web interface from `frontend/dist`. After `git pull`, run `cd frontend && npm install && npm run build` and reload the page. See [Upgrade](install/source.md#upgrade).

## The page says the database is being updated

The new version is changing the database. Leave it running; the page opens the app by itself. See [An update with a database migration](backup-and-upgrade.md#an-update-with-a-database-migration). If the page says that the server does not answer, look in the server log.

## MQTT does not connect on Windows

Python's default Windows event loop does not work with the MQTT libraries. Add `--loop asyncio:SelectorEventLoop` to the uvicorn command. This also applies to Home Assistant MQTT discovery and community MQTT.

## The radio is not found

- Check the port name ([Find your serial port](install/source.md#find-your-serial-port)) and set `MESHCORE_SERIAL_PORT` instead of relying on auto-detection.
- Only one program can use a serial port. Close other MeshCore clients, serial monitors and the toolbox. A log line saying "possible serial port contention from another process" points at this.
- A companion radio on TCP takes one client at a time; stop other apps connected to it.
- In Docker, check the device mapping and use rootful Docker. See [Docker](install/docker.md).

## Bluetooth pairing

When the app cannot connect over Bluetooth it shows one of these messages:

- **The radio refused the Bluetooth PIN:** `MESHCORE_BLE_PIN` differs from the PIN set on the radio.
- **Pairing with the radio over Bluetooth failed:** the radio is off, out of range, or busy with another client such as a phone.
- **Pairing worked, but the Bluetooth connection failed:** the app tries again by itself, and that normally works.
- **Could not connect to the radio over Bluetooth:** any other failure. The server log has the details.

After a radio is reset or flashed, or its PIN changes, Linux can still hold the old pairing, and connecting keeps failing. The app never removes a pairing by itself. Remove it on the host (also when the app runs in Docker) and connect again:

```bash
bluetoothctl remove AA:BB:CC:DD:EE:FF
```

On Windows and macOS, remove the radio from the Bluetooth settings of the system.

## Messages on the radio never show up

By default the app relies on radio events plus the MeshCore library's automatic message fetch, and runs an hourly check. That check looks for messages left on the radio that never reached the app, and for channel slots that no longer match what the app expects. A mismatch shows as an error in the app and in the log.

If you see that error, or messages stay on the radio, start the server with `MESHCORE_ENABLE_MESSAGE_POLL_FALLBACK=true`. The check then runs every 10 seconds.

## "Some messages may be missing" after a reconnect

While RTFM-EV is not connected the radio keeps only a few messages (16 on most boards) and drops the oldest channel messages first. The warning shows when the radio's queue was full on connect. Keep the app connected to avoid it.

## Channel messages go out on the wrong channel

If channel sends seem to use the wrong channel slot, or another client changes the radio's channel slots underneath the app, start the server with `MESHCORE_FORCE_CHANNEL_SLOT_RECONFIGURE=true`. The app then writes the channel to the radio before every send. This adds about half a second per channel send.

## My channels are gone from the radio

RTFM-EV copies the channels it finds on the radio to its own database when it connects, and then clears the radio's channel slots. It loads a channel only when it sends. Another app on the same radio (a phone, or a second client on a radio that takes several connections) therefore does not see those channels while RTFM-EV is connected.

There are two options for this, both off by default, in Settings > Contacts and channels below the loadouts.

### Keep channels on the radio

The channels stay on the radio, so other apps see them also while RTFM-EV is connected. Turning it on or off counts from the next connect.

- To send, RTFM-EV uses the slot the channel is in. A channel that is not on the radio goes into a free slot first. Without a free slot, sending gives an error: remove a channel from the radio with another app, or turn the option off. Channels RTFM-EV loaded earlier for its own sends do make room.
- Every slot is read again right before a send, because another app can change it at any time. Between that last look and the send there is a gap of one radio command that RTFM-EV cannot close. If another app changes that same slot in exactly that moment, the message goes out on the other channel.
- When another app replaces a channel that RTFM-EV had loaded, and later puts that same channel back in that slot, RTFM-EV still counts the slot as its own. It may then use the slot for another channel when every slot is full.
- When the radio answers too slowly, a send stops after about 30 seconds with an error, and nothing is sent. Over TCP every slot is read before a channel that is not on the radio is loaded. With 40 slots and a second per answer that never fits in the time, so such a channel can then not be used.
- **Do not use this option on a radio that you share with other apps through a TCP proxy.** Such a proxy can pass on the answers meant for another app. RTFM-EV can then take an old answer about a slot for the current one, and a message can go out on another channel. With this option off, RTFM-EV loads the channel right before every send over TCP.
- The radio keeps received messages in a queue, by slot number. If a send puts another channel in a slot while a message for the old one still waits there, RTFM-EV recognises a text by the copy it already stored. Pictures and other channel data have no such check, so they can show up in the new channel as well. This only happens when all slots are in use, because otherwise a send takes a free slot.
- A channel you delete in RTFM-EV stays on the radio and does not come back in RTFM-EV until you add it again. A name you gave a channel in RTFM-EV stays too.
- Changes another app makes to the channels show up in RTFM-EV within an hour, or at the next connect.

### Put channels back when disconnecting

This one gets the channels back afterwards. RTFM-EV then remembers what was on the radio from its next connect on, and puts it back in the same slots before a planned disconnect.

- It works when you press **Disconnect** and when RTFM-EV shuts down normally. It cannot work when the Wi-Fi drops, the radio restarts or RTFM-EV crashes. The channels are then kept, and go back at the next planned disconnect.
- If another app puts a channel in a slot RTFM-EV needs for sending, RTFM-EV saves that channel first and puts it back at the disconnect too. When it cannot read the slot or save the channel, it does not send and gives an error.
- When putting channels back, a slot with another app's channel is not written. Your channel then goes to a free slot; without a free slot it stays saved.
- Turning the option on or off counts from the next connect. Turn it off while connected and the channels still go back if you press **Disconnect** or RTFM-EV shuts down during that same connection. A new connection with the option off drops the saved list, also when RTFM-EV reconnects by itself after the connection dropped. The channels are then no longer put on the radio, but they stay in RTFM-EV. So to get them back on the radio, press **Disconnect** first and turn the option off after that.
- RTFM-EV relies on the radio answering its own questions, in order. A TCP proxy that several apps share can also pass on the answers meant for another app, and RTFM-EV can then be wrong about what is in a slot. A channel can be missing from the list and be lost from the radio, or one that RTFM-EV loaded itself can end up on it. On a shared radio a message can also go out on another channel: when another app writes the slot between RTFM-EV loading its channel and sending. That can happen with this option off too.
- A channel you delete in RTFM-EV does not go back.
- With **Keep channels on the radio** on as well there is nothing to put back. A planned disconnect then only removes the channels RTFM-EV loaded for its own sends.
- A radio that does not answer cannot hold up the disconnect: the step takes at most 15 seconds, and 6 seconds at a shutdown.

A container gets 10 seconds to stop by default, which leaves room for those 6 seconds. If the log says channels were not put back because time ran out, disconnect with the button first, which has more time. That can happen with many channels on a slow link: at a tenth of a second per command, about 20 channels fit in 6 seconds.

The list belongs to the radio's public key. After importing another private key the radio counts as a new one, so disconnect first if you want its channels back.

### Sending gives an error with one of these options on

When the radio leaves a question about a channel slot unanswered, RTFM-EV first has to know that no old answer is still on its way. It asks about another slot for that. If sending keeps giving an error, disconnect the radio and connect it again.

- On a radio with only one channel slot there is no other slot to ask about. After one missed answer, sending gives an error until you connect again.
- If RTFM-EV cannot read the radio's details when it connects, it assumes 40 channel slots. On a radio that has fewer, sending can then keep giving an error for a while after a long silence.

## Contact loading issues

RTFM-EV loads favorite and recently active contacts onto the radio, so the radio can acknowledge incoming direct messages by itself. It first reads the radio's contact table, then adds and removes contacts to match.

- On Bluetooth with many contacts, reading the table can time out. The app then still loads favorites and recent contacts on a best-effort basis; some adds may fail.
- When the radio's contact table is full (from adverts or another client), you get a warning that automatic DM acknowledgement may not work for all contacts.

To fix it:

- **Clear the radio's contact table** with another MeshCore client, then restart RTFM-EV.
- **Lower Max contacts on radio** under **Settings > Radio**.
- **Turn on autoevict** (below).
- Or ignore the warning if you do not need automatic DM acknowledgement. **Sending and receiving messages is not affected.**

### Autoevict mode

`MESHCORE_LOAD_WITH_AUTOEVICT=true` switches on the radio's `AUTO_ADD_OVERWRITE_OLDEST` preference when the app connects: when the contact table is full, the radio evicts its oldest non-favorite contact to make room. Then:

- adding a contact never fails;
- the app can load contacts even when it cannot read the radio's table (for example on slow Bluetooth);
- no contacts have to be removed first;
- when the radio evicts a contact it reports it, and the app loads it again on the next sync or send.

Trade-off: contacts the app loads are not marked as favorites on the radio, so a new advert can evict them while the table is full. Freshly loaded contacts are among the last to go. If you later use the radio without RTFM-EV, its contacts are not protected from eviction.

## A node is on air but its last heard time does not move

An advert only counts when its own time is newer than the newest advert already taken from that node (the firmware has the same rule). A node whose clock was set back, usually by a restart without a clock sync, sends adverts that look old, and they change nothing until its clock passes the stored time.

Open the contact. **Adverts from this node are being left out** shows both times and how many adverts were left out. **Accept its adverts again** forgets the stored time, so the next advert is taken whatever its time. Mesh Health > Adverts > **Reception limits** counts these adverts for all nodes.

The other direction needs no click: when the stored time is more than a day ahead of this server's clock, because the node's clock ran ahead for a while, its next advert with a time within a day of this server's clock is taken. This needs a server clock that agrees with the mesh (at least five nodes heard since the start, most of them within a day of this server's time); with a server clock that is off, use the button.

## New nodes appear slowly on a fresh install

Received adverts create at most 500 new contacts per hour by default. On a large mesh a new database needs a few hours to learn every node; a node that was left out is added when its next advert arrives. Raise the limit, or set it to `0`, under Settings > Data and storage > **New contacts**. While more than 30 new contacts arrive in ten minutes the automatic search for their old direct messages waits; a search you start yourself runs at once.

## Radio clock stuck in the future

`__CLOWNTOWN_DO_CLOCK_WRAPAROUND=true` (no `MESHCORE_` prefix) is a last-resort fix for a radio whose clock is stuck ahead of real time when rescue-mode time setting and GPS time are not available. If the radio clock is ahead, the app sets it to `0xFFFFFFFF`, waits for the 32-bit counter to wrap around, and then tries the normal time sync again before falling back to a reboot. Whether the clock wraps cleanly depends on the board. Treat it as highly experimental.

## Web Push does not work

Push needs HTTPS ([Security](security.md#https)). For iOS and Safari, set `MESHCORE_VAPID_SUBJECT` to a real `mailto:` address; Apple rejects the default.

## The Channel Finder says WebGPU is not available

The finder then searches on CPU workers in the browser, which works but is much slower. For the GPU, use a browser with WebGPU (for example Chrome or Edge 113 or newer), over HTTPS unless you are on `localhost`. **Performance** in the finder shows what the next search runs on.

## Windows: "Received empty packet: index out of range"

An intermittent startup problem on Windows, with a failed contact sync. It usually goes away after a restart. The cause is not known.

## A backup download fails or says there is not enough free space

The server first writes a full copy of the database, in the system temporary folder or next to the database ([details](backup-and-upgrade.md#backup)). On a small computer `/tmp` can be much smaller than the database, so free space next to the database counts too. Free up space on that disk, or point the temporary folder at a larger disk with the `TMPDIR` environment variable and restart. **Save backups to a server path** writes straight to your own folder and needs room only there.

## Debug logs and bug reports

Start the server with debug logging. It shows much more about radio communication and packet handling:

```bash
MESHCORE_LOG_LEVEL=DEBUG uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Then open **Settings > About and links**. **Diagnostics for a bug report** gives a short block to copy or download (also `GET /api/debug/summary`); it holds no secret keys, passwords, positions, messages or contact names. For log lines, use **Open debug support snapshot** below it (or go to `/api/debug`). The snapshot holds information about the environment, the expected keys and channels, the radio status and the most recent log lines.

**Report a bug** in the same card (or the top bar button, off by default, switched on there) opens a dialog: pick Bug, Feature request or Question / other, describe it, and **Copy report**. It shows the exact text first. **Open issue page** opens a new issue with only the template and title in the link; paste the report there. The app sends nothing itself. Screenshots can be picked, pasted or (on https or localhost) captured; they stay in the browser, so copy or download them and add them to the issue. Anonymize does not apply to screenshots.

**Anonymize** is on by default (`?anonymize=false` turns it off). It masks IP addresses, host names, Bluetooth and MAC addresses, the account name in file paths and your radio's name and public key, and in log lines also known passwords, tokens and positions. In log lines it also blanks channel keys and other long hex strings and query strings, masks contact, nickname, channel, integration and blocked names, and leaves out debug lines from third-party libraries. Masking works on patterns and the values this install knows, so read what you share.

The non-log part reveals no secret keys or channel names, only the names of your integrations. The radio's Bluetooth PIN is never included. The app does not write message text or channel keys to its log. **With Anonymize on, the log lines can still contain:** names of people who are not in your contacts, old names of renamed or deleted contacts and channels, names shorter than three characters or that are ordinary words, the first characters of contacts' public keys, the first two words of console commands, and text quoted in an error message. With Anonymize off nothing is masked, and names show in full. If you do not want to share log lines, copy only up to the `STOP COPYING HERE` marker.

Report bugs on [GitHub issues](https://github.com/Elektr0Vodka/RTFM-EV/issues).

## FAQ

**Can I use the radio with another app at the same time?** Not directly: the radio takes one client. The [companion bridge](integrations/companion-bridge.md) lets a MeshCore app connect to RTFM-EV instead, so both work at once.

**Can I swap radios?** Yes, but the app manages the radio: it imports contacts and channels into one shared database and decides which contacts stay on the radio. Only battery, noise floor and airtime history is kept per radio. To keep radios fully apart, use [Multiple radios](multiple-radios.md).
