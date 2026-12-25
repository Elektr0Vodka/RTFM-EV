## Update 2026-12-25 (MCEU themes: shared controls and page heads)

Branch `feat/mceu-shared-controls`. No migration. Only MCEU Light and MCEU Dark change.

### MCEU themes

- Page tabs are text on a thin line, with an accent line under the open one. Tabs in dialogs keep their pill.
- Segments (time windows, sort order): the lit one is a raised surface instead of a filled block.
- Badges, chips and text pills have a 6 px corner. Counters and toggles stay round.
- The off position of a switch is darker, with a white knob, so it is easier to see.
- A disabled button has muted text on a light fill instead of being faded.
- Tables have a quiet head, light lines between rows, a row highlight under the pointer and more room.
- An empty page shows its icon in a box, and a loading page shows moving bars above the text.
- Number tiles show a larger figure under a plain label.
- Page titles are 28 px on wide screens, with a larger line under them.
- The page behind a dialog or side sheet is dimmed less.

### Fixes

- MCEU Light: the "Direct" chip, red error text on its own tint and accent text on a muted fill were under 4.5:1 contrast. They now reach 4.8:1 or more.

### Code

- The shared parts in `components/ui` got `data-slot` hooks; the look is in `themes-mceu.css`. Other themes do not use the hooks.
