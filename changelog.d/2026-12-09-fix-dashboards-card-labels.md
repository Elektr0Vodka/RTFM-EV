## Update 2026-12-09 (Dashboards: edit buttons name the card)

Branch `fix/dashboards-card-labels`. No migration.

### Dashboards
- In edit mode, the move, resize, settings and remove buttons of an entity
  card now name that card, for example "Settings for Value: Repeater X ·
  Battery" or "Remove Gauge: Roof", instead of "Settings for Value" on every
  value card. Screen readers and button tooltips can tell cards of one kind
  apart. The visible card titles are unchanged.
- Card types can give each card its own name (`cardLabel` in the card
  registry); cards without one keep their type title.
