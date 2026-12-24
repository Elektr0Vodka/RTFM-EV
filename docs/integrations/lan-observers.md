# LAN observers

An observer is a repeater or room server with MQTT observer firmware. If you have some on your own network and an MQTT broker of your own, RTFM-EV can read what they report from that broker and show it on **Tools > LAN Observers**: battery, noise floor, airtime, uptime, firmware and the settings each observer runs with.

It is off by default. This version reads the `status` and `config` messages only, not packets.

## What it never does

- **It only reads.** RTFM-EV subscribes to your broker and never publishes to it, not even a "client went away" message.
- **Nothing goes out again.** What an observer reports is shown in this app only. It is never sent over the radio, and never to another broker, a webhook, push notifications, a phone app or another node. There is no setting to change that.
- **Your own radio is refused.** The key of the radio RTFM-EV itself uses cannot be added, and its messages are ignored, so nothing counts twice.

> **The broker is yours.** If it is set up as a bridge that passes messages on to another broker, that happens outside RTFM-EV, which can neither see it nor stop it. The same goes for every other program that reads your broker.

## Set up the observer

These steps are for the DMC observer firmware. They were taken from its source and documentation, not tried on every version. Type the commands over USB or in the admin login of the node.

1. Pick a free broker slot. There are six, `mqtt1` to `mqtt6`; the DMC defaults fill the first three, so slot 4 is used here.
2. Point it at your broker, with your own address, user and password:

   ```
   set mqtt4.preset custom
   set mqtt4.server mqtt://192.168.1.50:1883
   set mqtt4.username observer
   set mqtt4.password your-password
   ```

   `ws://192.168.1.50:9001/mqtt` works for a broker with a WebSocket listener, `mqtts://` and `wss://` for TLS.
3. Check that a region code is set with `get mqtt.iata`. Without one the observer sends nothing.
4. `get mqtt4.diag` shows the last connection error of the slot.

**Boards without PSRAM** (for example the Heltec V3) keep at most two brokers active. Set one of the other slots to `none` first, or your own broker never connects.

Status is sent every 5 minutes (`set mqtt.interval`). Repeaters also send their settings, about once a minute, when `mqtt.config` is on and the slot's `extras` include it; a `custom` slot has that by default (`set mqtt4.extras all`). Room servers send no settings.

## Set up RTFM-EV

Open **Tools > LAN Observers** and fill in your broker.

| Field | Meaning |
|---|---|
| Read observers | Turns the connection on. Off by default |
| Address, port | Host name or IP address of your broker, without `mqtt://` |
| Connection | MQTT over TCP, or WebSocket with its path (`/mqtt`) |
| Username, password | Leave empty for a broker without login |
| Encrypted (TLS) | With **Accept any certificate** for a self-signed one |
| Topic prefix | Default `meshcore`. Read are `<prefix>/<key>/status` and `config`, with or without a region code before the key |
| Keep history (days) | 1 to 90, default 7. Battery, noise floor and airtime are kept every few minutes |

Then **Add observer** with its public key, or pick a node under **Also on your broker**. Only nodes on the list are read; of the others only the key is noted, until the next restart.

Give RTFM-EV its own broker login that may read but not write. The broker then enforces the same rule. For Mosquitto, in the ACL file:

```
user rtfm-ev
topic read meshcore/#
```

On Windows, start the server with `--loop none`, or no MQTT connection works ([details](../troubleshooting.md#mqtt-does-not-connect-on-windows)).

## What is stored

- The broker settings. The password is stored unencrypted in the database, like the other integration credentials, so a [backup](../backup-and-upgrade.md#backup) contains it. The page and the API only say whether one is set. It is only used for the address and port it was entered for; change those, or lower the protection, and you type it again.
- Per observer the newest status and settings, and the history above. Removing an observer deletes all of it.
- Not stored: the owner text, the owner key and the position that an observer puts in its settings message.

## When something is missing

The card gives hints from the observer's own settings, with the command to change them. `mqtt.tx is not on` means it does not report what it transmits itself; this page does not need that yet, a later packet view will.

A message is refused, and counted under the card, when it is larger than 4 KB (status) or 16 KB (settings), is not valid JSON, names another sender than its topic, holds an impossible value, comes too fast (a burst of 20, then one per 5 seconds), or was kept by the broker from earlier.

| What you see | Check |
|---|---|
| No connection | The error on the page; address, port, login |
| "the broker does not allow this login to read ..." | The broker's access rules for this user |
| Connected, but nothing arrives | The region code on the observer, the topic prefix, `get mqtt4.diag` on the observer, and whether RTFM-EV's login may read the topics: Mosquitto accepts the connection either way |
| Silent | No message for more than 15 minutes |
