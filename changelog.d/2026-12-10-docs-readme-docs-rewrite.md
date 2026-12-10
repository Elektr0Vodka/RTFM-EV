## Update 2026-12-10 (README and docs split)

Branch: `docs/readme-docs-rewrite`. No migration.

### Documentation

- `README.md` is now a short front page: what RTFM-EV is and who it is for,
  the feature areas in one table, a quick start, links and credits.
- Everything else moved into `docs/`, with an index at `docs/README.md`:
  install pages (source and systemd, Docker, Home Assistant add-on),
  configuration (every environment variable from `app/config.py`, with default
  and effect, including `MESHCORE_SKIP_POST_CONNECT_SYNC` and the add-on
  variables that were not documented), security with HTTPS and reverse proxies,
  backup, restore, data retention and upgrades, troubleshooting and FAQ,
  multiple radios, feature guides that follow the sidebar groups (chat,
  contacts and radio, map, monitor, packet tools, network and assets,
  protection, library, interface and settings, wardrive) and integration pages
  (MQTT and automation, Home Assistant MQTT discovery, SNMP agent, TAK,
  companion bridge, metrics and API).
- `README_ADVANCED.md` and `README_HA.md` are pointer pages now: every old
  heading is kept and links to its new place, so old links and anchors work.
- The data retention table lists all rows the app has (link traffic history,
  relay receptions, hourly relay history, device history and wardrive were
  missing).
- The documentation site also publishes the `docs/` pages and has a Docs entry
  in its menu.
- User Guide (EN, NL, DE): the Mesh Health list names the Packet types and
  Firmware updates tabs, the integrations list names Observer poll readings,
  and the sidebar customize text uses the group name Packet tools.

- New screenshots in `docs/images/` (desktop 1440 x 900 and phone 390 x 844)
  in the README and the feature pages, every one with alt text. They show only
  invented demo data. The old `app_screenshot.png` is removed.
- The docs use the labels of the current app (after the label capitalisation
  change) and describe the Contact Manager page.

### Tooling

- `scripts/demo/seed_demo_db.py` creates a new scratch database with invented
  demo data (40 nodes, channels with a conversation, packets through the app's
  own pipeline, telemetry, fleet assets); `scripts/demo/take_doc_screenshots.mjs`
  takes the documentation screenshots from a scratch instance with headless
  Chrome. How to run both: `docs/images/README.md`.

- `scripts/build/check_doc_links.py` checks every relative link, image and
  heading anchor in the READMEs, `docs/` and the User Guide;
  `tests/test_check_doc_links.py` runs it in CI.
- Log messages, the Docker compose example and the service installer point at
  the new pages instead of the old README sections. The Home Assistant link in
  Settings > Integrations opens the new Home Assistant page.
