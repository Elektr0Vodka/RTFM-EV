## Update

Branch: `fix/radio-pill-coding-rate`

### Chat list and contacts

- Fixed: a contact could show two radio settings pills with the same text (for example `SF7 869.618` twice) in the chat list and the sidebar. They were two stored settings sets that differ only in coding rate. A coding rate difference no longer counts as "other settings" for a pill, because a LoRa packet carries its own coding rate and radios that differ only in coding rate still hear each other. The same applies to the pill on messages and packets.
- Where several settings sets are listed (the contact's radio settings section), pills that would read alike now also show the bandwidth and, if needed, the coding rate.
