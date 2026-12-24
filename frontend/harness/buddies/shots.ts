/**
 * Review screenshots, written by the dev server to the folder its config names (docs/plans/buddies/ unless BUDDY_SHOTS_DIR says otherwise).
 * Everything is drawn with instances that step time by hand, so a run gives
 * the same pictures every time. In the browser console:
 * `await evShots.all()` (everything), `await evShots.character('richard')`.
 * A character's files start with his id; `family-*.png` shows all three.
 */
import {
  EV_CHARACTER_IDS,
  EV_EDITOR_FIELDS,
  EV_EXPRESSIONS,
  EvBuddy,
  evFeetPoint,
  evFrameSize,
  randomEvOptions,
  type EvActionName,
  type EvCharacterId,
  type EvFaceState,
  type EvOptions,
  type EvStep,
} from '../../src/buddy/own';
import { drawCells, nameOf, ownActionsOf, SAMPLE_FACES, screenShades, signatureOf } from './shared';

const LIGHT = '#f3f1ec';
const DARK = '#14161a';
const INK = { [LIGHT]: '#1d1c1a', [DARK]: '#e8e6e0' } as Record<string, string>;

function makeBuddy(
  heightPx: number,
  character: EvCharacterId,
  options: Partial<EvOptions> = {}
): EvBuddy {
  return new EvBuddy({
    canvas: document.createElement('canvas'),
    heightPx,
    character,
    options,
    calm: false,
    fidgets: false,
    autoRun: false,
  });
}

function sheet(width: number, height: number, background: string) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.font = '13px system-ui, sans-serif';
  ctx.textBaseline = 'top';
  return { canvas, ctx };
}

async function save(name: string, canvas: HTMLCanvasElement): Promise<void> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error(`no picture for ${name}`);
  const response = await fetch(`/__shot/${name}.png`, { method: 'POST', body: blob });
  if (!response.ok) throw new Error(`saving ${name} failed: ${response.status}`);
}

/** Draw a buddy's picture with its top left at (x, y), in CSS pixels. */
function stamp(ctx: CanvasRenderingContext2D, buddy: EvBuddy, x: number, y: number): void {
  const size = evFrameSize(buddy.height);
  ctx.drawImage(buddy.picture, x, y, size.width, size.height);
}

const outlineFor = (background: string) => (background === DARK ? 'light' : 'dark');

async function views(id: EvCharacterId): Promise<void> {
  const shots: [string, number][] = [
    ['front', 0],
    ['three-quarter', -0.62],
    ['side', -Math.PI / 2],
    ['back', Math.PI],
    ['three-quarter-back', 2.45],
  ];
  const size = evFrameSize(320);
  const buddy = makeBuddy(320, id);
  for (const [name, yaw] of shots) {
    const { canvas, ctx } = sheet(size.width * 2, size.height, LIGHT);
    ctx.fillStyle = DARK;
    ctx.fillRect(size.width, 0, size.width, size.height);
    [LIGHT, DARK].forEach((background, i) => {
      buddy.setOptions({ outline: outlineFor(background) });
      buddy.setViewYaw(yaw);
      buddy.step(0);
      stamp(ctx, buddy, i * size.width, 0);
    });
    await save(`${id}-view-${name}`, canvas);
  }
  buddy.dispose();
}

async function faces(id: EvCharacterId): Promise<void> {
  const size = evFrameSize(320);
  const crop = Math.round(size.height * 0.66);
  const buddy = makeBuddy(320, id);
  const small = makeBuddy(160, id);
  const smallSize = evFrameSize(160);
  const perRow = 5;
  const rows = Math.ceil(EV_EXPRESSIONS.length / perRow);
  const all = sheet(smallSize.width * perRow, (smallSize.height + 22) * rows, LIGHT);
  for (const [i, expr] of EV_EXPRESSIONS.entries()) {
    const face: EvFaceState = SAMPLE_FACES[expr];
    buddy.setExpression(face);
    buddy.step(0);
    const { canvas, ctx } = sheet(size.width, crop, LIGHT);
    ctx.drawImage(buddy.picture, 0, 0, size.width, size.height);
    await save(`${id}-face-${expr}`, canvas);
    small.setExpression(face);
    small.step(0);
    const x = (i % perRow) * smallSize.width;
    const y = Math.floor(i / perRow) * (smallSize.height + 22);
    stamp(all.ctx, small, x, y);
    all.ctx.fillStyle = INK[LIGHT];
    all.ctx.fillText(expr, x + 8, y + smallSize.height + 2);
  }
  await save(`${id}-faces-sheet`, all.canvas);
  buddy.dispose();
  small.dispose();
}

