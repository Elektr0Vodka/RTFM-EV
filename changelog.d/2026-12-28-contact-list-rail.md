## Update 2026-12-28 (Contact Manager: jump rail)

Branch: `feat/contact-list-rail`. No migration, no API change.

### Contact Manager

- A line of ticks beside the list takes you to a group of the column you sort on: a day or month for last heard and first heard, a part of the alphabet for the name, a hop count, a type, a contact group. Pointing at a tick shows the group and how many contacts are in it.
- The ticks follow the sort order, the filters and the search, and the rail shows where you are in the list.
- Jumps scroll smoothly, or go at once when your system asks for less motion. A long jump only scrolls the last two screens.
- The rail fades after 3 seconds without use and goes away after 15. Scroll or move the mouse over the list and it is back. It also works with the keyboard.
- It needs a screen of 1024 px or wider and a mouse or touchpad. Phones and tablets are unchanged.
- Sorting on groups now compares group by group, so everyone with the same first group stands together. A contact whose radio time is 0 counts as never heard when you sort, as the list already showed it.

### Settings

- **Appearance and accessibility > Jump rail** switches it off. On by default, saved per browser.
