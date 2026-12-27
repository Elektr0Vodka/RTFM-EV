## Update 2026-12-27 (Event log: a tick box for the firmware of your own radio)

Branch `feat/own-firmware-event-source`. Migration `_216`.

### Event log

- **Firmware of the connected radio** is a new automatic source on the **Automatic** tab. It adds an event when the connected radio reports another firmware version, also when only the commit in the version differs. Like every source it is off until you tick it.
- **Firmware changes** is now called **Firmware of repeaters** and covers only the repeaters whose dashboard you read. If you had it on, both are on after the update, and the events of your own radio move to the new source.