async function sizes(id: EvCharacterId): Promise<void> {
  const heights = [110, 160, 320];
  const widths = heights.map((h) => evFrameSize(h).width);
  const total = widths.reduce((a, b) => a + b, 0) + 40;
  const rowHeight = evFrameSize(320).height;
  const { canvas, ctx } = sheet(total, rowHeight * 2, LIGHT);
  ctx.fillStyle = DARK;
  ctx.fillRect(0, rowHeight, total, rowHeight);
  [LIGHT, DARK].forEach((background, rowIndex) => {
    let x = 10;
    heights.forEach((height, i) => {
      const buddy = makeBuddy(height, id, { outline: outlineFor(background) });
      buddy.setExpression(i === 1 ? SAMPLE_FACES.message : null);
      buddy.step(0);
      const size = evFrameSize(height);
      stamp(ctx, buddy, x, rowIndex * rowHeight + rowHeight - size.height);
      ctx.fillStyle = INK[background];
      ctx.fillText(`${height} px`, x + 6, rowIndex * rowHeight + 6);
      x += widths[i] + 10;
      buddy.dispose();
    });
  });
  await save(`${id}-sizes`, canvas);
}

/** The app size, natural and enlarged four times, on both backgrounds: does it still read? */
async function small(id: EvCharacterId): Promise<void> {
  const shown = [
    SAMPLE_FACES.idle,
    SAMPLE_FACES.message,
    SAMPLE_FACES.unimpressed,
    SAMPLE_FACES.rtfm,
    SAMPLE_FACES.asleep,
  ];
  const size = evFrameSize(110);
  const zoom = 4;
  const rowHeight = size.height * zoom + 12;
  const { canvas, ctx } = sheet(
    (size.width + size.width * zoom + 16) * 2 + 8,
    shown.length * rowHeight,
    LIGHT
  );
  ctx.fillStyle = DARK;
  ctx.fillRect(canvas.width / 2, 0, canvas.width / 2, canvas.height);
  ctx.imageSmoothingEnabled = false;
  [LIGHT, DARK].forEach((background, column) => {
    const buddy = makeBuddy(110, id, { outline: outlineFor(background) });
    shown.forEach((face, i) => {
      buddy.setExpression(face);
      buddy.step(0);
      const x = column * (canvas.width / 2) + 8;
      const y = i * rowHeight + 6;
      stamp(ctx, buddy, x, y + size.height * (zoom - 1));
      ctx.drawImage(buddy.picture, x + size.width + 8, y, size.width * zoom, size.height * zoom);
    });
    buddy.dispose();
  });
  await save(`${id}-small-110`, canvas);
}

/** Looking with the user: head first, the turn, a glance back, the turn back to speak. */
async function lookWith(id: EvCharacterId): Promise<void> {
  const buddy = makeBuddy(240, id);
  const size = evFrameSize(240);
  const labels = [
    'facing us',
    'head and eyes lead',
    'turned to the page',
    'glance over the shoulder',
    'turning back to speak',
    'speaking',
  ];
  const { canvas, ctx } = sheet(size.width * labels.length, size.height + 20, LIGHT);
  let index = 0;
  const snap = () => {
    stamp(ctx, buddy, index * size.width, 0);
    ctx.fillStyle = INK[LIGHT];
    ctx.fillText(labels[index], index * size.width + 8, size.height + 2);
    index++;
  };
  const run = (seconds: number, until?: () => boolean) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      buddy.step(1 / 60);
      if (until?.()) return;
    }
  };
  buddy.step(0);
  snap();
  buddy.setAttention({ x: -300, y: -240 });
  run(0.36);
  snap();
  run(8, () => buddy.animator.isFacingPage && buddy.lastFrame.activity !== 'active');
  snap();
  run(12, () => Math.abs(buddy.lastFrame.pose.headRy) > 1.15);
  run(0.3);
  snap();
  buddy.say(signatureOf(id));
  run(0.45);
  snap();
  run(1.3);
  snap();
  await save(`${id}-look-with`, canvas);
  buddy.dispose();
}

