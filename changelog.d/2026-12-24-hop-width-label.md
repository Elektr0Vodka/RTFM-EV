## Update 2026-12-24 (consistent Hop width on the contact page)

Branch: `fix/hop-width-label`.

### Contacts

- The contact page's **Hop width** row showed the stored route's width next to a warning about the advert width, so it could contradict itself. When the two differ it now names both (route and adverts), and the warning sign follows the advert width.
- A contact with adverts but no route now shows **Hop width** from its adverts, also when it is not narrower than your radio.
- A direct (0-hop) route has no hop IDs, so only the advert width is shown for it.
- Only the advert width warns: a node whose adverts use fewer bytes than your radio is marked even when the route to it is as wide as yours. No migration.
