## Update 2026-12-12 (Leftovers: seen dots and tests)

Branch: `fix/leftovers-seen-dots-tests`

### Sidebar and chat list
- In a brand-new browser, contacts that loaded after the channels all got the green "new" dot (35 in the demo data). Channels and contacts now each take their own "already seen" baseline when their own list first arrives, in either order. A contact or channel that really appears afterwards still gets its dot. Browsers that already have a stored seen list keep it unchanged.

### Tests
- New tests for the MQTT Home Assistant and Community editors, the theme preview, the contact telemetry, annotations and activity sections, and the host repeater filter extras.
