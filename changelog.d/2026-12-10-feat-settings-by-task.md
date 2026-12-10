## Update 2026-12-10 (settings grouped by task)

Branch: `feat/settings-by-task`. No migration, no backend change.

### Settings

- Sections are grouped by what you want to do: Radio, Connection, Host
  repeater, OpenHop, Messages and chat, Notifications and sound, Contacts and
  channels, Protection, Map and location, Appearance and accessibility,
  Integrations, Wardrive, Data and storage, About and links. "Local
  Configuration", "Radio-App Management", "MQTT & Automation", "Database" and
  "Handy Info" are gone; their content moved into these sections. Nothing that
  is saved, or when it is saved, changed.
- Moved: Connection and Radios from Radio to Connection; the external analyzer
  node overlay from Radio to Map and location; Sign-in Redirect to Connection;
  chat display, chat parsing and Replace as you Type to Messages and chat; the
  mention sound, distress alerts, node watch, new node notifications and Web
  Push to Notifications and sound; the Spam Guard switch and bot lists link,
  Hide by name pattern and Malformed: sender clock ahead to Protection; distance
  units and coordinate format to Map and location; TEAM beacon, TAK Stream,
  companion bridge and SNMP agent to Integrations; the Ollama settings to
  Messages and chat; Handy Info into About and links as "Links and external
  tools".
- Old links still work: `#settings/local`, `#settings/radio-app`,
  `#settings/fanout`, `#settings/database` and `#settings/handy-info` open the
  section that now holds that content.
- Every group shows where it is kept: This browser, Server or Radio. The
  "These settings apply only to this device/browser" note is gone; it was wrong
  for about a third of that section.
- A search field at the top finds settings by name or description in the
  language you use, across all sections.
- Changes that save themselves show Saving..., Saved or Save failed next to the
  search field.
- Leaving a section with unsaved edits (radio settings, the map home point, an
  integration being edited) asks first.

### Docs

- User Guide, README, README_ADVANCED, README_HA and `frontend/AGENTS.md` use
  the new section names.
