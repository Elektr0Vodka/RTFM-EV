## Update 2026-12-11 (Frontend fixes: map stacking, unsaved settings, phone tables)

Branch: `fix/frontend-minors-5`. Frontend only, no migration.

### Map

- On a phone the map's control buttons no longer draw on top of the menu drawer or on top of dialogs.

### Settings

- Switching tabs in the OpenHop section asks before it drops unsaved edits.
- Browser Back/Forward and a typed address ask before leaving a settings section with unsaved edits.
- Going Back from Settings to a page other than the one you came from now shows that page.

### Phones and touch

- Fleet, SNMP and Mesh Health > Relay reception fit a phone screen: the key columns stay, the other details are listed under each row.
- Larger touch targets (44 px) on the Channel Registry toolbar and filters, Contact Manager controls and checkboxes, Fleet and SNMP buttons, packet filters and the Watches checkbox. Mouse layouts are unchanged.

### Fleet

- The name column is wider. The public key column only shows on screens 1536 px and wider (it is also on the asset's page).

### Contact Manager

- Shift-click a second checkbox to tick or clear everything in between.

### Languages

- Errors from Fleet over USB, device onboarding, radio config import, Home Assistant import and OpenHop config import/export start with a translated line; the original message follows.
