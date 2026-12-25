## Update 2026-12-25 (map upload)

Branch: `fix/map-upload-checks`. No migration.

### Integrations

- Map uploads now check an advert's signature first and are rate limited: at most 600 uploads in an hour over all nodes, next to the existing once an hour per node.
- An advert the map refused is not sent again by its further copies, and copies that arrive while an upload is on its way start no second one. An upload that could not be sent (no answer, server error) is still tried again with the next copy.
- The list of nodes already uploaded is limited to the 20 000 most recent.

### Docs

- The in-app guide (three languages) and `docs/integrations/mqtt-and-automation.md` say what is sent.

Not tried against map.meshcore.io; checked with signed and unsigned adverts in the tests.
