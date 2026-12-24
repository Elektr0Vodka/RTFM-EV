## Update 2026-12-24 (dashboards no longer re-render without end)

Branch `fix/dashboard-custom-range-loop`.

### Dashboards

- Fixed an endless re-render on phones, tablets and narrow windows (a grid under
  1024 px). It started when one of your own dashboards loaded with a card that has
  nothing to show, such as RX errors without data: the cards kept switching
  between two layouts and the page kept one processor core busy until it was
  closed. The My Node page as delivered did not do this in our checks.
- The same could start in edit mode at any width, by pressing **Edit** in the
  moment such a card left the grid, or by two quick presses on the move buttons.
  The second press could also be lost, and **Done** could save the wrong layout.
- Cause: the grid library's responsive wrapper and the grid inside it each kept a
  copy of the layout and handed it to each other, and the editor took over every
  layout the grid reported. The dashboard now gives the grid one layout, and takes
  one back only when a drag or resize ends.

### Tests

- This loop also hung the frontend test run (`dashboardView.test.tsx`). New tests
  recreate the exact moment and count renders, so a loop fails instead of hanging.
- A test file in which nothing happens for 3 minutes now ends the frontend test
  run and is named (`frontend/vitest.stuckFile.ts`), and CI stops the Frontend
  tests step after 12 minutes. Before, a test stuck in a loop ran until the job's
  45 minute limit, or for ever on a developer's computer.
