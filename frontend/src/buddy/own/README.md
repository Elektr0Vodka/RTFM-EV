# RTFM-EV's own buddies (`buddy/own/`)

A family of small 3D characters whose heads are beige 1980s terminals: ElektroVodka, Sarkasper and Richard, plus any buddy somebody makes in the character editor. Everything is made in code with three.js. There are no model, texture, font or image files. The `ev` prefix stands for RTFM-EV.

State: in the app. `evFigure.ts` makes one of them a `BuddyPlayer` (own element, balloon, dragging), `agents.ts` lists them and loads this folder on demand, `BuddyHost` sends them to what a line is about, and `components/settings/BuddyEditor.tsx` is the character editor. Buddies made there are stored on the server (`madeBuddies.ts`, `/api/buddies/made`).

## One system, presets on top

All characters share one rig, one set of movements, one screen grid, one set of options and one character-cell output. A character is a preset (`evCharacters.ts`): default options (his parts and colours), the voice of his screen (prompt, large word, his own stock lines) and his idle habits. What he says in balloons is translated text and belongs to the app's catalogs, not to this folder.

## Parts

| File                       | What it does                                                                                                                                                                             | Needs a GPU                       |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `evPalette.ts`             | Colours as numbers (`0xRRGGBB`) and the colour presets.                                                                                                                                  | no                                |
| `evOptions.ts`             | The options every character shares, their checks, and what he carries (`evPropsOf`).                                                                                                     | no                                |
| `evCharacters.ts`          | The three presets.                                                                                                                                                                       | no                                |
| `evEditor.ts`              | The character editor without a user interface: the field list, random looks, and a made buddy (`EvCustomBuddy`) with its checks and its share code.                                      | no                                |
| `evFont.ts`                | The screen font: 5 x 7 dots per letter in a 6 x 8 cell, plus block shapes. Data, not a font file.                                                                                        | no                                |
| `evFace.ts`                | The face as a grid of character cells. `layoutEvFace(state, cols, rows, big, style)` is the only place that decides what is on a screen; `style` is the character's eye shape and voice. | no                                |
| `evFaceCanvas.ts`          | Draws a face grid on a 2D canvas (the screen texture).                                                                                                                                   | no                                |
| `evDims.ts`                | Measurements, the camera and the projection maths: where his feet and his knuckle are in the picture.                                                                                    | no                                |
| `evPose.ts`                | Pose channels, blending, the arm solver (`solveSideArm` keeps arms out of the chest and the case).                                                                                       | no                                |
| `evClips.ts`               | Movements as functions of time: idle, walk, sleep and the actions.                                                                                                                       | no                                |
| `evAnimator.ts`            | Behaviour: blending, walking to a page position, scripts, the notification sequence, wandering off, calm mode, rest. Steps time by hand.                                                 | no                                |
| `evCells.ts`               | The character-cell output: a picture to half blocks with four steps, the face laid over as text.                                                                                         | no                                |
| `evModel.ts`, `evParts.ts` | Build the shared rig with every optional part on it; apply a frame or options.                                                                                                           | no (need `document` for canvases) |
| `evRenderer.ts`            | WebGL: the figure into a target, then one pass for the contour and sRGB. Takes and releases the context.                                                                                 | yes                               |
| `evBuddy.ts`               | The controller a host uses: canvas, loop, visibility, reduced motion.                                                                                                                    | yes                               |

## How a host uses it

```ts
const buddy = new EvBuddy({
  canvas,
  heightPx: 110,
  character: 'richard',
  onFrame: (frame) => {
    // The point between his feet belongs on (frame.x, frame.y) of the page.
    const feet = buddy.feet;
    canvas.style.transform = `translate(${frame.x - feet.x}px, ${frame.y - feet.y}px)`;
    if (frame.events.includes('returned')) sayAnExcuse();
  },
});
buddy.place({ x: 900, y: 600 });
buddy.notify({ count: 3, label: '#test', target: { x: 180, y: 240 } });
buddy.setWander({ stage: { width: innerWidth, height: innerHeight }, home: { x: 900, y: 600 } });
buddy.setCharacter(evCharacterOf(decodeEvCustomBuddy(code)!));
```