/** Moments of one movement, side by side. */
async function actionStrip(
  id: EvCharacterId,
  name: string,
  steps: EvStep[],
  seconds: number,
  frames = 7
) {
  const buddy = makeBuddy(200, id);
  const size = evFrameSize(200);
  const { canvas, ctx } = sheet(size.width * frames, size.height + 20, LIGHT);
  buddy.run(steps);
  let t = 0;
  for (let i = 0; i < frames; i++) {
    const until = (seconds * (i + 0.5)) / frames;
    while (t < until) {
      buddy.step(1 / 60);
      t += 1 / 60;
    }
    stamp(ctx, buddy, i * size.width, 0);
    ctx.fillStyle = INK[LIGHT];
    ctx.fillText(`${t.toFixed(2)} s`, i * size.width + 8, size.height + 2);
  }
  await save(`${id}-anim-${name}`, canvas);
  buddy.dispose();
}

const SECONDS: Partial<Record<EvActionName, number>> = {
  sip: 2.7,
  bowtie: 2.1,
  crossArms: 3.0,
  chin: 2.8,
  hips: 3.0,
  shrug: 2.3,
  facepalm: 2.6,
  leanBack: 4.4,
  judge: 3.6,
  wince: 3.4,
  type: 3.6,
  fistPump: 1.7,
  wink: 1.3,
};

async function animations(id: EvCharacterId): Promise<void> {
  const one = (name: EvActionName, params = {}): EvStep[] => [{ do: 'act', name, params }];
  for (const name of ownActionsOf(id)) {
    const params = name === 'fistPump' ? { text: '$ gotcha' } : {};
    await actionStrip(id, name.toLowerCase(), one(name, params), SECONDS[name] ?? 2.5);
  }
  await actionStrip(id, 'tap', one('tap'), 2.0);
  await actionStrip(id, 'tap-left', one('tap', { side: -1 }), 2.0);
  await actionStrip(id, 'point', one('point', { dirX: 1, dirY: 0.2 }), 2.1);
  await actionStrip(id, 'wipe', one('wipe'), 2.5);
  await actionStrip(id, 'antenna', one('antenna', { text: '+1 node' }), 2.8);
  await actionStrip(id, 'hop', one('hop'), 0.95);
  await actionStrip(
    id,
    'sleep-wake',
    [{ do: 'sleep' }, { do: 'wait', seconds: 2.4 }, { do: 'wake' }],
    4.2
  );
  await actionStrip(id, 'talk', [{ do: 'say', text: signatureOf(id) }], 3.0);
  await actionStrip(id, 'walk-side', [{ do: 'walk', to: { x: 900, y: 0 } }], 1.6, 8);
  await actionStrip(id, 'walk-toward', [{ do: 'walk', to: { x: 0, y: 900 } }], 1.6, 8);
  await actionStrip(id, 'walk-away', [{ do: 'walk', to: { x: 0, y: -900 } }], 1.6, 8);
  await actionStrip(
    id,
    'turn',
    [
      { do: 'turn', yaw: Math.PI / 2 },
      { do: 'turn', yaw: Math.PI },
      { do: 'turn', yaw: -Math.PI / 2 },
      { do: 'turn', yaw: 0 },
    ],
    1.9,
    8
  );
}

