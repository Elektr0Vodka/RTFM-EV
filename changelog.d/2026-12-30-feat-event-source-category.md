## Update 2026-12-30 (Event log: your own category for automatic sources)

Branch: `feat/event-source-category`. No migration.

### Event log

- Every source on the **Automatic** tab, the spam site history included, has a **Category** choice: the standard built-in category (default, as before), one of your own, or a new one made there by typing a name. It can be set while the source is off or on, and it stays after off and on, a restart and **Remove its events**.
- When the choice changes and the source has events in its previous category, **Also move the N events already in the log** (ticked) takes them along. Events you gave another category yourself stay. Moving does not mark an event as edited.
- Deleting the chosen category moves its events to **Note**, as before, and the source takes its standard category again.
- With another category chosen, the **Spam site** category is not created by a fetch or import of the spam site data.

### API

- `PUT /api/event-marks/sources/{source_id}/category` with `{category_id, move}`; `category_id` `null` is the standard one, 422 for one that is not a category of the user.
- A source in `GET /api/event-marks/sources` also has `standard_category`, `category_id` and `events_in_category`.
