## Update 2026-12-09 (Dashboards: cards fill their grid cells in view mode)

Branch `fix/dashboard-card-gaps`. No migration, no new dependency.

### Dashboards
- Cards that draw their own box (all My Node cards) now fill their whole grid
  cell in view mode, as they do in edit mode. Before, the box stopped at the
  card's content and left a gap of up to one grid row below it, so cards did
  not line up with their neighbours. Card sizes and positions are unchanged;
  only the box is drawn at the cell's full height.