/** The headline sequence against a drawn page: count, walk, knock, look. */
async function tapStrip(id: EvCharacterId): Promise<void> {
  const W = 430;
  const H = 300;
  const moments = [0.5, 1.45, 2.0, 2.6, 0, 0, 0];
  const labels = [
    'count on his face',
    'on his way',
    'walking',
    'arriving',
    'first knock',
    'second knock',
    'afterwards',
  ];
  const target = { x: 150, y: 76 };
  const homeAt = { x: 360, y: 280 };
  const buddy = makeBuddy(110, id);
  const feet = evFeetPoint(110);
  buddy.place(homeAt);
  buddy.notify({ count: 3, label: '#test', target });
  const { canvas, ctx } = sheet(W * moments.length, H + 22, LIGHT);
  const page = (x0: number, hit: boolean) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x0, 0, 170, H);
    ctx.fillStyle = '#d8d4ca';
    ctx.fillRect(x0 + 170, 0, 1, H);
    ctx.fillRect(x0 + W - 1, 0, 1, H + 22);
    ['#public', '#test', '#noord', 'Alice'].forEach((label, i) => {
      const y = 22 + i * 36;
      ctx.fillStyle = '#ebe8e0';
      ctx.fillRect(x0 + 8, y, 154, 28);
      ctx.fillStyle = '#1d1c1a';
      ctx.fillText(label, x0 + 16, y + 7);
      if (label === '#test') {
        ctx.fillStyle = '#c23a2e';
        ctx.beginPath();
        ctx.roundRect(x0 + 137, y + 5, 26, 18, 9);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillText('3', x0 + 146, y + 7);
        if (hit) {
          ctx.strokeStyle = '#2f6f77';
          ctx.lineWidth = 2;
          ctx.strokeRect(x0 + 7, y - 1, 156, 30);
        }
      }
    });
  };
  let t = 0;
  let knocks = 0;
  let index = 0;
  let afterTimer = -1;
  const snap = (hit: boolean) => {
    const x0 = index * W;
    page(x0, hit);
    const frame = buddy.lastFrame;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, W, H);
    ctx.clip();
    stamp(ctx, buddy, x0 + frame.x - feet.x, frame.y - feet.y);
    ctx.restore();
    ctx.fillStyle = INK[LIGHT];
    ctx.fillText(`${labels[index]} (${t.toFixed(1)} s)`, x0 + 8, H + 4);
    index++;
  };
  while (index < moments.length && t < 14) {
    const frame = buddy.step(1 / 60);
    t += 1 / 60;
    if (index < 4) {
      if (t >= moments[index]) snap(false);
      continue;
    }
    if (frame.events.includes('knock')) {
      knocks++;
      if (knocks <= 2) {
        // One more frame so the ring is visible.
        buddy.step(1 / 30);
        t += 1 / 30;
        snap(true);
        if (knocks === 2) afterTimer = t + 1.6;
      }
    } else if (afterTimer > 0 && t >= afterTimer) {
      snap(false);
    }
  }
  await save(`${id}-tap-strip`, canvas);
  buddy.dispose();
}

async function cells(id: EvCharacterId): Promise<void> {
  const grids: [number, number][] = [
    [40, 20],
    [60, 30],
    [80, 40],
  ];
  const buddy = makeBuddy(320, id);
  const tiles: HTMLCanvasElement[] = [];
  for (const face of [SAMPLE_FACES.idle, SAMPLE_FACES.message]) {
    buddy.setExpression(face);
    buddy.step(0);
    for (const [cols, rows] of grids) {
      const frame = buddy.renderCells(cols, rows);
      if (!frame) continue;
      const tile = document.createElement('canvas');
      drawCells(tile, frame, screenShades(buddy));
      tiles.push(tile);
    }
  }
  const width = tiles.slice(0, 3).reduce((sum, tile) => sum + tile.width + 12, 12);
  const height = Math.max(...tiles.map((tile) => tile.height));
  const { canvas, ctx } = sheet(width, height * 2 + 36, '#0b0f0c');
  tiles.forEach((tile, i) => {
    const x = tiles.slice(Math.floor(i / 3) * 3, i).reduce((sum, t) => sum + t.width + 12, 12);
    ctx.drawImage(tile, x, 12 + Math.floor(i / 3) * (height + 12));
  });
  await save(`${id}-cells`, canvas);
  buddy.dispose();
}

