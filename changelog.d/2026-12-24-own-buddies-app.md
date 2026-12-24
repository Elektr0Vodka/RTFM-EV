## Update 2026-12-24 (RTFM-EV's own buddies)

Branch: `feat/own-buddies-app`.

### Desktop buddy

- Three buddies of our own: ElektroVodka, Sarkasper and Richard. They are small 3D figures with a 1980s terminal for a head, built from code with three.js; no image, model or font files. Their face is text on the screen. They are at the top of the buddy list.
- When a line is about something on screen they show the count on their face, walk over to it, knock on the glass there and walk back.
- They look at what you click, focus or rest the mouse on: they turn to face into the page, glance back over a shoulder and turn back when they have something to say. A moving pointer does nothing.
- With nothing to do for a few minutes they wander off the page and draw nothing while away. They come back when something happens or you return, with an excuse in their own voice.
- A what's-new stop points at the buddy list.
- Each has his own wording for the most common lines (direct message, mention, new node, radio lost and back, no acknowledgement, update, low battery, the summary after a quiet period) in English, Dutch and German, and his own speech balloon.
- With reduced motion set in the system they stand still and only their face changes; facing changes in one step.
- They draw only when something moves, and give their WebGL context back while the tab is in the background, while they are off screen and while they are away.

### Character editor

- **Make your own buddy** under the buddy picker: start from one of the three and change the case, antenna, badge, headwear, glasses, eyes, hair, moustache or beard, top, lettering on the chest and the mug, neckwear, trousers, shoes, what he carries and the speech balloon. Any colour can be picked.
- A made buddy is stored on the server and can be picked in every browser of the install. Its share code passes it on; a code holds a look and a name only.

### API

- `GET/POST /api/buddies/made`, `PUT/DELETE /api/buddies/made/{id}`: buddies made in the editor (at most 24). Migration `_200` adds the `made_buddies` table. The server checks what a stored buddy holds: short plain text and colour numbers only.

### Under the hood

- `frontend/src/buddy/own/` holds the shared character system (see its README). `BuddyFigure` gained an optional `attend`, and a buddy body may have a `voice` and tell the host when it is back from wandering.
