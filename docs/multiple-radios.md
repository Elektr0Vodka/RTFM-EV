# Multiple radios (experimental)

RTFM-EV can run several companion radios at once, for example one on 433 MHz and one on 868 MHz, or one on SF7 and one on SF8. Radios on different frequencies or spreading factors cannot hear each other, so each sees a different mesh. Each radio therefore gets its own **workspace**: its own contacts, messages, packets, map, Mesh Health, settings, integrations and database.

The mode is off by default. With it off, the app runs exactly as a single-radio install.

## Turn it on

Set `MESHCORE_MULTI_RADIO=true` and start `app.asgi:app`:

```bash
MESHCORE_MULTI_RADIO=true uv run uvicorn app.asgi:app --host 0.0.0.0 --port 8000
```

The Docker image already starts `app.asgi:app`. Map every radio into the container and set the switch:

```yaml
    devices:
      - /dev/serial/by-id/your-868-radio:/dev/meshcore-radio
      - /dev/serial/by-id/your-433-radio:/dev/meshcore-radio-2
    environment:
      MESHCORE_SERIAL_PORT: /dev/meshcore-radio
      MESHCORE_MULTI_RADIO: "true"
```

On the first start, the radio you already had configured becomes radio 1 and keeps its existing database. Nothing is lost and nothing has to be imported.

## Add and manage radios

Open `/gateway/` (the app sends you there while no radio has connected yet). The radios page lists every radio with its state and lets you add, edit, start, stop, restart and remove radios, and read each radio's log.

A radio connects over serial, TCP or Bluetooth LE, like a single radio. With more than one radio, every serial radio needs an explicit port: auto-detection only works with one radio. Editing a Bluetooth radio asks for the PIN again.

Inside a workspace, the radio name in the top bar opens the **radio switcher**: the other radios, how many unread messages wait on each (highlighted when a direct message or mention is among them), and a link back to the radios page.

## Workspace addresses

Each workspace lives at `/r/<key>/`, where `<key>` is the first 12 characters of the radio's public key, for example `/r/0d1d00147f96/`. `/` opens the workspace you used last.

- A radio gets its address after it has connected once. Until then it is only on the radios page.
- The full public key, an upper-case key, or a key the radio had before all redirect to the current address.
- Swapping the radio or importing another private key changes the address. Bookmarks keep working through the redirect, but push notifications must be switched on again for the new address, and an installed app (PWA) still points at the old one.
- Two radios with the same key get `-2`, `-3` after the key, in the order they were added.
- **Installed app:** install it from the radios page (`/gateway/`) to get one app for all radios. Installing from inside a workspace gives an app for that radio only.

## What is shared and what is per radio

| Shared by all radios | Per radio |
|---|---|
| Channel list: name and key | Messages, also in shared channels |
| Unread badges in the radio switcher | Contacts, packets, map, Mesh Health, My Node |
| Sounds for another radio (see below) | App settings, integrations (MQTT, Home Assistant, webhooks, Apprise), Spam Guard |
| Browser preferences: theme, language, map look, sidebar order | Favorite, mute and read state of a channel |
| | Last opened conversation, local label, per-conversation notification and sound choices |
| | Push notifications (switched on per radio), backups, database |

- **Channels:** a channel added or removed in one workspace is added or removed in all of them within a few seconds. A stopped radio catches up when it starts. Decrypting older packets for a new channel only runs in the workspace where you ask for it.
- **Sound:** the direct message or mention sound also plays for another radio when that event (direct message or room post, or mention) is switched on in that radio's own settings, the conversation is not muted there, and that radio has no tab of its own open. A channel sounds once, on its first unread mention.
- **Push:** each workspace has its own subscription, so a push from any radio arrives whichever radio is on screen. With more than one radio the notification title starts with the radio's name.

## Set up per radio

- **Backups:** each radio has its own database and backup settings. Give every radio its own backup folder; see [Backup](backup-and-upgrade.md#restore). A restore is applied when that radio restarts; use **Restart** on the radios page.
- **Integrations:** MQTT, Home Assistant, webhooks and Apprise are configured in each workspace. See [Home Assistant with several radios](integrations/home-assistant.md#with-several-radios).
- **Basic auth** is set once and protects the radios page and every workspace.
- **Theme:** on a new install the first radio starts with **MCEU Light/Dark**. A radio you add later starts with **Original**, also next to radios that use another theme; pick its theme in that radio's workspace. Until your browser has opened a radio, the radios page takes the look of the first radio, once that radio is running.
- **Other `MESHCORE_*` variables** apply to every radio, except `MESHCORE_TAK_STREAM_*` and `MESHCORE_COMPANION_BRIDGE_ENABLED`, `_HOST` and `_PORT`, which are not passed on (they would all open the same port). A radio can set its own values through `env` in `data/radios.json`. The transport, database path, Basic auth and the multi-radio switch cannot be overridden there.

## Where the data lives

- `data/radios.json`: the radio list. It can hold a Bluetooth PIN.
- `data/meshcore.db`: radio 1 (your existing database).
- `data/radios/<id>/meshcore.db`: every other radio, by its number on the radios page.

Removing a radio keeps its data unless you tick the box to delete its database.

## Going back to one radio

Set `MESHCORE_MULTI_RADIO=false` (or remove it). The app runs as a single radio again with the radio and database from your environment, which is radio 1. The other radios' data stays in `data/radios/` for when you turn the mode back on.

## Limits

- One Python process per radio. About 145 MB each was measured with no radio connected and an empty database; expect more in use.
- The SNMP agent binds one UDP port, so it can run on one radio only.
- The wardrive plugin is not available in multi-radio mode.
- Map tiles are cached once per radio.
- No combined view, no search across radios, and no bridging of messages between meshes.
- A crashed radio process is restarted automatically; the others keep running.

Not tested yet: a real radio behind the gateway (all checks so far ran without one), the gateway behind a sub-path reverse proxy, phones, and Home Assistant with two radios on one broker.

## Gateway API

Everything on the radios page is also available under `/gateway/api`:

```bash
curl http://localhost:8000/gateway/api/radios
curl -X POST http://localhost:8000/gateway/api/radios \
  -H "Content-Type: application/json" \
  -d '{"name": "433 MHz", "transport": {"type": "serial", "port": "/dev/meshcore-radio-2"}}'
curl -X POST http://localhost:8000/gateway/api/radios/2/restart
```

`transport` is `{"type": "serial", "port": ..., "baudrate": 115200}`, `{"type": "tcp", "host": ..., "port": 5000}` or `{"type": "ble", "address": ..., "pin": ...}`. Also: `PATCH` and `DELETE /gateway/api/radios/{id}` (`?delete_data=true` removes that radio's database folder), `POST .../start` and `.../stop`, `GET .../log`, and `GET /gateway/api/unreads`.
