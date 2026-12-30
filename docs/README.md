# RTFM-EV documentation

Start with the [project README](../README.md) for what RTFM-EV is. The in-app **User Guide** (sidebar **Tools > User Guide**, or `#manual`) explains every screen; it is also on the [documentation site](https://elektr0vodka.github.io/RTFM-EV/guide/). These pages cover installing, configuring and running the server, and give an overview of each feature area.

## Install

- [From source](install/source.md): Linux, macOS, Windows, WSL2, and the systemd service. The most reliable way for a radio on USB.
- [Docker](install/docker.md): the published image and Docker Compose.
- [Home Assistant add-on](install/home-assistant-addon.md) (alpha): run RTFM-EV inside Home Assistant.

## First steps

1. Start the server with your radio's connection set ([Configuration](configuration.md#radio-connection)) and open `http://<host>:8000`. The top bar shows whether the radio is connected.
2. On the first connection the app imports the radio's contacts and channels and starts storing every packet it hears. Contacts appear as their adverts are heard.
3. Open **Settings > Radio** and check the name, radio parameters and location.
4. Add the channels you use with **Add channel/contact** in the sidebar.
5. Once some traffic has been heard, open the **Node Map** and **Mesh Health**.
6. New to the app? The User Guide has a **guided walkthrough**.

Before you open the app to anything beyond your own machine, read [Security](security.md).

## Run and maintain

- [Configuration](configuration.md): every environment variable, with default and effect.
- [Security, HTTPS and reverse proxies](security.md)
- [Backup, restore, data retention and upgrades](backup-and-upgrade.md)
- [Multiple radios](multiple-radios.md) (experimental)
- [Troubleshooting and FAQ](troubleshooting.md)

## Features

Grouped like the Tools section of the app's sidebar.

| Area | What is in it |
|---|---|
| [Chat and messaging](features/chat.md) | Direct messages, channels, rooms, formats from other apps, notifications, distress alerts, and the Chat tools: Message Search, Mentions, Bookmarks, MeshDeck |
| [Contacts, nodes and your radio](features/contacts-and-radio.md) | Contact pages, repeater, room server and sensor dashboards, radio settings, loadouts, temporary radio settings, MeshCore 1.18+ command line, meshcomod, OpenHop |
| [Map](features/map.md) | Node Map with overlays, line of sight and antenna register, Mesh Visualizer |
| [Monitor](features/monitor.md) | My Node, Dashboards, Mesh Health (with Trends and Route watch), Watches, Performance, Soundscape |
| [Cockpit](features/cockpit.md) | The full-window cockpit scene with live mesh data, as a page and as the app's screensaver; chat privacy levels, motion and quality |
| [Event log and marks on graphs](features/event-log.md) | Write down what changed and see it as marks on the graphs |
| [Packet tools](features/packet-tools.md) | Packets (Live feed, History, Analyze), Trace with antenna test and records, Mesh Discovery |
| [Network and assets](features/network-and-assets.md) | Fleet register with configs and key vault, SNMP polling, Network Scan, LAN Observers |
| [Protection](features/protection.md) | Host repeater, Spam Guard, bot lists, hiding by name pattern and malformed messages |
| [Library](features/library.md) | Contact Manager, Channel Registry, Channel Finder, Knowledge Base, Event log, User Guide |
| [Interface and settings](features/interface-and-settings.md) | Layout, themes and accessibility, desktop buddy, installed app, branding, the Settings sections |
| [Wardrive](features/wardrive.md) | The opt-in wardrive plugin |
| [Making a theme](features/making-a-theme.md) | The theme editor: what a theme can change, contrast, sharing and importing, where themes are kept, and the way back from one you cannot read |
| [Making a buddy](features/making-a-buddy.md) | For contributors: add an own desktop buddy as a preset file, with the preview workshop and the checks |

## Integrations

- [MQTT, webhooks and other integrations](integrations/mqtt-and-automation.md): private and community MQTT, webhooks, Apprise, Amazon SQS, Map Upload, observer poll readings
- [LAN observers](integrations/lan-observers.md): read the status, settings and packets of your own observers from your own MQTT broker
- [Home Assistant MQTT discovery](integrations/home-assistant.md): entities, topics and example automations
- [SNMP agent](integrations/snmp-agent.md): let a monitoring system poll RTFM-EV
- [Display feed](integrations/display-feed.md): one read-only call for a wall display or small screen
- [TAK, SAR and tracker apps](integrations/tak.md): ATAK channels, MeshCoreNG trackers and the TAK Stream
- [Companion bridge](integrations/companion-bridge.md): connect a MeshCore app through RTFM-EV
- [AI clients (MCP)](integrations/mcp.md): let an AI client read stored messages and nodes
- [Metrics and API](integrations/metrics-and-api.md): Prometheus metrics, the REST API and the debug snapshot

## For contributors

- [CONTRIBUTING.md](../CONTRIBUTING.md): local development, tests, linting and E2E tests
- [AGENTS.md](../AGENTS.md), [app/AGENTS.md](../app/AGENTS.md), [frontend/AGENTS.md](../frontend/AGENTS.md): architecture notes for people and coding agents
- [Sources of truth](sources-of-truth.md): the upstream firmware and tooling repositories RTFM-EV interoperates with
- [Parity audit](parity-audit.md): gaps against the official app and DMC firmware
- [Design notes](design/) and [agent workflow notes](agents/)
- [CHANGELOG-DMC-EV.md](../CHANGELOG-DMC-EV.md): changes made in this fork; new entries are written as fragments in [changelog.d/](../changelog.d/)
