## Update 2026-12-12 (Frontend leftovers 6)

Branch: `fix/minors-6-frontend`

### Contact info
- A contact with a known position has **Reach forecast from here** under its location. It opens the Node Map in a new tab with the Reach forecast on that position (the existing `reach=` share link with default inputs).

### Wardrive
- The coverage map leaves out the zoom buttons on touch screens and phone widths, as the Node Map does. Pinch to zoom.

### USB and serial
- The errors of the USB cable (fleet device read and apply, onboarding) and of the Wardrive position sources (browser location, USB GPS) are now shown in the interface language (EN, NL, DE) instead of English only. Errors that the server writes (for example a LAN scan that fails on the server) are still the server's English text; they need server-side codes first.

### Settings
- Without a connected radio, Settings > Radio now still shows the Messaging (with regions), Advertising & discovery (advert interval) and OpenHop link blocks. They are disabled and say they need a connected radio. Before, the whole section was replaced by "Radio is not available." The blocks that read the radio itself (identity, parameters, firmware panels) stay out until a radio is connected.
