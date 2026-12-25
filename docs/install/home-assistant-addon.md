# Home Assistant add-on (alpha)

Newer Home Assistant versions call add-ons "apps". This page says add-on for both.

RTFM-EV can run inside Home Assistant as an add-on and open from the Home Assistant sidebar. This page is about running the app in Home Assistant. To send mesh data from RTFM-EV (wherever it runs) into Home Assistant as devices and entities, see [Home Assistant MQTT discovery](../integrations/home-assistant.md).

> [!WARNING]
> **Alpha.** Expect breakage. Keep Home Assistant backups, and report problems on [GitHub issues](https://github.com/Elektr0Vodka/RTFM-EV/issues).

## What you need

- Home Assistant OS or Supervised (the kind that installs add-ons under **Settings > Apps**, or **Settings > Add-ons** in older versions), on amd64 or aarch64. The aarch64 build is made by CI but not yet tested on hardware.
- A MeshCore companion radio reachable over **TCP** (a WiFi companion). Serial and Bluetooth are not supported in the add-on yet.

## Install

1. In Home Assistant open **Settings > Apps > Install app** (older versions: **Settings > Add-ons > Add-on Store**), the three-dot menu, **Repositories**, and add `https://github.com/Elektr0Vodka/RTFM-EV-hassio`.
2. Install **RTFM-EV (edge)**, which follows every change on `main`. The other add-on, **RTFM-EV**, follows releases and cannot be installed yet, because there is no release. Once there is one, run only one of the two at a time.
3. On the **Configuration** tab, set `tcp_host` to your radio's address. `tcp_port` defaults to 5000.
4. Start the add-on and open **RTFM-EV edge** in the sidebar (the release add-on is called **RTFM-EV** there).

Options:

| Option | Default | Effect |
|---|---|---|
| `tcp_host` | (empty) | Address of the companion radio |
| `tcp_port` | `5000` | TCP port of the companion radio |
| `log_level` | `INFO` | `DEBUG`, `INFO`, `WARNING` or `ERROR` |
| `allow_direct_access` | `false` | Also answer requests that do not come through Home Assistant, such as a mapped port or another add-on. There is no login on that path. |

## How it differs from a normal install

- A companion radio takes one TCP client at a time. Stop any other RTFM-EV or RemoteTerm that uses the same radio first.
- The database is stored in the add-on's own storage and is part of Home Assistant backups. The map tile cache is left out of those backups.
- Home Assistant handles sign-in. The add-on does not use RTFM-EV's Basic auth, and it only answers requests that come through Home Assistant (Ingress) unless `allow_direct_access` is on.
- **Network Scan** and other "my network" features see the add-on's own network, not your LAN. Addresses you type in still work.
- Environment variables from [Configuration](../configuration.md) are not set through the add-on options; only the options above are offered.

## Coming from the RemoteTerm add-on

RTFM-EV can take over the contacts, channels and messages of the RemoteTerm add-on. Home Assistant keeps each add-on's data private, so the import goes through a Home Assistant backup:

- **Let RTFM-EV make the backup:** in RTFM-EV open **Settings > Data and storage**, **Import from RemoteTerm (Home Assistant)**, press **Make a backup now**, then **Import** on the new backup.
- **Make it yourself:** in Home Assistant open **Settings > System > Backups** and make a partial backup of only the RemoteTerm add-on, **without a password**. It then shows up in the same import list.

The import replaces RTFM-EV's database when the add-on restarts (**Restart the add-on now**); the current database is saved first. Encrypted backups cannot be imported. A RemoteTerm database newer than RTFM-EV understands (schema above 63) is refused.

## Updates

Home Assistant offers add-on updates as usual. The stable add-on follows tagged releases (none yet); the edge add-on follows every change on `main`.
