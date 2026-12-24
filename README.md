# RTFM-EV

RTFM-EV is a web app for [MeshCore](https://github.com/meshcore-dev/MeshCore) companion radios. A small server connects to your radio over USB, TCP (WiFi) or Bluetooth, and you use it from any browser on your network: chat, manage contacts and repeaters, watch the mesh on a map, and analyse what your radio hears.

The server database is the system of record. A radio that stays connected builds up a long-lived local history of the mesh that you can browse, search and analyse, and you can follow more contacts and channels than the radio itself can hold.

**Who it is for:** MeshCore users who keep a companion radio connected at home or on a small server, people who look after repeaters and other nodes, and mesh communities that want to see how their network behaves.

![RTFM-EV in a browser: the sidebar with the tools, the chat list with favorites and channels, and a channel conversation with hop counts](docs/images/chat-channel.png)

> [!WARNING]
> **Trusted networks only.** There are no user accounts: anyone who can reach the page can use the radio. Do not expose the app to an untrusted network or the internet. See [Security](docs/security.md).

## What it does

| Area | Highlights |
|---|---|
| **Chat** | Direct messages, private and hashtag channels and room servers; reactions, replies, search, mentions, bookmarks and MeshDeck columns; MeshCore Open, MCO Advanced and SMAZ formats; distress alerts and Web Push |
| **Contacts and radio** | A contact manager with bulk actions, export and local names, contact pages with history, repeater, room server and sensor dashboards with consoles, routing tools, loadouts, temporary radio settings, MeshCore 1.18+ command line, meshcomod and OpenHop support |
| **Map** | MapLibre map in 2D or 3D with packet replay, links, telemetry, trackers and line of sight; Mesh Visualizer |
| **Monitor** | My Node charts, your own dashboards, Mesh Health (adverts, relays, loops, spam, trends, route watch), node watch alerts, self-monitoring |
| **Packet tools** | Live packet feed, stored history with pcapng export, packet analyzer, trace with antenna test and records, mesh discovery |
| **Network and assets** | A fleet register for your devices with config files and an optional key vault, SNMP polling over your LAN, network scan |
| **Protection** | A host repeater that judges packets like a repeater would, Spam Guard, bot lists and chat filters |
| **Integrations** | MQTT, Home Assistant, webhooks, Apprise, Amazon SQS, map upload, Prometheus metrics, SNMP agent, ATAK feed, a bridge for MeshCore phone apps |
| **Interface** | English, Dutch and German; themes including CRT and accessibility options; installable as an app; an in-app User Guide with a guided walkthrough |

Every area is described in the [documentation](docs/README.md#features). Step-by-step help for each screen is in the in-app **User Guide**.

| Node Map | Mesh Health | On a phone |
|---|---|---|
| ![The Node Map with demo nodes around a city](docs/images/node-map.jpg) | ![Mesh Health, Adverts tab: advert counts, hop distance and an activity heatmap](docs/images/mesh-health-adverts.png) | ![A channel conversation on a phone](docs/images/phone-chat.png) |

> [!NOTE]
> **The app manages your radio.** Once a radio is connected, its contacts and channels are imported into the app, and the app decides which contacts stay loaded on the radio. That makes it a poor fit if you swap radios and want each to keep its own state.

## Quick start

You need a MeshCore companion radio, Python 3.11+, [uv](https://astral.sh/uv), Node.js with npm, and git.

```bash
git clone https://github.com/Elektr0Vodka/RTFM-EV.git
cd RTFM-EV
uv sync
cd frontend && npm install && npm run build && cd ..

# Serial radio, auto-detected. For TCP or BLE see the install guide.
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Open http://localhost:8000.

Other ways to run it:

- [From source](docs/install/source.md), including Windows, WSL2 and a systemd service
- [Docker](docs/install/docker.md): `ghcr.io/elektr0vodka/rtfm-ev`
- [Home Assistant add-on](docs/install/home-assistant-addon.md) (alpha)

## Documentation

- **[Documentation index](docs/README.md):** install, configuration, security, backup and upgrades, troubleshooting, feature guides and integrations.
- **User Guide:** in the app under **Tools > User Guide**, in English, Dutch and German, and on the [documentation site](https://elektr0vodka.github.io/RTFM-EV/).
- **[CHANGELOG-DMC-EV.md](CHANGELOG-DMC-EV.md):** what this fork has changed.
- **API docs:** at `/docs` on a running server.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local development, tests and linting. If you work on the code with an LLM, have it read [AGENTS.md](AGENTS.md), [app/AGENTS.md](app/AGENTS.md) and [frontend/AGENTS.md](frontend/AGENTS.md).

This project is developed with heavy agentic assistance, guided by an engineer who cares about clean code and good tests. There is no warranty of fitness for any purpose, and you may find bugs.

## Credits and license

RTFM-EV is a fork of [Remote Terminal for MeshCore](https://github.com/jkingsman/Remote-Terminal-for-MeshCore) by Jack Kingsman. Upstream development is on hold; this repository is where RTFM-EV is developed. It keeps what Remote Terminal does as a live terminal for a radio and adds the features above.

- MIT licensed; see [LICENSE.md](LICENSE.md). Copyright 2026 Jack Kingsman, author of the upstream project.
- Third-party licenses: [LICENSES.md](LICENSES.md).
- The internationalization approach and portions of the Dutch and German translation strings are adapted from [kiekr-i18n](https://github.com/marcelverdult/kiekr-i18n) by Marcel Verdult ([@marcelverdult](https://github.com/marcelverdult)), licensed under CC-BY 4.0.
- Spam Guard is modelled on [openhop-spamguard](https://github.com/flackrat/openhop-spamguard) and written from scratch for RTFM-EV.
- RTFM-EV supports the [meshcomod (DMC-EV)](https://github.com/Elektr0Vodka/meshcomod) companion firmware and [OpenHop](https://github.com/openhop-dev/openhop_repeater) nodes.
