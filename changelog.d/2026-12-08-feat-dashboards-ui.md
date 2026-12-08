## Update 2026-12-08 (Dashboards: build your own pages)

Branch `feat/dashboards-ui`. No migration (the dashboards table comes with
`feat/dashboards-api`). New dependency: `react-grid-layout` 2.4.0.

### Dashboards
- **Tools > Dashboards**, a new tool row right after My Node. The page lists
  your dashboards with **New dashboard**, **Import** and **Change order**;
  each dashboard also gets its own row under Dashboards in the sidebar.
  Links: `#dashboards` and `#dashboard/<id>`.
- **Edit mode** on a dashboard: **Add card** from a catalog grouped by kind,
  drag a card by its title bar, resize it from its corner, change its
  settings or remove it. Every card also has move, wider/narrower and
  taller/shorter buttons for keyboard and touch. **Done** saves the whole
  dashboard in one request, **Cancel** drops the changes.
- **Starter cards**: Note (your own plain text, line breaks kept, no HTML)
  and Battery (own radio), the latest battery voltage with its age. Cards
  that need the same data share one request.
- **Sharing**: the **...** menu has Export file (`.json`) and Copy code (an
  `RTFMDASH1:` text code), plus Rename, Duplicate and Delete. Import checks a
  file or code before anything is created: a file from a newer version is
  refused with a message, a broken code says so. Cards this version does not
  know are kept, shown as "not supported by this version" and exported again
  unchanged. Channel keys are never exported.
- **Phones**: cards stack in one column (top to bottom, then left to right).
  Edit mode there changes order and height only. Tablets show two cards per
  row.
- **Docs**: README and the user guide (English, Dutch, German) describe
  Dashboards.
- Local only: nothing on a dashboard is sent over the radio.
