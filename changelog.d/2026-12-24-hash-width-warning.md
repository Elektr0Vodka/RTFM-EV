## Update 2026-12-24 (warning for narrower path hashes)

Branch: `feat/hash-width-warning`.

### Mesh Health and contacts

- **Mesh Health > Adverts** marks your radio's own width in the **Hash mode (bytes/hop)** chart and lists the nodes that use fewer bytes per hop than your radio. Hops on their packets can be mistaken for another node that starts with the same bytes.
- The same nodes get a warning sign with a tooltip in the Mesh Health contacts table and next to **Hop width** on the contact page. A contact without a route now shows **Hop width** there when its adverts are narrower than your radio.
- The width comes from the node's adverts. Unknown widths (only heard directly) are never marked, and nothing is marked when your radio's firmware does not report its own width.
- Chat sender names and the contact list are not marked. Nothing is transmitted. No migration.
