## Update 2026-12-28 (Host repeater: rules by public key and checks per conversation)

Branch: `feat/host-repeater-node-rules`. No migration.

### Host repeater filter

- Four more checks from the DMC repeater firmware (`dmc-dev`, 26 December 2026) under **More checks**. All are off by default. They count in shadow mode and in dry-run like the other checks.
- **Rules by public key** (`filter key`) block or slow down one node by the start of its public key. They work on adverts and logins, the packets that carry the whole key, flooded and direct, also from your contacts. The list shows the name of the contact a key belongs to.
- **Limit per conversation** (`filter flow`) gives every conversation its own packet budget, with a larger one for your contacts.
- **Logins to many nodes** (`filter flow sweep`) and **Requests nobody answers** (`filter flow dead`). Logins from your contacts are not counted, logins to them are.
- Try the checks per conversation in dry-run first: they can drop ordinary traffic too, because most nodes are told apart by the first byte of their key.
- A packet that is not sent after all does not count for the rules by public key, the login check and the unanswered requests. Arming the repeater clears what these checks remembered in shadow mode.
- **Also check direct packets** (`filter flow direct`) for the limit per conversation and the login check. Without it, and without a rule by public key, direct packets are handled as before.
- The statistics show what each check dropped, with a button to forget the conversations.
- With these checks off, existing filter settings decide the same as before.
- Going back to an older version: once the host repeater settings are saved on this version, an older one does not accept them. It then runs with the defaults and logs a warning. The saved settings stay until you save on the older version.
- `filter multipart` is not taken over: it has no effect in the firmware either.

### Filter templates

- A toolbox file with rules by public key or checks per conversation is taken over. That part used to be skipped.

### MQTT

- The `filter` topic has the section `flow`, with settings and counts only. For rules by public key the number of drops is published, not the rules with their keys. The existing list of senders with the most drops (`top_sources`, the first byte of their key) also counts senders dropped by the new checks.
