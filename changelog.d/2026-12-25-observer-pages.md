## Update 2026-12-25 (a page per LAN observer)

Branch: `feat/observer-pages`. No migration.

### LAN Observers

These changes apply with Viewpoints off too, on purpose; only the bars per hour and the packets by type need it.

- The page is now a list: a row per observer with its state, last message, battery, noise floor and the number of settings to check. With **Viewpoints** on it also has a bar per hour of what the observer heard in the last 24 hours.
- Each observer has a page of its own. It has everything the card had, and new: receive errors, radio faults, packets heard by type, the signal (RSSI against SNR) of its newest packets, and the noise floor per hour of the day. Choose 24 hours, 3 days, 7 days or as long as you keep history.
- Changing and removing an observer moved to its page. The switch that stops reading it is in both places.
- As before, nothing an observer reported can be shared or exported.
