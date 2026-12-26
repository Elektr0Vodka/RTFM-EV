## Update 2026-12-26 (the buddy stays inside a smaller window)

Branch: `fix/buddy-offscreen-resize`.

### Buddy

- One of RTFM-EV's own 3D buddies could end up outside the window after the window got smaller or a phone was turned. Every buddy now moves back inside. The spot you gave it is kept, so it returns there when the window is large enough again, for example when a phone keyboard closes. Only dragging it saves a new spot; a click no longer does. A 3D buddy that had wandered off is simply back after a resize, without an excuse.
- Speech balloons stay inside the window, also when there is no room above or below the buddy.
- The click menu stays inside the window also when the buddy itself is outside it.
- A 3D buddy no longer wanders off while its menu is open.