- His current picture is the canvas itself (`buddy.picture`), a plain 2D canvas.
- "Go to this anchor" is `buddy.goTo(point)`: he walks so that his knuckle can reach the point. For a target on his left he knocks across his body, so he stands beside it.
- Positions are page pixels; the host moves the canvas. He never touches the DOM outside his canvas.
- `buddy.renderCells(cols, rows)` gives the current pose as character cells, with one accent colour kept (his neckwear) for a renderer that has colours.

## Behaviour rules built in

- Reduced motion (`calm: 'auto'` follows the system setting): he stands still, only his face changes. A notification shows the count and an arrow toward the spot.
- The loop draws every frame only while he acts, about 15 frames a second while he merely breathes, and one frame per face change (the cursor blink) once he is at rest. After 30 s without news the breathing stops.
- Tab in the background or canvas off screen: nothing is drawn, and after 4 s the WebGL context is given back. One context at most, taken when a picture is needed. A lost context is replaced on the next draw; the 2D canvas keeps the last picture meanwhile.
- Wandering off (`setWander`): with nothing to do for a while he walks off the side of the stage and then costs nothing. Any command, `comeBack()`, or (with `returnOnInput`) a pointer move, a key or the tab coming back returns him to his home; a `returned` event is the moment for an excuse. In calm mode he stays put and only looks elsewhere.
- Looking with the user (`setAttention(point)`, or `lookWith({ map, root })` to let the controller feed it): he is a real 3D figure, so he turns to face into the page, with his back to the viewer when the thing is straight ahead and three-quarter back when it is to a side. Head and eyes go first, the body follows 0.4 s later. While he looks he glances back over his shoulder every few seconds, and he turns back, without hurry, when he has something to say. Priority of what counts as attention: the spot a notification points at (part of `notify`: he looks at what he knocked on, then back at the viewer), then the focused or just clicked or tapped element, then a mouse pointer that has rested for 0.9 s. A moving pointer does nothing. In calm mode he changes facing in one step.
- Props are put away while a hand is needed (`mugHide`, `laptopHide` channels). That is a shortcut, not a movement.

## The character editor

`EV_EDITOR_FIELDS` lists every option with its group and what it may hold (a choice, a colour with presets, or lettering with a length). A screen renders that list; the preview page does. A made buddy is an `EvCustomBuddy`: a name, a base character (its habits and lines), a look, a prompt and a large word. `parseEvCustomBuddy` makes one from storage safe; `encodeEvCustomBuddy` and `decodeEvCustomBuddy` turn it into a short code (`ev1.…`) and back. A code holds a look and a name only.

Lettering (badge, chest, mug) is free text reduced to what the screen font can draw.

## Preview page

```
cd frontend
npx vite -c harness/buddies/vite.config.ts
```

Then open `http://localhost:5198/`. In the browser console `await evShots.all()` writes the review screenshots to `docs/plans/elektrovodka/` (through a dev-server route, dev only).

## Tests

`src/test/evPose.test.ts`, `evFace.test.ts`, `evAnimator.test.ts`, `evOptionsCells.test.ts`, `evCharacters.test.ts`, `evEditor.test.ts`, `evClearance.test.ts`. They cover the font, the face layout per character, the options, the pose maths, the arm solver, the projection, the animator (walking, notification, wandering, looking with the user, calm, rest), the cell conversion, the presets, the editor model and share codes, and that no arm passes through the chest or the case in any movement. Not covered by tests: `evFaceCanvas.ts`, `evModel.ts`, `evParts.ts`, `evRenderer.ts` and `evBuddy.ts` (they need a canvas or WebGL). How they look and how smooth they move is checked on the preview page.

## Colours and lint

The colour rule (`local/no-hard-coded-colour`) reads strings. The colours here are numbers in `evPalette.ts`, which is what three.js wants anyway, and CSS strings are built from them in `cssColour`. So this folder needs no entry in `frontend/colour-tokens.json`. Keep it that way: a new colour goes into `evPalette.ts` as a number.
