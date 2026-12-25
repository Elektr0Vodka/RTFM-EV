## Update 2026-12-25 (MCEU themes: Contact Manager, Fleet and Watches lists)

Branch `feat/mceu-pages-lists`. No migration. Only MCEU Light and MCEU Dark change.

### MCEU themes

- Contact Manager: the list is one card with a quiet head, rows of 60 px with thin lines between them, a highlight under the pointer and a larger name.
- Fleet: taller rows, a larger name and column heads in normal case instead of capitals.
- Watches: the boxes are cards, and each watched node is a row of its list with a highlight under the pointer.

### Code

- New `data-slot` hooks: `contact-list`, `contact-head`, `contact-row`, `fleet-list`, `watches-page`, `watch-card`, `watch-row`, `watch-event`, `list-name` and `list-meta`. The look is in `themes-mceu.css`. The Contact Manager row height follows the theme's layout.
