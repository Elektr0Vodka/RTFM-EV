## Update 2026-12-25 (map upload)

Branch: `fix/map-upload-checks`. No migration.

### Integrations

- Map uploads now check an advert's signature first and are rate limited: at most 600 uploads in an hour over all nodes, and each node at most once an hour by this server's own clock as well as by the advert's time. An advert whose own content is longer than what its signature covers is not uploaded.
- An advert the map refused is not sent again by its further copies, and copies that arrive while an upload is on its way start no second one. An upload that could not be sent (no answer, server error, or an answer that asks to wait) is tried again after a minute and does not count towards the 600; while the map does not answer, at most one request a minute goes out. When the 600 are reached, the integration's status says so.
- The list of nodes already uploaded is limited to the 20 000 most recent.

### Docs

- The in-app guide (three languages) and `docs/integrations/mqtt-and-automation.md` say what is sent.

Not tried against map.meshcore.io; checked with signed and unsigned adverts in the tests.
