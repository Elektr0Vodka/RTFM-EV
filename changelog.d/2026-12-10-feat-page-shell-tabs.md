## Update 2026-12-10 (one page layout and one tab style)

Branch: `feat/page-shell-tabs`. No migration.

### Pages

- Every tool page opens with the same header: the page's sidebar icon, the
  title, an optional line of explanation and the page's buttons on the right.
  Before, some pages had an icon (in two sizes) and most had none, and a few
  pages drew their title differently (Soundscape, Visualizer).
- The page content has the same padding on every page, and the header stays in
  place while the content scrolls (Link detail scrolled the header away).
- Pages opened from another page (Fleet asset, templates and onboarding, SNMP
  node, link detail) have the same back arrow in the same place.
- Node map has the same header; the map itself still fills the rest.

### Tabs

- Mesh Health, Performance, Mesh Trends, Spam Guard, Wardrive and Trace use one
  tab style: a row of pills with the open tab filled. Before there were four
  (pills, underlines, highlighted buttons and the dialog tabs).
- The tabs work with the arrow keys and Home/End, and screen readers announce
  them as tabs. On a phone they are one row that scrolls sideways and keeps the
  open tab in view, as on Mesh Health.
