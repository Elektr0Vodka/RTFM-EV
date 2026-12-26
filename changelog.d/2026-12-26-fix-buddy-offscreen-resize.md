## Update 2026-12-26 (the buddy stays inside a smaller window)

Branch: `fix/buddy-offscreen-resize`.

### Buddy

- One of RTFM-EV's own 3D buddies could end up outside the window after the window got smaller or a phone was turned. It now moves back inside, and the spot it remembers is corrected, for every buddy. A larger window afterwards does not put it back on the old spot.
- Speech balloons stay inside the window, also when there is no room above or below the buddy.
- The click menu stays inside the window also when the buddy itself is outside it.
- A 3D buddy no longer wanders off while its menu is open.