/** Other looks on the same rig. Only for ElektroVodka: the parts are shared anyway. */
async function custom(): Promise<void> {
  const variants: [string, Partial<EvOptions>][] = [
    ['default', {}],
    ['amber, burgundy', { screen: 'amber', topColour: 'burgundy', neckwearColour: 'yellow' }],
    [
      'white, grey case',
      {
        screen: 'white',
        caseColour: 'grey',
        topColour: 'navy',
        hairColour: 'black',
        moustacheColour: 'black',
      },
    ],
    [
      'handlebar, ginger',
      {
        moustache: 'handlebar',
        moustacheColour: 'ginger',
        hairColour: 'ginger',
        topColour: 'forest',
      },
    ],
    [
      'trimmed, brush hair',
      {
        moustache: 'trimmed',
        hair: 'brush',
        hairColour: 'grey',
        moustacheColour: 'grey',
        topColour: 'charcoal',
        neckwearColour: 'petrol',
      },
    ],
    [
      'no mug, graphite',
      { mug: 'none', caseColour: 'graphite', topColour: 'mustard', neckwearColour: 'black' },
    ],
  ];
  const size = evFrameSize(200);
  const { canvas, ctx } = sheet(size.width * variants.length, size.height + 22, LIGHT);
  variants.forEach(([label, options], i) => {
    const buddy = makeBuddy(200, 'elektrovodka', options);
    buddy.step(0);
    stamp(ctx, buddy, i * size.width, 0);
    ctx.fillStyle = INK[LIGHT];
    ctx.fillText(label, i * size.width + 8, size.height + 3);
    buddy.dispose();
  });
  await save('elektrovodka-custom', canvas);
}

/** One figure per value of an editor field, so every part can be seen. */
async function wearables(): Promise<void> {
  const size = evFrameSize(150);
  const rows = EV_EDITOR_FIELDS.filter((field) => field.kind === 'choice');
  const widest = Math.max(
    ...rows.map((field) => (field.kind === 'choice' ? field.choices.length : 0))
  );
  const rowHeight = size.height + 20;
  const { canvas, ctx } = sheet(120 + widest * size.width, rows.length * rowHeight, LIGHT);
  rows.forEach((field, r) => {
    if (field.kind !== 'choice') return;
    ctx.fillStyle = INK[LIGHT];
    ctx.fillText(field.key, 8, r * rowHeight + size.height / 2);
    field.choices.forEach((value, c) => {
      const extra: Partial<EvOptions> =
        field.key === 'mug' ? { mugText: 'RTFM' } : field.key === 'eyes' ? {} : {};
      const buddy = makeBuddy(150, 'elektrovodka', {
        [field.key]: value,
        ...extra,
      } as Partial<EvOptions>);
      buddy.step(0);
      stamp(ctx, buddy, 120 + c * size.width, r * rowHeight);
      ctx.fillStyle = INK[LIGHT];
      ctx.fillText(value, 120 + c * size.width + 10, r * rowHeight + size.height + 2);
      buddy.dispose();
    });
  });
  await save('editor-parts', canvas);
}

/** Buddies somebody could make: a few picked by hand and a few at random. */
async function made(): Promise<void> {
  let seed = 20261224;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const byHand: [string, EvCharacterId, Partial<EvOptions>][] = [
    [
      'Nachtuil',
      'sarkasper',
      {
        headwear: 'beanie',
        headwearColour: 'orange',
        glasses: 'shades',
        chestText: 'PA3XYZ',
        handItem: 'radio',
        screen: 'amber',
      },
    ],
    [
      'Professor',
      'elektrovodka',
      {
        headwear: 'top-hat',
        glasses: 'square',
        neckwear: 'tie',
        top: 'cardigan',
        topColour: 'burgundy',
        handItem: 'manual',
        moustache: 'handlebar',
      },
    ],
    [
      'DJ Hop',
      'richard',
      {
        headwear: 'headphones',
        headwearColour: 'red',
        hair: 'mohawk',
        hairColour: 'ginger',
        screen: 'violet',
        eyes: 'slant',
        chestText: '868 MHz',
        handItem: 'none',
        mug: 'none',
        glasses: 'none',
      },
    ],
    [
      'Opa',
      'elektrovodka',
      {
        moustache: 'beard',
        moustacheColour: 'grey',
        hair: 'curls',
        hairColour: 'grey',
        neckwear: 'scarf',
        neckwearColour: 'green',
        top: 'sweater',
        topColour: 'forest',
        antenna: 'whip',
      },
    ],
  ];
  const size = evFrameSize(210);
  const count = byHand.length + 4;
  const { canvas, ctx } = sheet(size.width * count, size.height + 22, LIGHT);
  for (let i = 0; i < count; i++) {
    const [name, base, options] =
      i < byHand.length
        ? byHand[i]
        : ([
            'random ' + (i - byHand.length + 1),
            'elektrovodka',
            randomEvOptions(random, makeBuddy(1, 'elektrovodka').getOptions()),
          ] as const);
    const buddy = makeBuddy(210, base, options);
    buddy.step(0);
    stamp(ctx, buddy, i * size.width, 0);
    ctx.fillStyle = INK[LIGHT];
    ctx.fillText(name, i * size.width + 10, size.height + 3);
    buddy.dispose();
  }
  await save('editor-made', canvas);
}

