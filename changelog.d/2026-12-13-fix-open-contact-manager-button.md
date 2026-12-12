## Update

Branch: `fix/open-contact-manager-button`

### Settings

- Fixed: the "Open Contact Manager" button under Settings, Contacts and channels did nothing when Settings had been opened with the Settings button. Closing Settings steps back in the browser history, and that step put the previous chat back over the Contact Manager page. The button now waits for that step, as the other links out of Settings do, and it asks about unsaved edits first.
- Fixed the same flaw in three other places that leave Settings: "open message" and "show on map" on the distress banner, and the buddy's jump to a mention. All four now use one helper (`frontend/src/utils/closeSettingsThen.ts`).
