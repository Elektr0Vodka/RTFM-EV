## Update 2026-12-11 (Large frontend components split into smaller files)

Branch `refactor/split-large-components`. No migration, no backend change, no change in behaviour or layout.

### Frontend (code structure)
- **Fanout settings**: each integration editor (private MQTT, Home Assistant, community MQTT, observer poll, map upload, Apprise, webhook, SQS), the create dialog and the scope selector now live in `components/settings/fanout/`, with the type definitions, save normalisation and list summaries as plain modules. `SettingsFanoutSection.tsx` went from 4008 to 730 lines.
- **Map**: the stored map choices, the packet contact resolver and the filter and overlay panels moved into `map/` (`mapViewSettings.ts`, `resolvePacketContacts.ts`, `controls/mapExtraFabs.tsx`). `MapView.tsx` went from 3106 to 2310 lines.
- **Contact info**: telemetry, notes, activity, location, groups and nearest repeaters sections moved into `components/contactInfo/`. `ContactInfoBody.tsx` went from 2318 to 901 lines.
- **Radio settings**: radio details, the Advertising block and the External map block moved into `components/settings/radio/`.
- **Channel registry**: helpers, table rows, the edit modal and the add dialog moved into `components/channelRegistry/`.
- **Local settings**: the theme preview and the Web Push device list moved into `components/settings/local/`.
- **Message list**: the message content renderers (payloads, tokens, markup, replies, badges, `MessageCardBody`) moved into `components/messageList/`. The list component, its memo boundary and row cache are unchanged.
- Old import paths still work (re-exports). New characterisation tests were added before each move, plus unit tests for the moved helpers and tests for `ChannelImportExportModal` and `MeshRequestsPanel`.