/** All three standing together, on a light and a dark page, at 320 and at 110 px. */
async function familyShots(): Promise<void> {
  for (const [name, height] of [
    ['family', 320],
    ['family-110', 110],
  ] as const) {
    const size = evFrameSize(height);
    const gap = Math.round(size.width * 0.78);
    const width = gap * 2 + size.width;
    const { canvas, ctx } = sheet(width, (size.height + 22) * 2, LIGHT);
    ctx.fillStyle = DARK;
    ctx.fillRect(0, size.height + 22, width, size.height + 22);
    [LIGHT, DARK].forEach((background, rowIndex) => {
      EV_CHARACTER_IDS.forEach((id, i) => {
        const buddy = makeBuddy(height, id, { outline: outlineFor(background) });
        buddy.step(0);
        const y = rowIndex * (size.height + 22);
        stamp(ctx, buddy, i * gap, y);
        ctx.fillStyle = INK[background];
        ctx.fillText(nameOf(id), i * gap + size.width / 2 - 34, y + size.height + 3);
        buddy.dispose();
      });
    });
    await save(name, canvas);
  }
  // Each in a pose of his own.
  const size = evFrameSize(260);
  const gap = Math.round(size.width * 0.8);
  const { canvas, ctx } = sheet(gap * 2 + size.width, size.height + 22, LIGHT);
  const poses: [EvCharacterId, EvActionName, number][] = [
    ['elektrovodka', 'hips', 1.4],
    ['sarkasper', 'shrug', 1.1],
    ['richard', 'fistPump', 0.32],
  ];
  poses.forEach(([id, action, at], i) => {
    const buddy = makeBuddy(260, id);
    buddy.play(action, action === 'fistPump' ? { text: '$ gotcha' } : {});
    for (let t = 0; t < at; t += 1 / 60) buddy.step(1 / 60);
    stamp(ctx, buddy, i * gap, 0);
    ctx.fillStyle = INK[LIGHT];
    ctx.fillText(`${nameOf(id)}: "${signatureOf(id)}"`, i * gap + 30, size.height + 3);
    buddy.dispose();
  });
  await save('family-poses', canvas);
}

/** Mean draw time over `frames` frames of a busy animation, with the GPU made to finish. */
function measure(heightPx: number, frames = 240, id: EvCharacterId = 'elektrovodka') {
  const buddy = makeBuddy(heightPx, id);
  buddy.run([{ do: 'walk', to: { x: 5000, y: 0 } }]);
  buddy.step(1 / 60);
  const canvas = buddy.picture;
  const ctx = canvas.getContext('2d')!;
  const started = performance.now();
  for (let i = 0; i < frames; i++) {
    buddy.step(1 / 60);
    // Reading a pixel back makes the browser finish the frame before the clock stops.
    ctx.getImageData(0, 0, 1, 1);
  }
  const total = performance.now() - started;
  const info = buddy.renderer.info();
  buddy.dispose();
  return { heightPx, frames, meanMs: total / frames, info };
}

export function installShots(page: { studio: EvBuddy; walker: EvBuddy; family: EvBuddy[] }): void {
  const character = async (id: EvCharacterId) => {
    await views(id);
    await faces(id);
    await sizes(id);
    await small(id);
    await animations(id);
    await lookWith(id);
    await tapStrip(id);
    await cells(id);
    return `saved ${id}`;
  };
  const all = async () => {
    for (const id of EV_CHARACTER_IDS) await character(id);
    await custom();
    await wearables();
    await made();
    await familyShots();
    return 'saved';
  };
  Object.assign(window, {
    evShots: {
      all,
      character,
      views,
      faces,
      sizes,
      small,
      animations,
      lookWith,
      tapStrip,
      cells,
      custom,
      wearables,
      made,
      familyShots,
      actionStrip,
      measure,
    },
    evPage: page,
  });
}
