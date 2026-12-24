## Update 2026-12-24: Log masking in the debug snapshot

**Branch:** `fix/snapshot-log-masking`

### Debug support snapshot with Anonymize on
- Log lines have channel keys, other long hex strings, key material written as bytes and query strings blanked.
- Contact names, nicknames, channel, integration and blocked names are masked. Names shorter than three characters or that are ordinary words stay readable.
- Debug lines from third-party libraries are left out, with a note saying how many.

### Log statements (with or without Anonymize)
- Channel keys, message text, console replies and radio coordinates are no longer written to the log. Lines that showed a text now show its length; console commands show their first two words.

### What can still show in the snapshot's log lines
- Names of people who are not in your contacts, old names, the first characters of contacts' public keys and text quoted in an error message.
