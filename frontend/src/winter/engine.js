/* global window, performance */
// The winter overlay: falling snow, snow that settles at the bottom of the
// window until the pointer ploughs it off an edge, frost, and the snowman with
// everybody who passes him. One fixed canvas, no imports, no files, no network.
//
// The canvas takes no clicks (pointer-events: none); it reads the pointer on the
// document. A press on something of the app (`ignore`) is never the overlay's,
// and a press the overlay does use (a present, a part, the snowman, the shovel)
// is kept from the app (swallow()), so it cannot also press what lies under it.
// Nothing runs while the tab is hidden, or while there is nothing to draw.
//
// Colours come from --snow-ink, --snow-deep and --snow-shade on <html>, read by
// setPalette(). The choices, the words and the menu are controller.ts's side;
// engine.d.ts lists what this module offers.

// The named steps a visitor chooses from. intensity: flakes is a share of the
// full flake count, speed scales the fall speed. buildup: a share of the full
// rate at which the settled snow grows (the same at every intensity; the
// maximum height and the plough do not change; 'off' adds nothing and keeps the
// layer that is there). 'normal' is the default.

// the snowman's parts and how many kinds of each there are
export const SNOW_PARTS = { hat: 9, nose: 3, scarf: 5, arm: 3, glasses: 2, antenna: 2 };
// the parts no present holds: each comes from hitting one rare visitor
export const SNOW_RARE = { gold: 'antenna:1', ufo: 'hat:6' };

export const SNOW_STEPS = {
  intensity: {
    light: { flakes: 0.4, speed: 0.8 },
    normal: { flakes: 0.65, speed: 0.9 },
    heavy: { flakes: 1, speed: 1 },
  },
  buildup: { off: 0, slow: 0.1, normal: 1 / 3, fast: 1 },
  frost: { off: 0, slow: 1200, normal: 600, fast: 180 }, // s until the whole screen is frozen
  pace: { calm: 160, normal: 60, busy: 25 }, // s, about, between the snowman's lines and between passers-by
};
const stepName = (kind, name) =>
  Object.prototype.hasOwnProperty.call(SNOW_STEPS[kind], name) ? name : 'normal';

const PALETTES = {
  light: { ink: '#e9eff7', deep: '#c9d6e6', shade: 'rgba(52, 74, 104, 0.42)' },
  dark: { ink: '#ffffff', deep: '#d4e0ee', shade: 'rgba(0, 0, 0, 0)' },
};
// a press on one of these is the app's, never the overlay's
const IGNORE = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  'summary',
  'canvas',
  'form',
  '[contenteditable]',
  '[draggable="true"]',
  '.cursor-pointer',
  '.maplibregl-map',
  '[data-buddy]',
  ...[
    'button',
    'link',
    'menu',
    'menuitem',
    'listbox',
    'option',
    'combobox',
    'tab',
    'switch',
    'checkbox',
    'radio',
    'slider',
    'separator',
    'dialog',
    'alertdialog',
    'application',
  ].map((role) => '[role="' + role + '"]'),
].join(', ');
// a present opens and a shovel is taken also over a button, not through one of these
const OVER = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
const CELL = 3; // px of width per cell of the settled snow
const SPRITES = 6; // flake drawings, by depth
const TAU = Math.PI * 2;
const PASSERS = ['crook', 'clown', 'acrobat', 'baron', 'cyclist', 'tinkerer', 'node'];
const LINE_KINDS = [
  'idle',
  'hurt',
  'spot',
  'greet',
  'rare',
  'open',
  'rude',
  'rudeSwear',
  'avenge',
  'avenged',
  'santaFist',
  'santaBeat',
  'ghost',
  'ghostMiss',
  'back',
  'parrot',
  'parrotHurt',
  'clownJeer',
  'thief',
  ...PASSERS,
  ...PASSERS.map((k) => k + 'Hurt'),
  ...PASSERS.map((k) => k + 'Greet'),
];
// how a landed flake spreads over the cells around it (a bell, sums to 1)
const KERNEL = (() => {
  const k = [];
  let t = 0;
  for (let j = -5; j <= 5; j++) {
    const v = Math.exp(-(j * j) / 8);
    k.push(v);
    t += v;
  }
  return k.map((v) => v / t);
})();

// createSnowfall: the overlay. Options, all optional:
//   parent   where the canvas goes (document.body)
//   zIndex   its stacking level (10); keep buttons that must stay usable above it
//   maxPile  the highest the settled snow grows, in px (72; 10 % of a short screen)
//   density  how many flakes at 'heavy': 1 is one per 6500 px² of screen
//   intensity 'light', 'normal' or 'heavy' (SNOW_STEPS): flake count and fall speed
//   buildup  'off', 'slow', 'normal' or 'fast': how fast the settled snow grows
//   reduced  draw the snow still (prefers-reduced-motion). The snowman and the
//            passers-by, off until asked for, still move
//   pushRadius  how far the pointer reaches into the falling snow, px (100)
//   pushStrength how hard a moving pointer pushes flakes (1; 0 turns it off)
//   blowRadius  how far a gust of the snowblower reaches, px (300)
//   blowStrength how hard it blows (1)
//   lines    what is said (nothing): the snowman's idle, hurt and spot (a crook
//            passes); each passer-by's own crook, clown, acrobat, baron, and
//            cyclist, tinkerer, node, and <name>Hurt for each when hit; greet,
//            rare and <name>Greet: [passer's words, snowman's answer] pairs;
//            thief: the snowman when its hat is taken; open: [its greeting, the
//            answer] pairs; rude: what it says when nobody answers;
//            clownJeer: what it shouts now and then as the clown passes;
//            rudeSwear and clownJeer are only used with `swearing`; avenge and
//            avenged: the acrobat, who answers the jeer with snowballs;
//            santaFist (shot down, he rides off) and santaBeat (he has beaten
//            the snowman up)
//   excuses  what the snowman says when arriveLate() brings him in (nothing):
//            { generic, swear, parts }, or a function answering that, read at
//            each arrival (for a language switch). swear joins with `swearing`.
//            parts: { 'hat:7': [...], scarf: [...], noarms: [...] }, keyed by a
//            part's 't:v', its type, or noarms; only what he wears is used
//   swearing the snowman may swear (false); setSwearing() changes it
//   sound    the blower's engine, and a whoosh and a thud for the snowball
//            (false); setSound() changes it
//   ignore   a press inside these (CSS selector) does not use the tool: links,
//            buttons, form fields, menus and maps
//   frost    'off', 'slow', 'normal' or 'fast': while a lot of snow lies, ice
//            grows in from the edges and in time covers the screen
//   onDestroyed  called each time a snowman is reduced to a heap
//   onPasserHit  called for each of the visitor's snowballs that hits a passer-by
//   onThrow  called for each snowball the visitor throws
//   talk     the snowman shows its lines (true); setTalk() changes it
//   design   the snowman's parts, [{ t, v, dx, up, rot }] (rot in degrees, left
//            out when upright; up to 24); onDesign(design) when the
//            visitor moves one
//   lines.haunt  a word: a passer-by whose line holds it has a ghost trailing it,
//            which comments with one of lines.ghost. A snowball flies through it,
//            and it may mock the thrower (lines.ghostMiss); a gust (blow) pushes
//            it about
//   floor    px at the bottom of the window that stay free: the snow lies, and
//            everybody walks, on top of them (0); setFloor()
//   unlocked ['hat:1', ...] parts found so far; onUnlock(type, v) when a
//            present from Santa brings one (he flies by with the passers-by);
//            onPresent() when one has landed and waits to be clicked; waiting
//            (true) when one from an earlier visit is still unopened
//   pace     'calm', 'normal' or 'busy': how often things happen; setPace()
//   dry      hits on Santa since his last crash; onSanta(dry) after each
//   gentle   the pointer does not hurt the snowman or push the snow (false);
//            setGentle(). Without it, passing over the snowman hurts it only
//            with the shovel in sight at the pointer; with a tool in hand only
//            using it does, and with nothing in hand a press or tap on it does
//   shovel   the pointer can push the snow from the start (true); false: a
//            shovel stands in the snow to be picked up first, then onShovel()
//   win      the window (for tests)
export function createSnowfall(opts = {}) {
  const win = opts.win || window;
  const doc = win.document;
  const zIndex = opts.zIndex == null ? 10 : opts.zIndex;
  const density = opts.density == null ? 1 : opts.density;
  const reduced = !!opts.reduced;
  const maxPileOpt = opts.maxPile || 72;
  const pushR = opts.pushRadius == null ? 100 : opts.pushRadius;
  const pushK = opts.pushStrength == null ? 1 : opts.pushStrength;
  const blowR = opts.blowRadius == null ? 300 : opts.blowRadius;
  const blowK = opts.blowStrength == null ? 1 : opts.blowStrength;
  let tool = null,
    holding = null,
    downAt = null;
  let balls = [],
    splats = [];
  let combo = 0,
    floats = []; // hits in a row, and the numbers that rise from them
  let frostStep = stepName('frost', opts.frost),
    frost = 0,
    frostCv = null,
    iceCv = null,
    iceAt = -1;
  const ignore = opts.ignore || IGNORE;
  let sound = !!opts.sound,
    audio = null,
    hiss = null;
  const played = { throw: 0, hit: 0 };
  let manOn = false,
    man = null,
    parts = [],
    avenger = null;
  let swearing = !!opts.swearing,
    gentle = !!opts.gentle;
  let motor = null; // the blower's running engine
  let talk = opts.talk !== false;
  const lines = {};
  let haunt = '';
  function setLines(next) {
    const from = next || {};
    for (const k of LINE_KINDS) lines[k] = from[k] || [];
    haunt = from.haunt || '';
  }
  setLines(opts.lines);
  const pick = (list) =>
    talk && list.length ? list[Math.floor(Math.random() * list.length)] : null;
  let runOn = false,
    run = null,
    runTimer = null;
  let intensity = stepName('intensity', opts.intensity);
  let buildup = stepName('buildup', opts.buildup);

  const canvas = doc.createElement('canvas');
  canvas.className = 'winter-snow';
  canvas.setAttribute('aria-hidden', 'true');
  const cs = canvas.style;
  cs.position = 'fixed';
  cs.left = '0';
  cs.top = '0';
  cs.width = '100%';
  cs.pointerEvents = 'none';
  cs.zIndex = String(zIndex);
  cs.userSelect = 'none';
  let ctx = canvas.getContext('2d'); // preview() borrows it
  const pileCv = doc.createElement('canvas');
  const pctx = pileCv.getContext('2d');

  let floor = Math.max(0, Number(opts.floor) || 0);
  let pileRoom = opts.pileRoom > 0 ? opts.pileRoom : Infinity; // no snow higher than this
  let W = 0,
    H = 0,
    dpr = 1,
    quality = 1,
    maxPile = maxPileOpt;
  let fall = false,
    pile = false,
    started = false,
    raf = 0,
    last = 0,
    t = 0;
  let pal = PALETTES.dark,
    sprites = [];
  let flakes = [],
    chunks = [];
  let heights = new Float32Array(0),
    pileDirty = false,
    pileDrawn = 0,
    pileTop = 0;
  let workEma = 0,
    gapEma = 16,
    slowFrames = 0;
  let px = null,
    py = null,
    mvx = 0,
    mvy = 0,
    pvx = 0,
    pvy = 0;
  const counts = { landed: 0, ploughedOff: 0, frames: 0 };

  /* ---- palette ------------------------------------------------------------ */
  function readPalette() {
    const st = win.getComputedStyle(doc.documentElement);
    const v = (n) => st.getPropertyValue(n).trim();
    const dark = win.matchMedia && win.matchMedia('(prefers-color-scheme: dark)').matches;
    const fb = dark ? PALETTES.dark : PALETTES.light;
    return {
      ink: v('--snow-ink') || fb.ink,
      deep: v('--snow-deep') || fb.deep,
      shade: v('--snow-shade') || fb.shade,
    };
  }
  // A flake drawing: a soft round of ink, with the shade drawn under it a
  // little lower so it shows on a light ground. Depth 0 is far, 1 near.
  function makeSprites() {
    sprites = [];
    for (let i = 0; i < SPRITES; i++) {
      const z = i / (SPRITES - 1);
      const r = 0.8 + z * 3.4; // css px
      const soft = z > 0.85 ? 0.85 : 0.35 + (1 - z) * 0.35; // near: blurred, far: soft
      const pad = r * 0.9 + 2;
      const size = Math.ceil((r + pad) * 2 * dpr);
      const c = doc.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      const mid = size / 2,
        R = r * dpr;
      const blob = (color, dy, scale) => {
        const gr = g.createRadialGradient(mid, mid + dy, 0, mid, mid + dy, R * scale);
        gr.addColorStop(0, color);
        gr.addColorStop(Math.max(0, 1 - soft), color);
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.beginPath();
        g.arc(mid, mid + dy, R * scale, 0, TAU);
        g.fill();
      };
      blob(pal.shade, R * 0.35, 1.35);
      blob(pal.ink, 0, 1);
      sprites.push({ c, half: size / 2 / dpr, size: size / dpr });
    }
  }

  /* ---- size ------------------------------------------------------------- */
  function fitPile() {
    maxPile = Math.min(maxPileOpt, Math.max(24, Math.round(H * 0.1)), pileRoom);
  }
  const maxHeap = () => Math.min(maxPile * 1.6, pileRoom); // pushed together
  function resize() {
    const w = win.innerWidth,
      h = Math.max(120, win.innerHeight - floor);
    const nd = Math.min(win.devicePixelRatio || 1, quality < 0.5 ? 1 : 1.5);
    const dprChanged = nd !== dpr;
    if (w === W && h === H && !dprChanged && canvas.width) return;
    const oldW = W || w,
      oldH = H || h;
    W = w;
    H = h;
    dpr = nd;
    canvas.style.height = H + 'px';
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    pileCv.width = canvas.width;
    pileCv.height = Math.round((maxPileOpt * 1.8 + 8) * dpr);
    fitPile();
    // keep the settled snow: sample the old cells at the new width
    const n = Math.ceil(W / CELL) + 1;
    const old = heights;
    heights = new Float32Array(n);
    if (old.length)
      for (let i = 0; i < n; i++)
        heights[i] = Math.min(
          maxHeap(),
          old[Math.min(old.length - 1, Math.round((i * (old.length - 1)) / Math.max(1, n - 1)))]
        );
    for (const f of flakes) {
      f.x *= W / oldW;
      f.y *= H / oldH;
    }
    if (dprChanged || !sprites.length) makeSprites();
    if (man) man.x = (man.x * W) / oldW;
    fitFlakes();
    pileDirty = true;
  }
  function target() {
    return Math.round(
      Math.max(24, Math.min(420, ((W * H) / 6500) * density)) *
        quality *
        SNOW_STEPS.intensity[intensity].flakes
    );
  }
  function newFlake(top) {
    const z = Math.pow(Math.random(), 1.7); // more far flakes than near ones
    return {
      x: Math.random() * W,
      y: top ? -10 - Math.random() * 40 : Math.random() * H,
      z,
      s: Math.min(SPRITES - 1, Math.round(z * (SPRITES - 1))),
      vy: 16 + z * 52 + Math.random() * 10,
      sway: 6 + Math.random() * 18,
      ph: Math.random() * TAU,
      fq: 0.4 + Math.random() * 0.9,
      a: 0.35 + z * 0.6,
      ix: 0,
      iy: 0, // push from the pointer, px/s; fades away
    };
  }
  function fitFlakes() {
    const n = target();
    while (flakes.length < n) flakes.push(newFlake(false));
    if (flakes.length > n) flakes.length = n;
  }

  /* ---- settled snow ----------------------------------------------------- */
  const cellAt = (x) => Math.max(0, Math.min(heights.length - 1, Math.round(x / CELL)));
  const surface = (x) => heights[cellAt(x)] || 0;
  function deposit(x, amount) {
    const c = cellAt(x);
    // a soft heap over eleven cells; it grows slower as it nears the top
    for (let j = -5; j <= 5; j++) {
      const i = c + j;
      if (i < 0 || i >= heights.length) continue;
      const room = Math.max(0, 1 - heights[i] / maxPile);
      heights[i] += amount * KERNEL[j + 5] * room * room;
    }
    pileDirty = true;
  }
  // A flake landed. Fewer or slower flakes add more each, so the layer grows at
  // the buildup step's rate whatever the intensity. What goes over one full
  // flake's worth lands elsewhere, so no heap gets spiky.
  function land(x, amount) {
    const st = SNOW_STEPS.intensity[intensity];
    let left = (amount * SNOW_STEPS.buildup[buildup]) / (st.flakes * st.speed);
    for (let at = x; left > 0; at = Math.random() * W) {
      deposit(at, Math.min(left, amount));
      left -= amount;
    }
  }
  // Snow slumps where it stands steeper than about 25 degrees.
  function relax(passes) {
    const n = heights.length,
      slope = CELL * 0.45,
      cap = maxHeap();
    let moved = 0;
    for (let p = 0; p < passes; p++) {
      for (let i = 0; i < n - 1; i++) {
        const d = heights[i] - heights[i + 1];
        const ex = Math.abs(d) - slope;
        if (ex > 0.01) {
          const m = ex * 0.35 * Math.sign(d);
          heights[i] -= m;
          heights[i + 1] += m;
          moved += Math.abs(m);
        }
      }
      for (let i = 0; i < n; i++)
        if (heights[i] > cap) {
          moved += heights[i] - cap;
          heights[i] = cap;
        }
    }
    if (moved > 0.01) pileDirty = true;
    return moved;
  }
  function pileStats() {
    let max = 0,
      sum = 0;
    for (let i = 0; i < heights.length; i++) {
      const v = heights[i];
      if (v > max) max = v;
      sum += v;
    }
    return { max, mean: heights.length ? sum / heights.length : 0 };
  }
  // The quiet layer a still (reduced-motion) page shows: about 40 % of the
  // cap, in long gentle waves.
  function quietLayer() {
    const a = Math.random() * TAU,
      b = Math.random() * TAU;
    for (let i = 0; i < heights.length; i++) {
      const x = i * CELL;
      heights[i] = maxPile * (0.4 + 0.12 * Math.sin(x / 140 + a) + 0.07 * Math.sin(x / 47 + b));
    }
    pileDirty = true;
  }
  function drawPile() {
    const ph = pileCv.height / dpr; // the strip height, css px
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    pctx.clearRect(0, 0, W, ph);
    let top = 0;
    for (let i = 0; i < heights.length; i++) if (heights[i] > top) top = heights[i];
    pileTop = top;
    pileDrawn = performance.now();
    pileDirty = false;
    if (top < 0.4) return;
    // the surface, smoothed over five cells so the cells never show
    const n = heights.length;
    const at = (i) => heights[Math.max(0, Math.min(n - 1, i))];
    const y = (i) => ph - (at(i - 2) + 4 * at(i - 1) + 6 * at(i) + 4 * at(i + 1) + at(i + 2)) / 16;
    pctx.beginPath();
    pctx.moveTo(0, ph);
    pctx.lineTo(0, y(0));
    for (let i = 1; i < heights.length; i++) {
      const xm = (i - 0.5) * CELL,
        ym = (y(i - 1) + y(i)) / 2;
      pctx.quadraticCurveTo((i - 1) * CELL, y(i - 1), xm, ym);
    }
    pctx.lineTo(W, y(heights.length - 1));
    pctx.lineTo(W, ph);
    pctx.closePath();
    const gr = pctx.createLinearGradient(0, ph - top, 0, ph);
    gr.addColorStop(0, pal.ink);
    gr.addColorStop(1, pal.deep);
    pctx.save();
    pctx.shadowColor = pal.shade;
    pctx.shadowBlur = 10;
    pctx.shadowOffsetY = -1;
    pctx.fillStyle = gr;
    pctx.fill();
    pctx.restore();
    // a lit rim along the top
    pctx.save();
    pctx.clip();
    pctx.lineWidth = 2;
    pctx.strokeStyle = 'rgba(255,255,255,0.85)';
    pctx.stroke();
    pctx.restore();
  }

  /* ---- plough ------------------------------------------------------------- */
  // plough(x0, y0, x1, y1): the pointer moved from (x0, y0) to (x1, y1), in
  // viewport px. Within 18 px of the pointer the snow is cut down to the
  // pointer's round, and what was cut lands just ahead of it, in the
  // direction of movement (or toward the nearer edge for an up or down
  // movement). Snow that lands past an edge falls off the screen.
  const R = 18;
  function plough(x0, y0, x1, y1) {
    if (!pile || !heights.length) return 0;
    if (Math.max(y0, y1) < H - pileStats().max - R) return 0;
    const dx = x1 - x0;
    const dir = Math.abs(dx) > 0.5 ? Math.sign(dx) : x1 < W / 2 ? -1 : 1;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, y1 - y0) / CELL));
    let cut = 0,
      off = 0;
    for (let s = 1; s <= steps; s++) {
      const x = x0 + (dx * s) / steps,
        y = y0 + ((y1 - y0) * s) / steps;
      const lvl = H - y; // the pointer's height above the bottom
      let here = 0;
      const c0 = Math.floor((x - R) / CELL),
        c1 = Math.ceil((x + R) / CELL);
      for (let i = Math.max(0, c0); i <= Math.min(heights.length - 1, c1); i++) {
        const ddx = i * CELL - x;
        if (Math.abs(ddx) > R) continue;
        const floor = Math.max(0, lvl - Math.sqrt(R * R - ddx * ddx));
        if (heights[i] > floor) {
          here += heights[i] - floor;
          heights[i] = floor;
        }
      }
      if (here <= 0) continue;
      cut += here;
      // ahead of the blade: cells R to R + 15 px in the direction of travel
      const a0 = x + dir * (R + CELL),
        cells = 5;
      for (let j = 0; j < cells; j++) {
        const ax = a0 + dir * j * CELL;
        const i = Math.round(ax / CELL);
        const part = here / cells;
        if (i < 0 || i >= heights.length) {
          off += part;
          continue;
        }
        heights[i] += part;
      }
    }
    if (cut > 0) {
      pileDirty = true;
      if (off > 0) spill(dir < 0 ? 0 : W, off, dir);
      wake();
    }
    return cut;
  }
  // Snow over the edge: a few clumps that tumble off the screen.
  function spill(x, amount, dir) {
    counts.ploughedOff += amount;
    if (reduced) return;
    const n = Math.min(6, Math.ceil(amount / 40));
    for (let k = 0; k < n && chunks.length < 140; k++) {
      chunks.push({
        x,
        y: H - surface(x) - Math.random() * 6,
        vx: dir * (40 + Math.random() * 90),
        vy: -20 - Math.random() * 60,
        s: 3 + Math.floor(Math.random() * 3),
      });
    }
  }
  /* ---- snowblower and snowball (optional) ----------------------------------- */
  // blow(x, y, strength, radius): a gust from that point, in viewport px.
  // Falling flakes in reach are thrown outward with a swirl and ease back into
  // their fall (the same push the pointer's wind uses). Settled snow in reach is
  // cut away and flies off as flakes. With reduced motion only the settled snow
  // is cleared, without movement. Returns { flakes, snow }: how much it moved.
  function blow(x, y, strength = blowK, radius = blowR) {
    const out = { flakes: 0, snow: 0 };
    if (!started || !(strength > 0) || !(radius > 0)) return out;
    if (fall && !reduced) {
      for (const f of flakes) {
        const dx = f.x - x,
          dy = f.y - y,
          d = Math.hypot(dx, dy) || 1;
        if (d >= radius) continue;
        const k = 750 * strength * (1 - d / radius) * (0.7 + f.z * 0.5);
        f.ix += ((dx - dy * 0.5) / d) * k;
        f.iy += ((dy + dx * 0.5) / d) * k;
        out.flakes++;
      }
    }
    if (pile) {
      for (let i = 0; i < heights.length; i++) {
        const h = heights[i];
        if (h <= 0.05) continue;
        const cx = i * CELL,
          dx = cx - x,
          d = Math.hypot(dx, H - h - y);
        if (d >= radius) continue;
        const cut = h * Math.min(1, (1 - d / radius) * 1.5 * strength);
        heights[i] = h - cut;
        out.snow += cut;
        if (!reduced && chunks.length < 140 && Math.random() < cut / 30) {
          const side = Math.sign(dx) || (Math.random() < 0.5 ? -1 : 1);
          chunks.push({
            x: cx,
            y: H - h,
            vx: side * (80 + Math.random() * 260),
            vy: -(160 + Math.random() * 300),
            s: 2 + Math.floor(Math.random() * 3),
          });
        }
      }
      if (out.snow > 0) pileDirty = true;
    }
    if (run && Math.hypot(run.x - x, H - 30 - y) < radius) spook(Math.sign(run.x - x) || run.dir);
    const g = !reduced && ghostAt();
    if (g) {
      const dx = g.x - x,
        dy = g.y - y,
        d = Math.hypot(dx, dy) || 1;
      if (d < radius) {
        const k = 600 * strength * (1 - d / radius);
        run.ghost.vx += (dx / d) * k;
        run.ghost.vy += (dy / d) * k;
        wake();
      }
    }
    if (man && man.hp > 0) {
      const d = Math.hypot(man.x - x, manGround() - manHeight() / 2 - y);
      if (d < radius) {
        const w = 1 - d / radius;
        hit(30 * w * strength, (Math.sign(man.x - x) || 1) * 420 * w * strength);
      }
    }
    if (out.flakes || out.snow > 0) wake();
    return out;
  }
  // throwBall(x, y): a snowball flies from the bottom of the screen to that
  // point, sticks there for a few seconds and then melts and slides down. The
  // flight and the melting are shown with reduced motion too: the visitor asked
  // for this throw. Returns false when the module is not running.
  const FLIGHT = 0.7,
    STICK = 4,
    MELT = 4,
    MAX_SPLATS = 30;
  function throwBall(x, y) {
    if (!started) return false;
    sfx('throw');
    if (opts.onThrow) opts.onThrow();
    balls.push({
      x0: x + (W / 2 - x) * 0.35 + (Math.random() - 0.5) * 80,
      y0: H + 30,
      x,
      y,
      age: 0,
      dur: hunt ? HUNT_FLIGHT : FLIGHT,
    });
    if (balls.length > 12) balls.shift();
    show();
    wake();
    return true;
  }
  function openAudio() {
    const AC = win.AudioContext || win.webkitAudioContext;
    if (!AC) return null;
    if (!audio) {
      audio = new AC();
      hiss = audio.createBuffer(1, Math.round(audio.sampleRate * 0.4), audio.sampleRate);
      const d = hiss.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (audio.state === 'suspended') audio.resume().catch(() => {});
    return audio;
  }
  // The sounds are made here, from a little noise and a low tone: no files. A
  // browser lets them play once the visitor has pressed somewhere on the page.
  function sfx(kind) {
    if (!sound) return;
    try {
      if (!openAudio()) return;
      const t0 = audio.currentTime;
      const tone = (source, filter, level, rise, len) => {
        const g = audio.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(level, t0 + rise);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
        if (filter) {
          source.connect(filter);
          filter.connect(g);
        } else source.connect(g);
        g.connect(audio.destination);
        source.start(t0);
        source.stop(t0 + len);
      };
      const noise = (type, from, to, len) => {
        const src = audio.createBufferSource(),
          f = audio.createBiquadFilter();
        src.buffer = hiss;
        f.type = type;
        f.frequency.setValueAtTime(from, t0);
        f.frequency.exponentialRampToValueAtTime(to, t0 + len);
        return [src, f];
      };
      if (kind === 'throw') {
        // a rising whoosh
        const [src, f] = noise('bandpass', 450, 1900, 0.28);
        tone(src, f, 0.16, 0.12, 0.3);
      } else {
        // a soft crunch over a low thud
        const [src, f] = noise('lowpass', 2600, 250, 0.18);
        tone(src, f, 0.3, 0.008, 0.2);
        const low = audio.createOscillator();
        low.frequency.setValueAtTime(130, t0);
        low.frequency.exponentialRampToValueAtTime(45, t0 + 0.14);
        tone(low, null, 0.28, 0.006, 0.16);
      }
      played[kind]++;
    } catch {
      /* no sound is fine */
    }
  }
  /* ---- frost (optional) ----------------------------------------------------- */
  // With a lot of snow lying (its mean at 35 % of the cap, until it drops under
  // 25 %) the screen slowly freezes: ice grows in from the edges until it covers
  // the whole screen, after the frost step's time, and thaws in 8 s once the
  // snow is ploughed away. The ice stays see-through. While it is frozen a stuck
  // snowball does not melt: it only slides down.
  function frostGoal() {
    if (!SNOW_STEPS.frost[frostStep] || !pile || !heights.length) return 0;
    const mean = pileStats().mean / maxPile;
    return mean >= 0.35 || (frost > 0 && mean >= 0.25) ? 1 : 0;
  }
  function moveFrost(dt) {
    const goal = frostGoal();
    frost =
      goal > frost
        ? Math.min(goal, frost + dt / SNOW_STEPS.frost[frostStep])
        : Math.max(goal, frost - dt / 8);
  }
  const frozen = () => frost > 0.03;
  // all the ice there can be, drawn once for the screen size: a thin haze, denser
  // along the edges, ferns from the edges and crystals all over
  function makeFrost() {
    frostCv = doc.createElement('canvas');
    iceCv = doc.createElement('canvas');
    frostCv.width = iceCv.width = canvas.width;
    frostCv.height = iceCv.height = canvas.height;
    iceAt = -1;
    const g = frostCv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = 'rgba(190,216,248,0.16)';
    g.fillRect(0, 0, W, H);
    const deep = Math.min(110, Math.min(W, H) * 0.14);
    const haze = (x0, y0, x1, y1, x, y, w, h) => {
      const gr = g.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, 'rgba(190,216,248,0.24)');
      gr.addColorStop(1, 'rgba(190,216,248,0)');
      g.fillStyle = gr;
      g.fillRect(x, y, w, h);
    };
    haze(0, 0, deep, 0, 0, 0, deep, H);
    haze(W, 0, W - deep, 0, W - deep, 0, deep, H);
    haze(0, 0, 0, deep, 0, 0, W, deep);
    g.lineCap = 'round';
    const fern = (x, y, a, len, width) => {
      if (len < 7) return;
      const ex = x + Math.cos(a) * len,
        ey = y + Math.sin(a) * len;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(ex, ey);
      g.stroke();
      for (const t of [0.35, 0.65]) {
        const bx = x + (ex - x) * t,
          by = y + (ey - y) * t;
        fern(bx, by, a - 0.9, len * 0.36, width * 0.7);
        fern(bx, by, a + 0.9, len * 0.36, width * 0.7);
      }
      fern(ex, ey, a + (Math.random() - 0.5) * 0.5, len * 0.45, width * 0.75);
    };
    const reach = () => deep * (0.25 + Math.random() * 0.5),
      tilt = () => (Math.random() - 0.5) * 1.3;
    g.strokeStyle = 'rgba(160,196,238,0.45)';
    for (let y = 10; y < H; y += 46) {
      fern(0, y + Math.random() * 30, tilt(), reach(), 1.2);
      fern(W, y + Math.random() * 30, Math.PI + tilt(), reach(), 1.2);
    }
    for (let x = 10; x < W; x += 58)
      fern(x + Math.random() * 40, 0, Math.PI / 2 + tilt(), reach(), 1.2);
    for (const [x, y, a] of [
      [0, 0, Math.PI / 4],
      [W, 0, (Math.PI * 3) / 4],
      [0, H, -Math.PI / 4],
      [W, H, (-Math.PI * 3) / 4],
    ])
      fern(x, y, a, deep * 0.9, 2.2);
    // faint stars across the glass
    g.strokeStyle = 'rgba(160,196,238,0.3)';
    for (let y = 50; y < H; y += 120) {
      for (let x = 50; x < W; x += 140) {
        const cx = x + (Math.random() - 0.5) * 90,
          cy = y + (Math.random() - 0.5) * 70,
          len = 14 + Math.random() * 18,
          a0 = Math.random();
        for (let k = 0; k < 6; k++) fern(cx, cy, a0 + (k * TAU) / 6, len, 0.9);
      }
    }
  }
  // the part of the ice that has grown so far: a clear oval in the middle that
  // closes as `frost` goes to 1
  function growIce() {
    const g = iceCv.getContext('2d'),
      w = iceCv.width,
      h = iceCv.height,
      R = Math.SQRT2 / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, w, h);
    g.drawImage(frostCv, 0, 0);
    const inner = R * (0.9 - 1.15 * frost),
      outer = Math.max(0.001, inner + R * 0.25);
    g.globalCompositeOperation = 'destination-in';
    g.setTransform(w, 0, 0, h, w / 2, h / 2);
    const gr = g.createRadialGradient(0, 0, Math.max(0, inner), 0, 0, outer);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(1, '#000');
    g.fillStyle = gr;
    g.fillRect(-0.5, -0.5, 1, 1);
    iceAt = frost;
  }
  function drawFrost() {
    if (frost <= 0) return;
    if (!frostCv || frostCv.width !== canvas.width || frostCv.height !== canvas.height) makeFrost();
    if (iceAt < 0 || Math.abs(frost - iceAt) > 0.004) growIce();
    ctx.globalAlpha = Math.min(1, frost * 12);
    ctx.drawImage(iceCv, 0, 0, W, H);
    ctx.globalAlpha = 1;
  }
  // The blower's engine, made here: it starts and climbs to idle, revs while
  // the pointer is held, winds down to idle, and dies when the tool is put away
  // or after half a minute unused. state: 'idle', 'rev' or 'off'.
  const RUN = {
    idle: { hz: 46, putt: 13, blow: 0.001, level: 0.05, in: 0.7 },
    rev: { hz: 108, putt: 38, blow: 0.16, level: 0.12, in: 0.4 },
  };
  function engine(state) {
    const want = sound && RUN[state] ? state : 'off';
    if (motor) win.clearTimeout(motor.quit);
    if (want === 'off') {
      if (!motor) return;
      const m = motor,
        t = audio.currentTime;
      motor = null;
      for (const [p, v] of [
        [m.out.gain, 0.0001],
        [m.osc.frequency, 22],
        [m.lfo.frequency, 6],
      ]) {
        p.cancelScheduledValues(t);
        p.setTargetAtTime(v, t, 0.25);
      }
      m.stop.forEach((n) => n.stop(t + 1.2));
      return;
    }
    try {
      if (!openAudio()) return;
      const t = audio.currentTime;
      if (!motor) {
        const out = audio.createGain(),
          chop = audio.createGain(),
          depth = audio.createGain(),
          lfo = audio.createOscillator();
        const osc = audio.createOscillator(),
          low = audio.createBiquadFilter(),
          air = audio.createBufferSource(),
          band = audio.createBiquadFilter(),
          wind = audio.createGain();
        out.gain.value = 0.0001;
        osc.type = 'sawtooth';
        osc.frequency.value = 24;
        low.type = 'lowpass';
        low.frequency.value = 520;
        lfo.type = 'square';
        lfo.frequency.value = 7;
        depth.gain.value = 0.45;
        chop.gain.value = 0.55;
        air.buffer = hiss;
        air.loop = true;
        band.type = 'bandpass';
        band.frequency.value = 900;
        band.Q.value = 0.7;
        wind.gain.value = 0.001;
        lfo.connect(depth);
        depth.connect(chop.gain);
        osc.connect(low);
        low.connect(chop);
        chop.connect(out);
        air.connect(band);
        band.connect(wind);
        wind.connect(out);
        out.connect(audio.destination);
        [osc, lfo, air].forEach((n) => n.start(t));
        motor = { out, osc, lfo, wind, stop: [osc, lfo, air], quit: null, state: null };
      }
      const to = RUN[want];
      for (const [p, v] of [
        [motor.out.gain, to.level],
        [motor.osc.frequency, to.hz],
        [motor.lfo.frequency, to.putt],
        [motor.wind.gain, to.blow],
      ]) {
        p.cancelScheduledValues(t);
        p.setTargetAtTime(v, t, to.in / 3);
      }
      motor.state = want;
      if (want === 'idle') motor.quit = win.setTimeout(() => engine('off'), 30000);
    } catch {
      motor = null;
    }
  }
  // Each of the visitor's balls is a hit or a miss. Hits in a row count up: from
  // the second a number rises from the spot, from the third the hit is bigger.
  // A miss starts over.
  function tally(struck, x, y) {
    if (!struck) {
      combo = 0;
      if (Math.random() < 0.35) throwBack(x, y);
      return;
    }
    combo++;
    if (combo >= 2) floats.push({ x, y: y - 26, text: '\u00d7' + combo, age: 0 });
    if (combo >= 3 && !reduced)
      for (let i = 0; i < Math.min(18, combo * 3) && chunks.length < 140; i++)
        chunks.push({
          x,
          y,
          vx: (Math.random() - 0.5) * 340,
          vy: -Math.random() * 300,
          s: 2 + Math.floor(Math.random() * 3),
        });
    if (opts.onCombo) opts.onCombo(combo);
  }
  function drawFloats() {
    if (!floats.length) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    for (const f of floats) {
      ctx.font =
        '700 ' +
        Math.min(34, 18 + Number(f.text.slice(1))) +
        'px ' +
        (win.getComputedStyle(doc.body).fontFamily || 'sans-serif');
      const y = f.y - (reduced ? 0 : f.age * 30);
      ctx.globalAlpha = Math.max(0, 1 - f.age / 1.2);
      ctx.strokeStyle = COAL;
      ctx.strokeText(f.text, f.x, y);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(f.text, f.x, y);
    }
    ctx.restore();
  }
  /* ---- node hunt (optional) ------------------------------------------------- */
  // A timed round: made-up nodes pop up and every snowball at one scores, more
  // the longer the run of hits. A sheet over the page takes the clicks while it
  // runs, so no link is followed. Escape, another page or stopHunt() ends it.
  const HUNT_FLIGHT = 0.3,
    HUNT_LIFE = 3.6;
  let hunt = null;
  const huntKeys = (e) => {
    if (e.key === 'Escape') stopHunt();
  };
  const huntLeft = () => stopHunt();
  function huntDown(e) {
    if (e.isPrimary === false || e.button > 0) return;
    e.preventDefault();
    throwBall(e.clientX, e.clientY);
  }
  function startHunt(seconds = 60) {
    if (!started || hunt) return false;
    combo = 0;
    const sheet = doc.createElement('div');
    sheet.className = 'winter-hunt';
    sheet.style.cssText =
      'position:fixed;inset:0;touch-action:none;cursor:crosshair;z-index:' + (zIndex - 1);
    sheet.addEventListener('pointerdown', huntDown);
    (opts.parent || doc.body).appendChild(sheet);
    doc.addEventListener('keydown', huntKeys);
    win.addEventListener('hashchange', huntLeft);
    hunt = { left: seconds, score: 0, targets: [], next: 0.4, sheet };
    release();
    show();
    wake();
    if (opts.onHunt) opts.onHunt(true);
    return true;
  }
  // over: true when the time ran out, not stopped
  function stopHunt(over) {
    if (!hunt) return false;
    const { score, sheet } = hunt;
    hunt = null;
    combo = 0;
    sheet.remove();
    doc.removeEventListener('keydown', huntKeys);
    win.removeEventListener('hashchange', huntLeft);
    if (opts.onHunt) opts.onHunt(false);
    if (opts.onHuntEnd) opts.onHuntEnd(score, over === true);
    show();
    sleep();
    draw();
    wake();
    return true;
  }
  function moveHunt(dt) {
    const h = hunt;
    if (!h) return;
    for (let i = h.targets.length - 1; i >= 0; i--)
      if ((h.targets[i].age += dt) > HUNT_LIFE) h.targets.splice(i, 1);
    // two at a time on a narrow or a low screen, three with room for their words
    if ((h.next -= dt) <= 0 && h.targets.length < (W < 700 || H < 560 ? 2 : 3)) {
      h.next = 0.5 + Math.random() * 0.7;
      // clear of the top bar and the clock, the buttons at the left and the snow
      const left = W > 700 ? 160 : 44,
        top = Math.min(200, H * 0.45);
      const place = () => ({
        x: left + Math.random() * Math.max(40, W - left - 44),
        y: top + Math.random() * Math.max(30, H - top - 90),
        age: 0,
      });
      let n = place();
      // not on top of one that is there: their words would cover each other
      for (
        let i = 0;
        i < 12 && h.targets.some((o) => Math.abs(o.x - n.x) < 200 && Math.abs(o.y - n.y) < 130);
        i++
      )
        n = place();
      n.say = pick(lines.node);
      h.targets.push(n);
    }
    if ((h.left -= dt) <= 0) stopHunt(true);
  }
  // the curly wig on the snowman doubles every point of a hunt
  const wearsWig = () => (man ? man.items : design).some((i) => i.t === 'hat' && i.v === 7);
  // the node at (x, y), struck and taken away
  function huntHit(x, y) {
    const i = hunt ? hunt.targets.findIndex((n) => Math.hypot(x - n.x, y - n.y) < 38) : -1;
    if (i < 0) return false;
    const [n] = hunt.targets.splice(i, 1);
    hunt.score += Math.min(5, combo + 1) * (wearsWig() ? 2 : 1);
    if (!reduced)
      for (let k = 0; k < 8 && chunks.length < 140; k++)
        chunks.push({
          x: n.x,
          y: n.y,
          vx: (Math.random() - 0.5) * 300,
          vy: -Math.random() * 260,
          s: 2 + Math.floor(Math.random() * 3),
        });
    return true;
  }
  function drawHunt() {
    const h = hunt;
    if (!h) return;
    for (const n of h.targets) {
      const grown = reduced ? 1 : Math.min(1, n.age * 6, (HUNT_LIFE - n.age) * 6);
      ctx.save();
      ctx.translate(n.x, n.y);
      ctx.scale(1.2 * grown, 1.2 * grown);
      ctx.translate(0, 33); // the node's middle is at (x, y)
      ctx.lineCap = 'round';
      ctx.shadowColor = pal.shade;
      ctx.shadowBlur = 8;
      FIGURES.node(n.age % 0.6 < 0.3 ? 1 : -1);
      ctx.restore();
    }
    // the words over all the nodes, so no figure covers them
    for (const n of h.targets) if (n.say) balloon(n.say, n.x, n.y - 36, true);
    const left = Math.ceil(h.left),
      text =
        Math.floor(left / 60) +
        ':' +
        String(left % 60).padStart(2, '0') +
        '   \u2605 ' +
        h.score +
        (wearsWig() ? '   2\u00d7' : '');
    ctx.save();
    ctx.font = '700 18px ' + (win.getComputedStyle(doc.body).fontFamily || 'sans-serif');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 32;
    ctx.fillStyle = COAL;
    ctx.fillRect(W / 2 - w / 2, 70, w, 36);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, W / 2, 89);
    ctx.restore();
  }
  // Miss, or knock a part off him, and the snowman may throw one back. It lands
  // on the screen near the pointer and leaves a round of frost for a while.
  let backAt = 0;
  function throwBack(x, y, sure) {
    const now = performance.now();
    if (hunt || !man || man.hp <= 0 || man.building || (!sure && now - backAt < 6000)) return false;
    backAt = now;
    const tx = (px == null ? x : px) + (Math.random() - 0.5) * 120,
      ty = (py == null ? y : py) + (Math.random() - 0.5) * 80;
    balls.push({
      x0: man.x,
      y0: manGround() - manHeight() * 0.7,
      x: Math.max(30, Math.min(W - 30, tx)),
      y: Math.max(80, Math.min(H - 80, ty)),
      age: 0,
      dur: 0.8,
      side: true,
      back: true,
    });
    const text = pick(lines.back);
    if (text && !telling()) {
      man.say = { text, age: 0, kind: 'hurt' };
      man.next = soon();
    }
    man.shake = reduced ? 0 : 0.3;
    show();
    wake();
    return true;
  }
  function chill(x, y) {
    sfx('hit');
    const blobs = [{ dx: 0, dy: 0, r: 34 }];
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * TAU + Math.random() * 0.4,
        d = 30 + Math.random() * 20;
      blobs.push({ dx: Math.cos(a) * d, dy: Math.sin(a) * d, r: 8 + Math.random() * 12 });
    }
    splats.push({
      x,
      y,
      r: 40,
      blobs,
      age: 0,
      slid: 0,
      rays: Array.from({ length: 9 }, (_, k) => [
        (k / 9) * TAU + Math.random() * 0.5,
        70 + Math.random() * 45,
      ]),
    });
    if (splats.length > MAX_SPLATS) splats.shift();
  }
  // where a ball hit: a lumpy round of blobs, with a few drops thrown off it
  function splat(x, y, thrown, past) {
    // a ball cannot hit the ghost: it goes through and comes down further on
    const g = !thrown && !past && ghostAt();
    if (g && Math.abs(x - g.x) < 24 && Math.abs(y - g.y) < 30) {
      if (talk && lines.ghostMiss.length && Math.random() < GHOST_MOCK)
        run.ghost.mock = { text: pick(lines.ghostMiss), left: 3 };
      balls.push({
        x0: x,
        y0: y,
        x: x + (x < W / 2 ? -30 : 30),
        y: y - 80,
        age: 0,
        dur: 0.2,
        past: true,
      });
      return;
    }
    if (!thrown) sfx('hit');
    let struck = !thrown && huntHit(x, y);
    if (!thrown && onSleigh(x, y)) {
      shoot();
      struck = true;
    }
    if (!thrown && run && run.rare && Math.abs(x - run.x) < 36 && Math.abs(y - rareY()) < 40) {
      struck = true;
      catchRare();
    }
    if (!thrown && run && run.fly && Math.abs(x - run.x) < 34 && Math.abs(y - birdY()) < 34) {
      struck = true;
      ruffle(x, y);
    }
    if (
      !thrown &&
      run &&
      !run.rare &&
      !run.fly &&
      Math.abs(x - run.x) < 34 &&
      y > H - (pile ? surface(run.x) : 0) - 80
    ) {
      struck = true;
      spook(Math.sign(run.x - x) || run.dir, combo >= 2);
      if (opts.onPasserHit) opts.onPasserHit(run.kind);
    }
    if (onHeap(x, y, 18)) {
      if (!thrown && settled()) {
        build(16);
        struck = true;
      }
    } else if (onMan(x, y, 18)) {
      if (thrown) hit(18, (Math.sign(man.x - x) || (Math.random() < 0.5 ? -1 : 1)) * 150, { x, y });
      else {
        if (grow(x, y)) throwBack(x, y);
        struck = true;
        if (opts.onFeed) opts.onFeed();
      }
    }
    if (!thrown) tally(struck, x, y);
    const R0 = (17 + Math.random() * 8) * (!thrown && combo >= 3 ? 1.35 : 1);
    const blobs = [{ dx: 0, dy: 0, r: R0 * 0.72 }];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * TAU + Math.random() * 0.5,
        d = R0 * (0.55 + Math.random() * 0.45);
      blobs.push({
        dx: Math.cos(a) * d,
        dy: Math.sin(a) * d,
        r: R0 * (0.2 + Math.random() * 0.28),
      });
    }
    for (let k = 0; k < 5; k++) {
      const a = Math.random() * TAU,
        d = R0 * (1.4 + Math.random() * 0.8);
      blobs.push({ dx: Math.cos(a) * d, dy: Math.sin(a) * d, r: 1.5 + Math.random() * 2.5 });
    }
    const sp = { x, y, r: R0, blobs, age: 0, slid: 0 };
    splats.push(sp);
    if (splats.length > MAX_SPLATS) splats.shift();
    return sp;
  }
  function moveBalls(dt) {
    for (let i = splats.length - 1; i >= 0; i--) {
      const sp = splats[i];
      sp.age += hunt ? dt * 5 : dt; // out of the way quickly in a hunt
      if (frozen() && sp.age > STICK) {
        // no melting in the frost: it slides down and joins the snow below
        sp.age = STICK;
        sp.slid += 30 * dt;
        if (sp.y + sp.slid >= H - surface(sp.x)) {
          if (pile) deposit(sp.x, 40);
          splats.splice(i, 1);
        }
      } else if (sp.age > STICK + MELT) splats.splice(i, 1);
    }
    for (let i = floats.length - 1; i >= 0; i--)
      if ((floats[i].age += dt) > 1.2) floats.splice(i, 1);
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      b.age += dt;
      if (b.age >= (b.dur || FLIGHT)) {
        balls.splice(i, 1);
        if (b.back) chill(b.x, b.y);
        else splat(b.x, b.y, b.side, b.past);
      }
    }
    if (!balls.length && !splats.length) show();
  }
  function round(x, y, r) {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, TAU);
  }
  function drawBalls() {
    for (const sp of splats) {
      const m = Math.max(0, (sp.age - STICK) / MELT); // 0 stuck, 1 gone
      const x = sp.x,
        y = sp.y + sp.slid + m * m * 48,
        k = 1 - m * 0.45;
      ctx.save();
      // the wet track a sliding ball leaves
      if (sp.slid > 2) {
        ctx.globalAlpha = 0.15 * (1 - m);
        ctx.fillStyle = pal.deep;
        ctx.fillRect(x - sp.r * 0.3, sp.y, sp.r * 0.6, sp.slid);
      }
      ctx.globalAlpha = Math.max(0, 1 - m * m);
      if (sp.rays) {
        // the frost round one the snowman threw
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (const [a, len] of sp.rays) {
          const ex = x + Math.cos(a) * len * k,
            ey = y + Math.sin(a) * len * k,
            mx = x + Math.cos(a) * len * 0.65 * k,
            my = y + Math.sin(a) * len * 0.65 * k;
          ctx.moveTo(x, y);
          ctx.lineTo(ex, ey);
          ctx.moveTo(mx, my);
          ctx.lineTo(mx + Math.cos(a + 0.8) * 14, my + Math.sin(a + 0.8) * 14);
          ctx.moveTo(mx, my);
          ctx.lineTo(mx + Math.cos(a - 0.8) * 14, my + Math.sin(a - 0.8) * 14);
        }
        ctx.stroke();
        ctx.globalAlpha *= 0.85;
      }
      ctx.beginPath();
      for (const b of sp.blobs) round(x + b.dx * k, y + b.dy * k, b.r * k);
      // the drip that runs down while it melts
      if (m > 0) {
        const len = sp.r * 2.6 * m;
        ctx.moveTo(x + 4, y);
        ctx.ellipse(x, y + len / 2 + sp.r * 0.4, 4 * (1 - m * 0.5), len / 2 + 2, 0, 0, TAU);
      }
      ctx.shadowColor = pal.shade;
      ctx.shadowBlur = 9;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = pal.ink;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.beginPath();
      round(x + sp.r * 0.1, y + sp.r * 0.15, sp.r * 0.45 * k);
      ctx.fillStyle = pal.deep;
      ctx.fill();
      ctx.restore();
    }
    for (const b of balls) {
      // thrown from close by: large at first, smaller as it flies away, along a
      // high arc with a few flecks trailing it
      const at = (p) => [
        b.x0 + (b.x - b.x0) * p,
        b.y0 + (b.y - b.y0) * p - Math.sin(p * Math.PI) * (80 + (b.y0 - b.y) * 0.15),
        30 - 20 * p,
      ];
      const p = Math.min(1, b.age / (b.dur || FLIGHT));
      if (b.side) {
        // thrown across, not from the visitor
        ctx.save();
        ctx.shadowColor = pal.shade;
        ctx.shadowBlur = 8;
        ctx.fillStyle = pal.ink;
        ctx.beginPath();
        round(
          b.x0 + (b.x - b.x0) * p,
          b.y0 + (b.y - b.y0) * p - Math.sin(p * Math.PI) * 45,
          b.back ? 8 + 18 * p : 8
        );
        ctx.fill();
        ctx.restore();
        continue;
      }
      ctx.save();
      ctx.fillStyle = pal.ink;
      for (let k = 3; k > 0; k--) {
        const [tx, ty, tr] = at(Math.max(0, p - k * 0.06));
        ctx.globalAlpha = 0.4 - k * 0.1;
        ctx.beginPath();
        round(tx, ty, tr * (0.75 - k * 0.15));
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      const [x, y, r] = at(p);
      ctx.shadowColor = pal.shade;
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
      ctx.beginPath();
      round(x, y, r);
      ctx.fill();
      ctx.restore();
    }
  }
  // The tool follows a press of the mouse or pen (the blower repeats while held),
  // or a tap of a finger; a finger that scrolls is cancelled by the browser and
  // does nothing. Passive listeners only: what the press or tap does is unchanged.
  function release() {
    if (holding) {
      win.clearInterval(holding);
      holding = null;
    }
    downAt = null;
    if (motor && motor.state === 'rev') motor.quit = win.setTimeout(() => engine('idle'), 250);
  }
  function onDown(e) {
    release();
    if (hunt || e.isPrimary === false || e.button > 0) return;
    // a press meant for something on the page is left alone
    if (e.target && e.target.closest && e.target.closest(ignore)) return;
    if (
      drag ||
      partAt(e.clientX, e.clientY) ||
      onGift(e.clientX, e.clientY) ||
      onShovel(e.clientX, e.clientY)
    )
      return; // picking something up
    downAt = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
    if (downAt.touch) return;
    if (tool === 'ball') {
      throwBall(downAt.x, downAt.y);
      return;
    }
    if (px == null) {
      px = downAt.x;
      py = downAt.y;
    }
    jet(6);
    engine('rev');
    blow(downAt.x, downAt.y);
    if (!reduced)
      holding = win.setInterval(() => {
        if (downAt && !doc.hidden) {
          jet(5);
          blow(px == null ? downAt.x : px, py == null ? downAt.y : py, blowK * 0.45);
        }
      }, 150);
  }
  function onUp(e) {
    if (downAt && downAt.touch && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 12) {
      if (tool === 'blower') engine('rev');
      (tool === 'ball' ? throwBall : blow)(e.clientX, e.clientY);
    }
    release();
  }
  const BLOW_EVENTS = [
    ['pointerdown', onDown],
    ['pointerup', onUp],
    ['pointercancel', release],
    ['dragend', release],
    ['contextmenu', release],
  ];
  function listenTool(on) {
    release();
    for (const [type, fn] of BLOW_EVENTS)
      doc[on ? 'addEventListener' : 'removeEventListener'](type, fn, {
        capture: true,
        passive: true,
      });
    win[on ? 'addEventListener' : 'removeEventListener']('blur', release);
  }
  /* ---- snowman (optional) --------------------------------------------------- */
  // A snowman that walks along the bottom. A pointer moving into it shoves it
  // only while the shovel is shown at the pointer; with nothing in hand a press
  // or a tap on it hits it. A shove, a hit, a gust or a snowball takes a bit off it: the hat, the arms,
  // the head, the middle, and then only a heap is left. A new one walks in a
  // while later. With reduced motion it stands still and only loses parts.
  const HEAP_TIME = 20,
    KEEP_ITEM = 120; // s a heap waits, a part lying about stays
  // Its parts: t the kind, v the variant, dx towards the way it walks and up
  // from the ground (for an arm, where it is stuck in).
  const DEFAULT_DESIGN = [
    { t: 'hat', v: 0, dx: 0, up: 78 },
    { t: 'nose', v: 0, dx: 3, up: 66 },
    { t: 'scarf', v: 0, dx: 0, up: 58 },
    { t: 'arm', v: 0, dx: -11, up: 46 },
    { t: 'arm', v: 0, dx: 11, up: 46 },
  ];
  const VARIANTS = SNOW_PARTS;
  const unlocked = new Set(Array.isArray(opts.unlocked) ? opts.unlocked : []);
  // the plain hat, carrot, scarf and stick arms are there from the start
  const BASIC = ['hat:0', 'nose:0', 'scarf:0', 'arm:0'];
  const have = (t, v) => BASIC.includes(t + ':' + v) || unlocked.has(t + ':' + v);
  let paceStep = stepName('pace', opts.pace);
  const soon = () => SNOW_STEPS.pace[paceStep] * (0.8 + Math.random() * 0.4);
  let sleigh = null,
    gifts = [],
    rider = null,
    santaTimer = null,
    waiting = Number(opts.waiting) || 0;
  // taken off the screen with the snowman or the passers-by: it comes back
  const putAway = () => {
    waiting += gifts.length;
    gifts = [];
    rider = null;
  };
  const falling = () => gifts.some((g) => !g.landed);
  // an unopened one is put back down
  function setDown() {
    if (!waiting || !runOn || !manOn || !W) return;
    for (; waiting > 0; waiting--) {
      const x = W * (0.2 + Math.random() * 0.6);
      gifts.push({ x, y: H - (pile ? surface(x) : 0) - 9, vx: 0, vy: 0, rot: 0, landed: true });
    }
    show();
    draw();
  }
  const SCARVES = ['#c0392b', '#1f6fb2', '#2e8b57', '#ff7a00'];
  const okItem = (i) =>
    i &&
    VARIANTS[i.t] > i.v &&
    i.v >= 0 &&
    Math.abs(i.dx) <= 45 &&
    i.up >= -5 &&
    i.up <= 110 &&
    (i.rot === undefined || Math.abs(i.rot) <= 180);
  const MAX_ITEMS = 24; // on one snowman
  // a part as it is kept
  const bare = ({ t, v, dx, up, rot }) => (rot ? { t, v, dx, up, rot } : { t, v, dx, up });
  let design =
    Array.isArray(opts.design) && opts.design.every(okItem) && opts.design.length <= MAX_ITEMS
      ? opts.design
      : DEFAULT_DESIGN;
  let drag = null;
  const manScale = () => (W < 600 || H < 640 ? 0.75 : 1);
  const stageOf = (hp) => (hp > 80 ? 0 : hp > 60 ? 1 : hp > 40 ? 2 : hp > 20 ? 3 : hp > 0 ? 4 : 5);
  const manK = () => manScale() * ((man && man.size) || 1); // the visitor's snowballs grow it
  const manHeight = () => [88, 74, 74, 52, 34, 14][stageOf(man.hp)] * manK();
  const manGround = () => H - (pile ? surface(man.x) : 0);
  // one of the lines in a bubble over its head, not the same one twice running
  // whether he is still telling the visitor something from announce()
  const telling = () =>
    !!man && !!man.say && (man.say.kind === 'note' || man.say.kind === 'late') && man.say.age < 4;
  // the excuses that fit: the generic ones (and the rude ones with swearing), and
  // those of what he wears or carries
  function excusePool() {
    const x = (typeof opts.excuses === 'function' ? opts.excuses() : opts.excuses) || {},
      parts = x.parts || {};
    const worn = man ? man.items : design;
    const keys = new Set();
    for (const i of worn) {
      keys.add(i.t + ':' + i.v);
      keys.add(i.t);
    }
    if (!keys.has('arm')) keys.add('noarms');
    return {
      generic: (x.generic || []).concat(swearing ? x.swear || [] : []),
      own: [...keys].flatMap((k) => parts[k] || []),
    };
  }
  // one excuse; half the time about something he wears, if there is one for it
  function excuse() {
    if (!talk || man.hp <= 0) return;
    const { generic, own } = excusePool();
    const list = own.length && (Math.random() < 0.5 || !generic.length) ? own : generic;
    if (!list.length) return;
    const text = list[Math.floor(Math.random() * list.length)];
    man.say = { text, age: 0, kind: 'late' };
    man.next = soon();
  }
  // announce(text): the snowman says a note of the app's, if he is there to say it
  function announce(text) {
    if (!started || !talk || !man || man.hp <= 0) return false;
    man.say = { text, age: 0, kind: 'note' };
    man.reply = null;
    man.next = soon() + 6;
    show();
    wake();
    return true;
  }
  function say(kind) {
    const list = lines[kind];
    if (!talk || !man || !list.length || telling()) return;
    let text = list[Math.floor(Math.random() * list.length)];
    if (man.say && text === man.say.text) text = list[(list.indexOf(text) + 1) % list.length];
    man.say = { text, age: 0, kind };
    man.next = soon();
  }
  function bubble() {
    if (man.say && man.hp > 0)
      balloon(man.say.text, man.x, manGround() - manHeight(), man.say.kind === 'note');
  }
  // who and what the visitor has had on screen, told once a visit each
  const noted = new Set();
  function seen(kind, id) {
    if (noted.has(kind + id)) return;
    noted.add(kind + id);
    if (opts.onSeen) opts.onSeen(kind, id);
  }
  // a speech balloon whose tail ends above (x, top)
  // quiet: not one of the game's own lines, so not for the album
  function balloon(text, x, top, quiet) {
    if (!quiet) seen('line', text);
    ctx.save();
    ctx.font = '500 13px ' + (win.getComputedStyle(doc.body).fontFamily || 'sans-serif');
    ctx.textBaseline = 'middle';
    const max = Math.min(210, W - 40),
      rows = [''];
    for (const word of text.split(' ')) {
      const i = rows.length - 1,
        next = rows[i] ? rows[i] + ' ' + word : word;
      if (rows[i] && ctx.measureText(next).width > max) rows.push(word);
      else rows[i] = next;
    }
    const w = Math.max(...rows.map((r) => ctx.measureText(r).width)) + 20,
      h = rows.length * 17 + 12;
    const bx = Math.max(8, Math.min(W - w - 8, x - w / 2)),
      by = top - h - 14;
    const tail = Math.max(bx + 12, Math.min(bx + w - 12, x));
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = COAL;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx + 9, by);
    ctx.arcTo(bx + w, by, bx + w, by + h, 9);
    ctx.arcTo(bx + w, by + h, bx, by + h, 9);
    ctx.lineTo(tail + 6, by + h);
    ctx.lineTo(tail, by + h + 8);
    ctx.lineTo(tail - 6, by + h);
    ctx.arcTo(bx, by + h, bx, by, 9);
    ctx.arcTo(bx, by, bx + w, by, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = COAL;
    rows.forEach((r, i) => ctx.fillText(r, bx + 10, by + 6 + 17 * i + 8.5));
    ctx.restore();
  }
  function newMan(walkIn) {
    parts = parts.filter((p) => !p.item);
    drag = null;
    const dir = Math.random() < 0.5 ? 1 : -1;
    seen('who', 'snowman');
    man = {
      items: design.map((i) => Object.assign({ own: true }, i)),
      x: walkIn ? (dir > 0 ? -30 : W + 30) : W * 0.72,
      dir,
      kx: 0,
      size: 1,
      hp: 100,
      age: 0,
      shake: 0,
      hurtAt: -1,
      heap: 0,
      say: null,
      next: 2,
    };
    if (reduced) say('idle');
  }
  // where a part is held or hit: screen offset from the middle, and height
  function centre(it) {
    const dx = it.dx * man.dir;
    if (it.t !== 'arm') return { dx, up: it.up };
    return { dx: dx + 11 * (Math.sign(dx) || 1), up: it.up + 7 };
  }
  const SIZE = { hat: 9, nose: 7, scarf: 9, arm: 13, glasses: 9, antenna: 9 };
  function detach(i, side) {
    const it = man.items.splice(i, 1)[0],
      c = centre(it);
    fly(it.t, c.dx, c.up, SIZE[it.t], side, it);
  }
  // the heap, or a snowman being put together again
  const onHeap = (x, y, pad) =>
    !!man &&
    (man.hp <= 0 || man.building) &&
    Math.abs(x - man.x) <= 30 * manK() + pad &&
    y <= manGround() + pad &&
    y >= manGround() - Math.max(24, manHeight()) - pad;
  // build: more snow on it; it grows back bottom, middle, head
  const DOWN_MS = 3000;
  const settled = () => performance.now() - (man.downAt || 0) > DOWN_MS;
  // sweeping is to and fro: two turns near the heap within 1.5 s, so that the
  // swipe that knocked it down, or a passing pointer, does not build it up again
  function sweeping(x0, x1, y1) {
    const dir = Math.sign(x1 - x0),
      now = performance.now();
    if (!dir || Math.abs(x1 - man.x) > 90 * manK() || Math.abs(y1 - manGround()) > 110)
      return false;
    man.turns = (man.turns || []).filter((t) => now - t < 1500);
    if (man.sweepDir && dir !== man.sweepDir) man.turns.push(now);
    man.sweepDir = dir;
    return man.turns.length >= 2;
  }
  function build(amount) {
    man.building = true;
    man.quiet = 0;
    man.heap = 0;
    man.hp = Math.min(100, man.hp + amount);
    if (man.hp >= 100) {
      man.building = false;
      man.hurtAt = man.age + 2;
      say('idle');
    }
    wake();
    if (reduced) draw();
  }
  // The part at (x, y): one lying about, or one still on the snowman.
  function partAt(x, y) {
    if (!man || !manOn) return null;
    const k = manK(),
      ground = manGround();
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (p.item && p.age > 0.3 && Math.hypot(x - p.x, y - p.y) <= 20)
        return { list: parts, i, item: p.item };
    }
    let best = null,
      near = 13 * k;
    man.items.forEach((item, i) => {
      const c = centre(item),
        d = Math.hypot(x - man.x - c.dx * k, y - ground + c.up * k);
      if (man.hp > 0 && d < near) {
        near = d;
        best = { list: man.items, i, item };
      }
    });
    return best;
  }
  // Put a part on wherever it is let go on the snowman; elsewhere it lies there.
  function placePart(item, x, y) {
    const k = manK(),
      up = (manGround() - y) / k,
      off = (x - man.x) / k;
    if (man.hp > 0 && Math.abs(off) <= 40 && up >= -4 && up <= manHeight() / k + 22) {
      let dx = off,
        high = up;
      if (item.t === 'arm') {
        dx = off - 11 * (Math.sign(off) || 1);
        high = up - 7;
      }
      man.items.push(
        Object.assign(item, {
          own: true,
          dx: Math.round(Math.max(-45, Math.min(45, dx * man.dir))),
          up: Math.round(Math.max(-5, Math.min(110, high))),
        })
      );
      man.hurtAt = man.age + 1.5;
      keepDesign();
    } else {
      const lx = Math.max(12, Math.min(W - 12, x)),
        floor = H - (pile ? surface(lx) : 0) - 6;
      parts.push({
        kind: item.t,
        item,
        x: lx,
        y: reduced ? floor : Math.min(y, floor),
        r: SIZE[item.t] * k,
        vx: 0,
        vy: 0,
        rot: 0,
        vr: 0,
        age: 1,
      });
    }
  }
  // The visitor's snowman: what is on it, plus its own parts still lying about
  // for any kind it now lacks. A new one is built like this.
  function keepDesign() {
    const now = man.items.slice(),
      has = (list, t) => list.filter((i) => i.t === t).length;
    // a lying one counts while he has fewer of its kind than he had
    for (const p of parts)
      if (p.item && p.item.own && has(now, p.item.t) < has(design, p.item.t)) now.push(p.item);
    design = now.slice(0, MAX_ITEMS).map(bare);
    if (opts.onDesign) opts.onDesign(design);
  }
  function grab(x, y) {
    const hit = partAt(x, y);
    if (!hit) return false;
    hit.list.splice(hit.i, 1);
    drag = { item: hit.item, x, y, select: doc.body.style.userSelect };
    doc.body.style.userSelect = 'none';
    wake();
    return true;
  }
  function letGo() {
    if (!drag) return;
    doc.body.style.userSelect = drag.select;
    const d = drag;
    drag = null;
    if (man) placePart(d.item, d.x, d.y);
    wake();
    if (reduced) draw();
  }
  // The press was the overlay's: neither it nor the click it ends in is for the
  // app. The snowman may well stand over a button that transmits.
  function swallow(press) {
    press.stopPropagation();
    const stop = (e) => {
      e.preventDefault();
      e.stopPropagation();
      off();
    };
    const off = () => {
      win.clearTimeout(timer);
      win.removeEventListener('click', stop, true);
      win.removeEventListener('pointerup', lifted, true);
      doc.removeEventListener('pointerdown', off, true);
    };
    let timer = 0;
    // let go of after the click should have come, or at the next press
    const lifted = () => {
      win.removeEventListener('pointerup', lifted, true);
      timer = win.setTimeout(off, 400);
    };
    win.addEventListener('click', stop, true);
    win.addEventListener('pointerup', lifted, true);
    win.setTimeout(() => doc.addEventListener('pointerdown', off, true), 0);
  }
  // a press on a part picks it up (not one meant for a link or button)
  function onGrab(e) {
    if (e.isPrimary === false || e.button > 0) return;
    const on = (sel) => e.target && e.target.closest && e.target.closest(sel);
    // a present opens also where it lies over a link; not through a menu or dialog
    const at = giftAt(e.clientX, e.clientY);
    if (at >= 0 && !on(OVER)) {
      swallow(e);
      openGift(at);
      wake();
      if (reduced) draw();
      return;
    }
    if (on(ignore)) return;
    if (grab(e.clientX, e.clientY)) {
      swallow(e);
      return;
    }
    // with nothing in hand a press on the snowman hits it; a finger counts on
    // lifting, so one that scrolls does not
    pokeAt = null;
    if (tool || gentle || hunt || !onMan(e.clientX, e.clientY, 0)) return;
    swallow(e);
    if (e.pointerType === 'touch') pokeAt = { x: e.clientX, y: e.clientY };
    else poke(e.clientX, e.clientY);
  }
  let pokeAt = null;
  function poke(x, y) {
    if (!man || man.hp <= 0 || man.building || man.age - man.hurtAt < 0.25) return;
    man.hurtAt = man.age;
    hit(7, (Math.sign(man.x - x) || man.dir) * 160, { x, y });
  }
  function onLift(e) {
    const p = pokeAt;
    pokeAt = null;
    if (
      p &&
      Math.hypot(e.clientX - p.x, e.clientY - p.y) < 12 &&
      !tool &&
      !gentle &&
      onMan(p.x, p.y, 4)
    )
      poke(p.x, p.y);
    letGo();
  }
  function onCancel() {
    pokeAt = null;
    letGo();
  }
  // a finger holding a part drags it; the page does not scroll then
  function onGrabTouch(e) {
    if (drag) e.preventDefault();
  }
  function listenDrag(on) {
    const f = on ? 'addEventListener' : 'removeEventListener';
    doc[f]('pointerdown', onGrab, { capture: true, passive: true });
    doc[f]('pointerup', onLift, { capture: true, passive: true });
    doc[f]('pointercancel', onCancel, { capture: true, passive: true });
    doc[f]('touchstart', onGrabTouch, { capture: true, passive: false });
    win[f]('blur', letGo);
  }
  // spare parts to choose from, put down beside a heap: ones already found
  function spares() {
    const extra = [...unlocked]
      .map((k) => k.split(':'))
      .filter(([t, v]) => VARIANTS[t] > Number(v));
    extra
      .sort(() => Math.random() - 0.5)
      .slice(0, 2)
      .forEach(([t, v], i) => {
        const x = Math.max(
          12,
          Math.min(W - 12, man.x + (i ? 1 : -1) * (48 + Math.random() * 30) * manK())
        );
        parts.push({
          kind: t,
          item: { t, v: Number(v), dx: 0, up: 0, own: false },
          x,
          y: H - (pile ? surface(x) : 0) - 8,
          r: SIZE[t] * manK(),
          vx: 0,
          vy: 0,
          rot: 0,
          vr: 0,
          age: 1,
        });
      });
  }
  // knock: a hit at `at` takes off the part it lands on; a gust or a shove that
  // hits none of them may still shake one loose
  function knock(at, push) {
    if (stageOf(man.hp) >= 4) return false;
    const k = manK(),
      y = manGround();
    let found = -1,
      best = 16 * k;
    if (at) {
      man.items.forEach((it, i) => {
        const c = centre(it),
          d = Math.hypot(at.x - man.x - c.dx * k, at.y - y + c.up * k);
        if (d < best) {
          best = d;
          found = i;
        }
      });
    }
    const aimed = found >= 0;
    if (!aimed && man.items.length && Math.random() < 0.3)
      found = Math.floor(Math.random() * man.items.length);
    if (found >= 0) detach(found, Math.sign(push) || man.dir);
    return aimed;
  }
  // hit: take off damage (0 to 100) and push it, px/s to the right; `at` is
  // where it landed, if it landed somewhere
  function hit(damage, push, at) {
    if (!man || man.hp <= 0) return false;
    const was = stageOf(man.hp);
    // a part knocked off takes the blow: the snowman itself loses less
    const aimed = knock(at, push);
    if (aimed) damage = Math.min(damage, 6);
    man.hp = Math.max(0, man.hp - damage);
    man.kx = Math.max(-320, Math.min(320, man.kx + push));
    man.shake = 0.35;
    for (let s = was + 1; s <= stageOf(man.hp); s++) lose(s, push);
    // every hit gets a cry, but not a new one every fraction of a second
    if (reduced || aimed || !man.say || man.say.kind !== 'hurt' || man.say.age > 1) say('hurt');
    man.building = false;
    if (man.hp <= 0) {
      man.downAt = performance.now();
      man.turns = [];
      spares();
      if (opts.onDestroyed && !man.byOther) opts.onDestroyed();
      // with reduced motion no loop counts the heap's time
      const gone = man;
      if (reduced)
        win.setTimeout(() => {
          if (man === gone && man.hp <= 0) {
            newMan(false);
            draw();
          }
        }, HEAP_TIME * 1000);
    }
    wake();
    return true;
  }
  // A snowball of the visitor's: on a part it knocks that off, elsewhere its
  // snow sticks and the snowman grows, to a little under twice the size.
  const GROWTH = 0.08,
    BIGGEST = 1.9;
  function grow(x, y) {
    if (!man || man.hp <= 0) return;
    const k = manK(),
      ground = manGround(),
      side = Math.sign(man.x - x) || 1;
    const found = man.items.findIndex((it) => {
      const c = centre(it);
      return Math.hypot(x - man.x - c.dx * k, y - ground + c.up * k) < 14 * k;
    });
    if (found >= 0) detach(found, side);
    else man.size = Math.min(BIGGEST, man.size + GROWTH);
    if (!reduced) man.shake = 0.25;
    if (reduced || !man.say || man.say.kind !== 'hurt' || man.say.age > 1) say('hurt');
    wake();
    return found >= 0; // whether a part came off
  }
  // a piece tumbling away; `item` when it is a part that can be put back
  function fly(kind, dx, up, r, side, item) {
    const k = manK();
    if (reduced) {
      // nothing flies: a part lies beside it
      if (item) {
        const x = Math.max(12, Math.min(W - 12, man.x + side * (34 + Math.random() * 40) * k));
        parts.push({
          kind,
          item,
          x,
          y: H - (pile ? surface(x) : 0) - 6,
          r: r * k,
          vx: 0,
          vy: 0,
          rot: 0,
          vr: 0,
          age: 1,
        });
      }
      return;
    }
    parts.push({
      kind,
      item,
      x: man.x + dx * k,
      y: manGround() - up * k,
      r: r * k,
      vx: side * (60 + Math.random() * 110),
      vy: -(90 + Math.random() * 140),
      rot: 0,
      vr: side * (2 + Math.random() * 5),
      age: 0,
    });
  }
  // what comes off with stage s: every part above what is left of the body
  function lose(s, push) {
    const k = manK(),
      y = manGround(),
      side = Math.sign(push) || man.dir;
    const gone = (it) =>
      s === 1
        ? it.t === 'hat' || it.t === 'antenna'
        : s === 2
          ? it.t === 'arm'
          : s === 3
            ? it.up > 46
            : s === 4
              ? it.up > 28
              : true;
    for (let i = man.items.length - 1; i >= 0; i--)
      if (gone(man.items[i])) detach(i, i % 2 ? -side : side);
    if (s === 3) fly('head', 0, 66, 11, side);
    if (s === 4) fly('ball', 0, 42, 14, side);
    if (reduced) return;
    for (let i = 0; i < 8 && chunks.length < 140; i++)
      chunks.push({
        x: man.x + (Math.random() - 0.5) * 30 * k,
        y: y - Math.random() * 50 * k,
        vx: side * Math.random() * 160,
        vy: -Math.random() * 200,
        s: 2 + Math.floor(Math.random() * 3),
      });
  }
  // whether (x, y) is on the snowman, with `pad` px of slack
  function onMan(x, y, pad) {
    if (!man || man.hp <= 0) return false;
    const g = manGround();
    return Math.abs(x - man.x) <= 22 * manK() + pad && y <= g + pad && y >= g - manHeight() - pad;
  }
  // a pointer moving from (x0, y0) to (x1, y1) into the snowman
  function shove(x0, y0, x1, y1) {
    if (!man || drag) return;
    // sweeping snow into the heap builds it up again
    if (man.hp <= 0 || man.building) {
      if (
        settled() &&
        sweeping(x0, x1, y1) &&
        performance.now() - (man.sweptAt || 0) > 180 &&
        (onHeap(x1, y1, 8) || onMan(x1, y1, 8))
      ) {
        man.sweptAt = performance.now();
        build(6);
      }
      return;
    }
    // Passing hurts it only with the shovel in sight at the pointer. With a tool
    // in hand only using it does; with nothing in hand a press on it (poke)
    // does; unarmed nothing does.
    if (!shovelShown() || man.age - man.hurtAt < 0.25) return;
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 12));
    for (let i = 1; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n,
        y = y0 + ((y1 - y0) * i) / n;
      if (!onMan(x, y, 4)) continue;
      const dx = x1 - x0;
      if (Math.abs(dx) < 1) return;
      man.hurtAt = man.age;
      hit(
        Math.min(7, 1.5 + Math.abs(dx) * 0.15),
        Math.sign(dx) * Math.min(260, 60 + Math.abs(dx) * 5),
        { x, y }
      );
      return;
    }
  }
  function moveMan(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.age += dt;
      if (p.item) p.x = Math.max(12, Math.min(W - 12, p.x));
      const floor = H - (pile ? surface(p.x) : 0) - p.r * 0.4;
      if (p.y < floor || p.vy < 0) {
        p.vy += 700 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
      } else p.y = floor;
      if (p.age > (p.item ? KEEP_ITEM : 4) || p.x < -40 || p.x > W + 40) parts.splice(i, 1);
    }
    if (!man) return;
    man.age += dt;
    if (drag) {
      man.pause = 0.5;
      man.heap = 0;
    } // it waits while being dressed
    if (man.gift) moveGift(dt);
    else if (man.late && moveLate(dt)) return;
    man.shake = Math.max(0, man.shake - dt);
    if (man.reply && (man.reply.wait -= dt) <= 0) {
      if (talk && man.hp > 0) {
        man.say = { text: man.reply.text, age: 0, kind: 'chat' };
        man.next = soon();
      }
      man.reply = null;
    }
    if (man.snub && (man.snub -= dt) <= 0) {
      man.snub = 0;
      const t = pick(swearing ? lines.rude.concat(lines.rudeSwear) : lines.rude);
      if (t && man.hp > 0) {
        man.say = { text: t, age: 0, kind: 'hurt' };
        man.next = soon();
        man.shake = 0.6;
      }
    }
    // a balloon goes once it has been read, also where the snowman stands still
    if (
      man.say &&
      (man.say.age += dt) > (man.say.kind === 'note' ? 5 : 3) + man.say.text.length * 0.06
    ) {
      man.say = null;
    }
    if (man.building && (man.quiet += dt) > 8) man.building = false; // left alone: off it goes
    if (man.hp <= 0) {
      man.heap += dt;
      if (man.heap > HEAP_TIME) newMan(true);
      return;
    }
    if ((man.next -= dt) <= 0) say('idle');
    if (man.building) return;
    if (man.pause > 0) man.pause -= dt;
    man.x += ((man.pause > 0 ? 0 : man.dir * 22) + man.kx) * dt;
    man.kx *= Math.exp(-dt * 3);
    const edge = 26 * manK();
    // turn round at an edge (one still walking in is left to arrive)
    if (man.x < edge && man.dir < 0) {
      man.dir = 1;
      man.kx = Math.abs(man.kx) * 0.4;
    }
    if (man.x > W - edge && man.dir > 0) {
      man.dir = -1;
      man.kx = -Math.abs(man.kx) * 0.4;
    }
    man.x = Math.max(-40, Math.min(W + 40, man.x));
  }
  const COAL = '#26303c',
    WOOD = '#7a5234',
    CARROT = '#ef8a2b',
    CLOTH = '#c0392b';
  function ballShape(x, y, r) {
    ctx.save();
    ctx.shadowColor = pal.shade;
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 1;
    const gr = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.2, x, y, r);
    gr.addColorStop(0, pal.ink);
    gr.addColorStop(1, pal.deep);
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  function dot(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }
  function stick(x0, y0, x1, y1) {
    ctx.strokeStyle = WOOD;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.moveTo((x0 + x1 * 2) / 3, (y0 + y1 * 2) / 3);
    ctx.lineTo(x1 - (x1 - x0) * 0.1, y1 - 7);
    ctx.stroke();
  }
  function carrot(x, y, dir) {
    ctx.fillStyle = CARROT;
    ctx.beginPath();
    ctx.moveTo(x, y - 3);
    ctx.lineTo(x + dir * 14, y);
    ctx.lineTo(x, y + 2);
    ctx.fill();
  }
  function hat(x, y, r) {
    ctx.fillStyle = COAL;
    ctx.fillRect(x - r, y - 2, r * 2, 3);
    ctx.fillRect(x - r * 0.65, y - r * 1.2, r * 1.3, r * 1.2);
    ctx.fillStyle = CLOTH;
    ctx.fillRect(x - r * 0.65, y - 5, r * 1.3, 3);
  }
  // one part, stuck in at (x, y); `out` is the side it points to
  function drawItem(it, x, y, out) {
    if (it.t === 'hat') {
      if (it.v === 1) {
        // a bobble hat
        ctx.fillStyle = '#1f6fb2';
        ctx.beginPath();
        ctx.arc(x, y, 9, Math.PI, 0);
        ctx.fill();
        ctx.fillRect(x - 10, y - 2, 20, 4);
        dot(x, y - 11, 4, '#f2f2f2');
      } else if (it.v === 2) {
        // a cooking pot
        ctx.fillStyle = '#8d99ab';
        ctx.fillRect(x - 9, y - 11, 18, 12);
        ctx.fillRect(x - 11, y - 1, 22, 3);
        ctx.fillRect(out > 0 ? x + 9 : x - 17, y - 8, 8, 3);
      } else if (it.v === 3) {
        // a Santa hat
        ctx.fillStyle = '#d62828';
        ctx.beginPath();
        ctx.moveTo(x - 9, y);
        ctx.lineTo(x + 9, y);
        ctx.lineTo(x - out * 8, y - 17);
        ctx.fill();
        ctx.fillStyle = '#f2f2f2';
        ctx.fillRect(x - 10, y - 2, 20, 4);
        dot(x - out * 9, y - 16, 3.5, '#f2f2f2');
      } else if (it.v === 4) {
        // a crown
        ctx.fillStyle = '#f4c542';
        ctx.beginPath();
        ctx.moveTo(x - 9, y);
        ctx.lineTo(x - 10, y - 12);
        ctx.lineTo(x - 4, y - 6);
        ctx.lineTo(x, y - 14);
        ctx.lineTo(x + 4, y - 6);
        ctx.lineTo(x + 10, y - 12);
        ctx.lineTo(x + 9, y);
        ctx.fill();
      } else if (it.v === 8) {
        // a corn cob with a face, sitting on top
        ctx.fillStyle = '#f4c542';
        ctx.beginPath();
        ctx.ellipse(x, y - 13, 8, 15, 0, 0, TAU);
        ctx.fill();
        for (let row = -23; row <= -4; row += 4)
          for (const col of [-4, 0, 4]) dot(x + col, y + row, 1.5, '#e0a21b');
        ctx.fillStyle = '#4f8a3c'; // the husk leaves
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(x, y + 3);
          ctx.quadraticCurveTo(x + side * 14, y, x + side * 11, y - 17);
          ctx.quadraticCurveTo(x + side * 6, y - 5, x, y + 3);
          ctx.fill();
        }
        for (const ex of [-3, 3]) {
          dot(x + ex, y - 15, 2.3, '#ffffff');
          dot(x + ex + out * 0.6, y - 15, 1.2, BLACK);
        }
        ctx.strokeStyle = BLACK;
        ctx.lineWidth = 1.3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(x, y - 11, 3.4, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
      } else if (it.v === 7) {
        // a burgundy wig: long, straight hair past the chin
        ctx.fillStyle = '#6e1f4e';
        ctx.beginPath();
        ctx.moveTo(x - 17, y + 34);
        ctx.quadraticCurveTo(x - 13, y + 18, x - 13, y + 7);
        ctx.bezierCurveTo(x - 13, y - 9, x + 13, y - 9, x + 13, y + 7);
        ctx.quadraticCurveTo(x + 13, y + 18, x + 17, y + 34);
        ctx.lineTo(x + 8, y + 32);
        ctx.quadraticCurveTo(x + 10, y + 18, x + 8, y + 7);
        ctx.quadraticCurveTo(x + 3, y + 1, x - out * 3, y); // the parting
        ctx.quadraticCurveTo(x - 7, y + 2, x - 8, y + 7);
        ctx.quadraticCurveTo(x - 10, y + 18, x - 8, y + 32);
        ctx.fill();
        ctx.strokeStyle = '#a8417a';
        ctx.lineWidth = 1.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (const side of [-1, 1]) {
          ctx.moveTo(x + side * 5, y - 2);
          ctx.quadraticCurveTo(x + side * 12, y + 8, x + side * 12, y + 29);
        }
        ctx.stroke();
      } else if (it.v === 6) {
        // a flying saucer
        ctx.fillStyle = '#bfe8c9';
        ctx.beginPath();
        ctx.arc(x, y - 5, 6, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = '#8d99ab';
        ctx.beginPath();
        ctx.ellipse(x, y - 3, 14, 4.5, 0, 0, TAU);
        ctx.fill();
        for (const gx of [-8, 0, 8]) dot(x + gx, y - 2, 1.4, '#f4c542');
      } else if (it.v === 5) {
        // a traffic cone
        ctx.fillStyle = '#ff7a00';
        ctx.beginPath();
        ctx.moveTo(x - 8, y);
        ctx.lineTo(x, y - 19);
        ctx.lineTo(x + 8, y);
        ctx.fill();
        ctx.fillRect(x - 11, y - 1, 22, 3);
        ctx.fillStyle = '#f2f2f2';
        ctx.fillRect(x - 4.5, y - 10, 9, 3);
      } else hat(x, y, 9);
    } else if (it.t === 'nose') {
      if (it.v === 1) dot(x + out * 3, y, 5, '#d62828');
      else if (it.v === 2) {
        ctx.strokeStyle = '#f4c542';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + out * 9, y + 5, x + out * 15, y - 4);
        ctx.stroke();
      } else carrot(x, y, out);
    } else if (it.t === 'scarf') {
      ctx.fillStyle = it.v === 4 ? '#f2f2f2' : SCARVES[it.v];
      ctx.fillRect(x - 9, y - 2, 18, 4);
      ctx.fillRect(x - out * 9 - 3, y - 2, 6, 12);
      if (it.v === 4) {
        ctx.fillStyle = '#d62828';
        for (let i = -9; i < 9; i += 6) ctx.fillRect(x + i, y - 2, 3, 4);
        ctx.fillRect(x - out * 9 - 3, y + 3, 6, 3);
      }
    } else if (it.t === 'glasses') {
      ctx.strokeStyle = COAL;
      ctx.lineWidth = 1.4;
      for (const gx of [-4.5, 4.5]) {
        ctx.beginPath();
        ctx.arc(x + gx, y, 3.6, 0, TAU);
        if (it.v === 0) {
          ctx.fillStyle = BLACK;
          ctx.fill();
        }
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(x - 1, y);
      ctx.lineTo(x + 1, y);
      ctx.stroke();
    } else if (it.t === 'antenna' && it.v === 1) {
      // a golden whip with a star
      stick(x, y, x + out * 5, y - 10);
      ctx.strokeStyle = '#f4c542';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + out * 5, y - 10);
      ctx.lineTo(x + out * 7, y - 26);
      ctx.stroke();
      ctx.fillStyle = '#f4c542';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5,
          d = i % 2 ? 2.6 : 6;
        ctx[i ? 'lineTo' : 'moveTo'](x + out * 7 + Math.cos(a) * d, y - 29 + Math.sin(a) * d);
      }
      ctx.fill();
    } else if (it.t === 'antenna') {
      // a tin-can antenna on a stick
      stick(x, y, x + out * 4, y - 6);
      ctx.fillStyle = '#b9bec6';
      ctx.fillRect(x + out * 4 - 7, y - 18, 14, 11);
      ctx.fillStyle = '#d62828';
      ctx.fillRect(x + out * 4 - 7, y - 15, 14, 5);
      dot(x + out * 11, y - 12.5, 3, '#57677f');
    } else if (it.v === 2) {
      // an arm with a broom
      stick(x, y, x + out * 23, y - 14);
      ctx.strokeStyle = WOOD;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + out * 23, y - 30);
      ctx.lineTo(x + out * 23, y + 8);
      ctx.stroke();
      ctx.fillStyle = '#d9a441';
      ctx.beginPath();
      ctx.moveTo(x + out * 23, y - 30);
      ctx.lineTo(x + out * 30, y - 42);
      ctx.lineTo(x + out * 16, y - 42);
      ctx.fill();
    } else {
      stick(x, y, x + out * 23, y - 14);
      if (it.v === 1) dot(x + out * 23, y - 16, 5, '#c0392b'); // a mitten
    }
  }
  // draw() turned by the part's rot about (cx, cy)
  function turned(it, cx, cy, dir, draw) {
    if (!it.rot) {
      draw();
      return;
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((it.rot * dir * Math.PI) / 180);
    ctx.translate(-cx, -cy);
    draw();
    ctx.restore();
  }
  // a part on its own, around its middle
  function drawLoose(it) {
    const x = it.t === 'arm' ? -11 : it.t === 'nose' ? -6 : 0,
      y = it.t === 'arm' ? 7 : it.t === 'hat' ? 5 : 0;
    turned(it, it.t === 'arm' ? 0 : x, it.t === 'arm' ? 0 : y, 1, () => drawItem(it, x, y, 1));
  }
  function drawDrag() {
    if (!drag) return;
    ctx.save();
    ctx.translate(drag.x, drag.y);
    ctx.scale(manK() * 1.15, manK() * 1.15);
    ctx.shadowColor = pal.shade;
    ctx.shadowBlur = 8;
    drawLoose(drag.item);
    ctx.restore();
  }
  // the balls, buttons and eyes; s is the stage (0 whole, 4 bottom only)
  function body(s, dir) {
    ballShape(0, -18, 20);
    if (s < 4) {
      ballShape(0, -46, 15);
      for (const y of [-52, -45, -38]) dot(dir * 4, y, 1.8, COAL);
    }
    if (s < 3) {
      ballShape(0, -68, 11);
      dot(dir * 3 - 4, -71, 1.8, COAL);
      dot(dir * 3 + 4, -71, 1.8, COAL);
    }
  }
  function drawItems(items, dir) {
    for (const it of items) {
      const x = it.dx * dir;
      const out = it.t === 'arm' ? Math.sign(x) || 1 : dir;
      // turned about the middle of an arm, else about where it sits; mirrored
      // with the way he faces
      turned(it, x + (it.t === 'arm' ? 11 * out : 0), -it.up - (it.t === 'arm' ? 7 : 0), dir, () =>
        drawItem(it, x, -it.up, out)
      );
    }
  }
  // preview(canvas, design): that snowman, whole, filling the canvas
  function preview(target, items, mark) {
    const keep = ctx,
      g = target.getContext('2d');
    ctx = g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, target.width, target.height);
    const k = Math.min(target.width / 100, target.height / 120);
    g.setTransform(k, 0, 0, k, target.width / 2, target.height - 6 * k);
    body(0, 1);
    drawItems(items, 1);
    if (mark) {
      // a ring round the part in hand
      const at = previewCentre(mark);
      g.shadowColor = 'transparent';
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1;
      g.setLineDash([3, 2.5]);
      g.beginPath();
      g.arc(at.x, -at.up, 11, 0, TAU);
      g.stroke();
      g.setLineDash([]);
    }
    ctx = keep;
  }
  // The same placing by hand on a preview canvas, for an editor. There the
  // snowman faces right and (x, up) is measured from its feet.
  const previewCentre = (it) =>
    it.t !== 'arm'
      ? { x: it.dx, up: it.up }
      : { x: it.dx + 11 * (Math.sign(it.dx) || 1), up: it.up + 7 };
  function previewSpot(target, clientX, clientY) {
    const r = target.getBoundingClientRect(),
      k = Math.min(target.width / 100, target.height / 120);
    return {
      x: (((clientX - r.left) * target.width) / r.width - target.width / 2) / k,
      up: (target.height - 6 * k - ((clientY - r.top) * target.height) / r.height) / k,
    };
  }
  // which of `items` is at that point, or -1
  function previewPick(target, clientX, clientY, items) {
    const at = previewSpot(target, clientX, clientY);
    let best = -1,
      near = 14;
    items.forEach((it, i) => {
      const c = previewCentre(it),
        d = Math.hypot(at.x - c.x, at.up - c.up);
      if (d <= near) {
        near = d;
        best = i;
      } // the one drawn last wins a tie
    });
    return best;
  }
  // the part let go at that point: placed there, or null off the snowman
  function previewPlace(target, clientX, clientY, item) {
    const at = previewSpot(target, clientX, clientY);
    if (Math.abs(at.x) > 49 || at.up < -5 || at.up > 112) return null;
    // an arm points out on the side it is let go, also close to the middle
    const arm = item.t === 'arm',
      side = at.x < 0 ? -1 : 1;
    return nudge(
      {
        t: item.t,
        v: item.v,
        rot: item.rot,
        dx: arm ? side * Math.max(1, Math.abs(at.x) - 11) : at.x,
        up: arm ? at.up - 7 : at.up,
      },
      0,
      0
    );
  }
  // the part moved by (x, up) and turned by `turn` degrees, kept within reach
  function nudge(item, x, up, turn = 0) {
    const rot = (((((item.rot || 0) + turn + 180) % 360) + 360) % 360) - 180;
    return bare({
      t: item.t,
      v: item.v,
      dx: Math.round(Math.max(-45, Math.min(45, item.dx + x))),
      up: Math.round(Math.max(-5, Math.min(110, item.up + up))),
      rot,
    });
  }
  // previewPart(canvas, t, v): one part alone, for an inventory
  function previewPart(target, t, v) {
    const keep = ctx,
      g = target.getContext('2d'),
      k = target.width / (t === 'hat' && v === 7 ? 56 : t === 'arm' && v === 2 ? 62 : 44);
    const down =
      t === 'hat'
        ? v === 7
          ? -13
          : v === 8
            ? 12
            : 4
        : t === 'antenna'
          ? 14
          : t === 'scarf'
            ? -4
            : t === 'arm'
              ? v === 2
                ? 12
                : 3
              : 0;
    ctx = g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, target.width, target.height);
    g.setTransform(k, 0, 0, k, target.width / 2, target.height / 2 + down * k);
    drawLoose({ t, v });
    ctx = keep;
  }
  function drawMan() {
    for (const p of parts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (p.item ? KEEP_ITEM : 4) - p.age));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.item) drawLoose(p.item);
      else if (p.kind === 'feather') {
        ctx.fillStyle = '#2e8b57';
        ctx.beginPath();
        ctx.ellipse(0, 0, 7, 2.5, 0, 0, TAU);
        ctx.fill();
      } else {
        ballShape(0, 0, p.r);
        if (p.kind === 'head') {
          dot(-p.r * 0.35, -p.r * 0.2, 1.6, COAL);
          dot(p.r * 0.35, -p.r * 0.2, 1.6, COAL);
        }
      }
      ctx.restore();
    }
    if (!man) return;
    const k = manK(),
      s = stageOf(man.hp);
    const waddle =
      s === 5 ? 0 : Math.sin(man.age * 6) * 0.05 + Math.sin(man.age * 45) * man.shake * 0.25;
    ctx.save();
    ctx.translate(man.x, manGround() + 2);
    ctx.rotate(waddle);
    ctx.scale(k, k);
    if (s === 5) {
      ctx.globalAlpha = Math.max(0, Math.min(1, HEAP_TIME - man.heap));
      for (const [x, y, r] of [
        [-12, -4, 9],
        [3, -7, 12],
        [15, -3, 8],
      ])
        ballShape(x, y, r);
      dot(2, -12, 2, COAL);
      dot(11, -8, 2, COAL);
      ctx.restore();
      return;
    }
    body(s, man.dir);
    drawItems(man.items, man.dir);
    ctx.restore();
    bubble();
  }
  /* ---- passers-by (optional) ------------------------------------------------ */
  // Now and then someone crosses the bottom of the screen: a masked crook with a
  // sack, a clown, a tumbling acrobat, a strolling baron, a cyclist, someone
  // carrying an antenna or a walking node. All are our own drawings. A snowball or a gust makes one jump and hurry. They are shown with
  // reduced motion too when a caller turns them on: that is the caller's choice.
  const CAST = {
    crook: [170, 220],
    clown: [80, 105],
    acrobat: [130, 160],
    baron: [55, 70],
    cyclist: [170, 210],
    tinkerer: [60, 75],
    node: [85, 105],
  }; // px/s
  const RARE = { gold: [230, 270], ufo: [120, 150] }; // seldom seen, and worth a part
  const UFO_UP = 0.42,
    BIRD_UP = 0.6; // and the parrot                                  // how high the saucer flies, of the screen
  let lastKind = '';
  function schedule(ms) {
    win.clearTimeout(runTimer);
    runTimer = null;
    if (started && runOn)
      runTimer = win.setTimeout(() => {
        if (!doc.hidden) runNow();
        schedule(soon() * 1000);
      }, ms);
  }
  function runNow(kind) {
    if (!started || run) return false;
    if (!kind && Math.random() < 0.08) kind = Math.random() < 0.5 ? 'gold' : 'ufo';
    if (RARE[kind]) {
      const to = Math.random() < 0.5 ? 1 : -1,
        [slow, fast] = RARE[kind];
      seen('who', kind);
      run = {
        kind,
        rare: true,
        x: to > 0 ? -40 : W + 40,
        dir: to,
        speed: slow + Math.random() * (fast - slow),
        age: 0,
        step: 0,
        pause: 0,
        met: true,
        hat: null,
        hop: 0,
        vy: 0,
        say: null,
        said: null,
      };
      show();
      wake();
      return true;
    }
    // the parrot flies past, squawking; it greets nobody
    if (kind === 'parrot' || (!kind && Math.random() < 0.1)) {
      const to = Math.random() < 0.5 ? 1 : -1,
        say = pick(lines.parrot);
      seen('who', 'parrot');
      run = {
        kind: 'parrot',
        fly: true,
        x: to > 0 ? -40 : W + 40,
        dir: to,
        speed: 110 + Math.random() * 40,
        age: 0,
        step: 0,
        pause: 0,
        met: true,
        hat: null,
        hop: 0,
        vy: 0,
        say,
        line: say,
        said: null,
      };
      show();
      wake();
      return true;
    }
    if (!CAST[kind]) {
      const others = Object.keys(CAST).filter((n) => n !== lastKind);
      kind = others[Math.floor(Math.random() * others.length)];
    }
    lastKind = kind;
    seen('who', kind);
    const dir = Math.random() < 0.5 ? 1 : -1,
      [lo, hi] = CAST[kind];
    run = {
      kind,
      x: dir > 0 ? -40 : W + 40,
      dir,
      speed: lo + Math.random() * (hi - lo),
      age: 0,
      step: 0,
      pause: 0,
      met: false,
      hat: null,
      hop: 0,
      vy: 0,
      say: pick(lines[kind]),
      said: null,
    };
    run.line = run.say;
    run.ghost = !!(haunt && run.line && run.line.includes(haunt)) && {
      say: pick(lines.ghost),
      spoke: false,
      ox: 0,
      oy: 0,
      vx: 0,
      vy: 0,
    };
    if (run.ghost) seen('who', 'ghost');
    if (kind === 'crook') say('spot'); // the snowman calls it out
    show();
    wake();
    return true;
  }
  // Hit, one does not always bother; else it hops and hurries off, falls flat,
  // spins round, or stops to shake its fist.
  const ACTS = { hop: 0.6, fall: 1.7, spin: 0.7, fist: 1.6 }; // s each takes
  function spook(push, sure) {
    if (!run) return;
    dropHat();
    if (run.act || (!sure && Math.random() < 0.3)) return;
    const kinds = Object.keys(ACTS),
      kind = kinds[Math.floor(Math.random() * kinds.length)];
    run.act = { kind, t: 0 };
    run.pause = kind === 'fall' || kind === 'fist' ? ACTS[kind] : 0;
    if (kind === 'hop') {
      run.vy = 260;
      run.speed = Math.min(420, run.speed + 90);
      if (push) run.dir = Math.sign(push);
    }
    const cry = pick(lines[run.kind + 'Hurt']);
    if (cry) {
      run.say = cry;
      run.said = run.age;
    }
  }
  // About one pass in three starts a chat: the passer-by greets and gets an
  // answer, now and then a rare one, or the snowman greets first and, ignored,
  // turns rude. The crook may also make off with its hat,
  // and drops it when hit, or at the edge it leaves by.
  function meet() {
    if (
      run.met ||
      !man ||
      man.hp <= 0 ||
      man.building ||
      man.gift ||
      telling() ||
      Math.abs(run.x - man.x) > 70
    )
      return;
    run.met = true;
    const at = man.items.findIndex((i) => i.t === 'hat');
    if (run.kind === 'crook' && at >= 0 && Math.random() < 0.35) {
      run.hat = man.items.splice(at, 1)[0];
      const t = pick(lines.thief);
      if (t) {
        man.say = { text: t, age: 0, kind: 'hurt' };
      }
      return;
    }
    if (swearing && run.kind === 'clown' && lines.clownJeer.length && Math.random() < 0.3) {
      const t = pick(lines.clownJeer);
      if (t) {
        man.say = { text: t, age: 0, kind: 'hurt' };
        man.next = soon();
        man.shake = 0.5;
        avenge();
      }
      return;
    }
    if (Math.random() > 0.35) return;
    if (lines.open.length && Math.random() < 0.45) {
      const o = pick(lines.open);
      if (!o) return;
      man.say = { text: o[0], age: 0, kind: 'chat' };

      man.next = soon();
      man.pause = 2.4;
      if (Math.random() < 0.5) {
        run.reply = { text: o[1], wait: 1.1 };
        run.pause = 2.4;
      } else man.snub = 2.2; // walked straight past
      return;
    }
    const own = lines[run.kind + 'Greet'],
      r = Math.random();
    const list =
      r < 0.15 && lines.rare.length ? lines.rare : r < 0.5 && own.length ? own : lines.greet;
    const pair = pick(list);
    if (!pair) return;
    run.say = pair[0];
    run.said = run.age;

    man.reply = { text: pair[1], wait: 1.1 };
    run.pause = man.pause = 2.4; // both stop for the chat
  }
  function dropHat() {
    if (!run || !run.hat) return;
    const item = run.hat;
    run.hat = null;
    const x = Math.max(24, Math.min(W - 24, run.x)),
      k = manScale();
    parts.push({
      kind: 'hat',
      item,
      x,
      y: H - (pile ? surface(x) : 0) - 9 * k - (reduced ? 4 : 40),
      r: 9 * k,
      vx: 0,
      vy: 0,
      rot: 0,
      vr: 0,
      age: 1,
    });
  }
  function moveRun(dt) {
    if (!run) return;
    run.age += dt;
    if (run.act && (run.act.t += dt) > ACTS[run.act.kind]) run.act = null;
    meet();
    const g = run.ghost;
    if (g && g.mock && (g.mock.left -= dt) <= 0) g.mock = null;
    if (g) {
      // blown about, it drifts back to its place
      g.vx = (g.vx - g.ox * 8 * dt) * Math.exp(-dt * 2.5);
      g.vy = (g.vy - g.oy * 8 * dt) * Math.exp(-dt * 2.5);
      g.ox = Math.max(-W / 2, Math.min(W / 2, g.ox + g.vx * dt));
      g.oy = Math.max(-H / 2, Math.min(30, g.oy + g.vy * dt));
    }
    if (run.reply && (run.reply.wait -= dt) <= 0) {
      if (talk) {
        run.say = run.reply.text;
        run.said = run.age;
      }
      run.reply = null;
    }
    if (run.pause > 0) run.pause -= dt;
    else {
      run.x += run.dir * run.speed * dt;
      run.step += run.speed * dt;
    }
    if (run.vy || run.hop > 0) {
      run.vy -= 900 * dt;
      run.hop += run.vy * dt;
      if (run.hop <= 0) {
        run.hop = 0;
        run.vy = 0;
      }
    }
    // one line a crossing, there all the way; after a cry it takes it up again
    if (run.said != null && run.age - run.said > 3) {
      run.say = talk ? run.line : null;
      run.said = null;
    }
    if (run.x < -60 || run.x > W + 60) {
      dropHat();
      run = null;
      show();
    }
  }
  const DARK = '#3a4657',
    SKIN = '#e8b48c',
    BLACK = '#15181d';
  const limb = (x0, y0, x1, y1, width, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  const box = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  // Each figure faces right, its feet at (0, 0); `swing` is the step, -1 to 1.
  const FIGURES = {
    crook(swing) {
      limb(-2, -18, -2 - swing * 13, -2, 6, DARK);
      limb(2, -18, 2 + swing * 13, -2, 6, DARK);
      dot(-17, -38, 11, '#a98155');
      dot(-12, -46, 4, '#8a6640'); // the sack
      box(-8, -40, 17, 23, '#f2f2f2');
      for (let y = -37; y < -20; y += 7) box(-8, y, 17, 3.5, DARK);
      limb(-2, -36, -13, -44, 4, DARK);
      limb(4, -34, 10 - swing * 8, -26, 4, DARK);
      dot(3, -48, 8.5, SKIN);
      box(-4, -52, 16, 5, BLACK);
      dot(6, -49.5, 1.4, '#ffffff');
      ctx.fillStyle = CLOTH;
      ctx.beginPath();
      ctx.arc(3, -52, 8.5, Math.PI, 0);
      ctx.fill();
    },
    clown(swing) {
      limb(-2, -18, -3 - swing * 10, -3, 7, '#2e8b57');
      limb(2, -18, 3 + swing * 10, -3, 7, '#2e8b57');
      dot(-3 - swing * 10 + 4, -2, 5, '#c0392b');
      dot(3 + swing * 10 + 4, -2, 5, '#c0392b'); // big shoes
      box(-9, -40, 18, 24, '#d62828'); // spotted red jacket
      for (const [x, y] of [
        [-4, -35],
        [5, -31],
        [-3, -24],
        [4, -20],
      ])
        dot(x, y, 2.3, '#f4c542');
      limb(-6, -36, -16, -30 - swing * 8, 4, '#d62828');
      limb(6, -36, 16, -30 + swing * 8, 4, '#d62828');
      for (const [x, y] of [
        [-6, -55],
        [0, -60],
        [7, -58],
        [-9, -48],
      ])
        dot(x, y, 5.5, '#ff7a00'); // orange curls
      dot(2, -49, 9, '#ffffff');
      dot(11, -48, 3.2, '#d62828');
      dot(5, -52, 1.6, BLACK);
      dot(0, -52, 1.6, BLACK);
      limb(1, -44, 8, -43, 1.5, '#c0392b');
    },
    acrobat(swing) {
      limb(0, -26, -13 - swing * 3, -2, 6, '#2f333b');
      limb(0, -26, 13 + swing * 3, -2, 6, '#2f333b'); // black leotard
      limb(0, -26, 0, -30, 11, '#2f333b');
      limb(0, -32, 0, -42, 11, '#1f6fb2'); // blue shirt
      limb(0, -40, -9, -48, 5, '#1f6fb2');
      limb(0, -40, 9, -48, 5, '#1f6fb2');
      limb(-9, -48, -17, -56, 4, SKIN);
      limb(9, -48, 17, -56, 4, SKIN);
      dot(0, -50, 8, SKIN);
      box(-8, -55, 16, 3, '#1abc9c');
      dot(3, -50, 1.3, BLACK);
    },
    baron(swing) {
      limb(-2, -18, -3 - swing * 7, -2, 6, BLACK);
      limb(3, -18, 4 + swing * 7, -2, 6, BLACK);
      ctx.fillStyle = '#1f6f63'; // long coat
      ctx.beginPath();
      ctx.moveTo(-7, -44);
      ctx.lineTo(8, -44);
      ctx.lineTo(13, -12);
      ctx.lineTo(-13, -12);
      ctx.fill();
      for (const y of [-38, -30, -22]) dot(2, y, 1.6, '#f4c542');
      limb(5, -38, 18, -28, 4, '#1f6f63');
      limb(19, -30, 21 + swing * 3, -1, 2.5, WOOD); // walking stick
      dot(2, -52, 8.5, SKIN);
      dot(5, -54, 1.3, BLACK);
      limb(3, -48, 14, -45, 3, '#b9bec6');
      limb(3, -48, -5, -45, 3, '#b9bec6'); // moustache
      box(-7, -72, 18, 13, '#6b4a2f');
      dot(2, -72, 9, '#6b4a2f'); // tall fur hat
    },
    cyclist(swing, step) {
      const wheel = (x) => {
        ctx.strokeStyle = '#8d99ab';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, -12, 11, 0, TAU);
        ctx.stroke();
        limb(x, -12, x + Math.cos(step * 2) * 10, -12 + Math.sin(step * 2) * 10, 1.2, '#8d99ab');
      };
      wheel(-18);
      wheel(18);
      limb(-18, -12, -2, -14, 2.5, '#d62828');
      limb(-2, -14, 10, -30, 2.5, '#d62828');
      limb(10, -30, -8, -28, 2.5, '#d62828');
      limb(-8, -28, -2, -14, 2.5, '#d62828');
      limb(10, -30, 18, -12, 2.5, '#d62828');
      limb(-8, -32, -2 + Math.cos(step) * 6, -14 + Math.sin(step) * 6, 5, DARK); // pedalling leg
      limb(-8, -32, 2, -48, 9, '#f4c542');
      limb(2, -46, 13, -33, 4, '#f4c542');
      dot(6, -55, 7.5, SKIN);
      dot(9, -56, 1.2, BLACK);
      ctx.fillStyle = '#1f6fb2';
      ctx.beginPath();
      ctx.arc(5, -58, 8, Math.PI, 0);
      ctx.fill(); // helmet
    },
    tinkerer(swing) {
      limb(-2, -18, -3 - swing * 8, -2, 6, DARK);
      limb(2, -18, 3 + swing * 8, -2, 6, DARK);
      box(-8, -41, 16, 24, '#4a7c59');
      limb(-6, -30, 17, -62, 2.5, WOOD); // a stick
      ctx.save(); // the cantenna on it
      ctx.translate(20, -68);
      ctx.rotate(-0.45);
      box(-9, -7, 18, 14, '#b9bec6');
      box(-9, -3, 18, 7, '#d62828'); // tin and label
      for (const x of [-6, 4]) limb(x, -7, x, 7, 1, '#7c8594'); // ribs
      ctx.fillStyle = '#57677f';
      ctx.beginPath();
      ctx.ellipse(9, 0, 3, 7, 0, 0, TAU);
      ctx.fill(); // open end
      limb(-3, -7, -3, -13, 1.5, BLACK); // the probe
      ctx.restore();
      limb(3, -37, 4, -45, 4, '#4a7c59');
      dot(0, -49, 8, SKIN);
      dot(3, -50, 1.3, BLACK);
      box(-8, -58, 16, 5, '#e8702a');
    },
    gold(swing) {
      // the node, in gold
      limb(-6, -12, -7 - swing * 6, -2, 4, '#8a6a14');
      limb(6, -12, 7 + swing * 6, -2, 4, '#8a6a14');
      box(-13, -40, 26, 28, '#f4c542');
      box(-9, -35, 18, 11, '#fff3c4');
      dot(-3, -30, 1.6, BLACK);
      dot(5, -30, 1.6, BLACK);
      limb(-2, -26, 4, -26, 1.2, BLACK);
      dot(-7, -18, 2, '#ffffff');
      dot(0, -18, 2, '#ffffff');
      limb(8, -40, 8, -62, 2.5, '#8a6a14');
      dot(8, -63, 3, swing > 0 ? '#ffffff' : '#f4c542');
    },
    parrot(swing) {
      // a parrot, around (0, 0), facing right
      limb(-10, 2, -26, 8, 4, '#d62828');
      limb(-10, 4, -24, 13, 3, '#1f6fb2'); // tail
      ctx.fillStyle = '#2e8b57';
      ctx.beginPath();
      ctx.ellipse(-1, 0, 13, 8, 0, 0, TAU);
      ctx.fill();
      dot(11, -7, 7.5, '#d62828');
      dot(13, -9, 2.2, '#ffffff');
      dot(13.5, -9, 1.1, BLACK);
      ctx.fillStyle = '#f4c542';
      ctx.beginPath();
      ctx.moveTo(17, -9);
      ctx.quadraticCurveTo(24, -7, 19, -1);
      ctx.lineTo(16, -4);
      ctx.fill();
      ctx.fillStyle = '#1f6fb2';
      ctx.beginPath();
      ctx.moveTo(-6, -3);
      ctx.lineTo(4, -3);
      ctx.lineTo(-7, -3 - swing * 17);
      ctx.fill(); // wing
    },
    ufo(swing) {
      // a tiny saucer, around (0, 0)
      ctx.fillStyle = '#bfe8c9';
      ctx.beginPath();
      ctx.arc(0, -4, 11, Math.PI, 0);
      ctx.fill();
      dot(-3, -7, 1.8, BLACK);
      dot(3, -7, 1.8, BLACK);
      ctx.fillStyle = '#8d99ab';
      ctx.beginPath();
      ctx.ellipse(0, 0, 26, 8, 0, 0, TAU);
      ctx.fill();
      [-16, -5, 6, 17].forEach((x, i) =>
        dot(x, 2, 2, swing > 0 === (i % 2 === 0) ? '#f4c542' : '#d62828')
      );
    },
    node(swing) {
      limb(-6, -12, -7 - swing * 6, -2, 4, DARK);
      limb(6, -12, 7 + swing * 6, -2, 4, DARK);
      box(-13, -40, 26, 28, '#57677f');
      box(-9, -35, 18, 11, '#bfe8c9'); // case and screen
      dot(-3, -30, 1.6, BLACK);
      dot(5, -30, 1.6, BLACK);
      limb(-2, -26, 4, -26, 1.2, BLACK);
      dot(-7, -18, 2, '#d62828');
      dot(0, -18, 2, '#f4c542');
      limb(8, -40, 8, -62, 2.5, BLACK);
      dot(8, -63, 3, swing > 0 ? '#5cff8d' : '#2e8b57'); // blinking tip
    },
  };
  // a little ghost drifting after whoever mentions it
  function drawGhost(x, y, age) {
    ctx.save();
    ctx.translate(x, y + Math.sin(age * 3) * 6);
    ctx.globalAlpha = Math.min(1, age) * (0.7 + Math.sin(age * 5) * 0.1);
    ctx.shadowColor = pal.shade;
    ctx.shadowBlur = 12;
    ctx.fillStyle = pal.ink;
    ctx.beginPath();
    ctx.arc(0, -12, 15, Math.PI, 0);
    ctx.lineTo(15, 12);
    for (let i = 0; i < 4; i++)
      ctx.quadraticCurveTo(
        15 - i * 7.5 - 3.75,
        12 + (i % 2 ? -6 : 8) + Math.sin(age * 6 + i) * 2,
        15 - (i + 1) * 7.5,
        12
      );
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';
    // a friendly one: big shining eyes, rosy cheeks, a smile and a wave
    for (const ex of [-5.5, 5.5]) {
      dot(ex, -13, 3.6, COAL);
      dot(ex + 1.2, -14.4, 1.3, '#ffffff');
    }
    ctx.globalAlpha *= 0.75;
    dot(-10, -6, 2.6, '#f29ca3');
    dot(10, -6, 2.6, '#f29ca3');
    ctx.globalAlpha /= 0.75;
    ctx.strokeStyle = COAL;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, -6.5, 4.5, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(22, -8 + Math.sin(age * 9) * 4);
    ctx.stroke();
    ctx.restore();
  }
  // the middle of a rare visitor, where a ball has to land
  const rareY = () =>
    run.kind === 'ufo'
      ? H * (1 - UFO_UP) + (reduced ? 0 : Math.sin(run.age * 5) * 14)
      : H - (pile ? surface(run.x) : 0) - 30 * manScale();
  const birdY = () => H * (1 - BIRD_UP) + (reduced ? 0 : Math.sin(run.age * 3) * 22);
  // hit: feathers, a shriek, and off it goes faster
  function ruffle(x, y) {
    run.speed = Math.min(380, run.speed + 170);
    run.say = pick(lines.parrotHurt);
    run.said = run.age;
    if (!reduced)
      for (let i = 0; i < 9; i++)
        parts.push({
          kind: 'feather',
          x,
          y,
          r: 4,
          vx: (Math.random() - 0.5) * 160,
          vy: -Math.random() * 120,
          rot: Math.random() * TAU,
          vr: (Math.random() - 0.5) * 8,
          age: 1.5,
        });
  }
  function drawBird() {
    const k = manScale(),
      y = birdY();
    ctx.save();
    ctx.translate(run.x, y);
    ctx.scale(k * run.dir, k);
    ctx.shadowColor = pal.shade;
    ctx.shadowBlur = 8;
    FIGURES.parrot(reduced ? 1 : Math.sin(run.age * 16));
    ctx.restore();
    if (run.say) balloon(run.say, run.x, y - 20 * k);
  }
  // hit: it is gone in a burst, and its part is the visitor's
  function catchRare() {
    const kind = run.kind,
      x = run.x,
      y = rareY(),
      [t, part] = SNOW_RARE[kind].split(':'),
      v = Number(part),
      fresh = !have(t, v);
    run = null;
    unlocked.add(t + ':' + v);
    parts.push({
      kind: t,
      item: { t, v, dx: 0, up: 0, own: false },
      x,
      y,
      r: SIZE[t] * manScale(),
      vx: 0,
      vy: reduced ? 0 : -120,
      rot: 0,
      vr: 0,
      age: 1,
    });
    if (!reduced)
      for (let i = 0; i < 22 && chunks.length < 140; i++)
        chunks.push({
          x,
          y,
          vx: (Math.random() - 0.5) * 380,
          vy: -Math.random() * 340,
          s: 2 + Math.floor(Math.random() * 3),
        });
    if (opts.onRare) opts.onRare(kind, t, v, fresh);
  }
  function drawRare() {
    const k = manScale();
    ctx.save();
    ctx.translate(run.x, rareY());
    ctx.scale(k, k);
    ctx.lineCap = 'round';
    ctx.shadowColor = '#f4c542';
    ctx.shadowBlur = 16;
    if (run.kind === 'gold') {
      ctx.translate(0, 30);
      ctx.scale(run.dir, 1);
    }
    FIGURES[run.kind](reduced ? 1 : Math.sin(run.age * 14));
    ctx.restore();
  }
  const GHOST_MOCK = 0.6; // how often a ball through it earns a remark
  // the middle of the ghost, or null
  function ghostAt() {
    const g = run && run.ghost;
    if (!g) return null;
    return {
      x: run.x - run.dir * 58 * manScale() + g.ox,
      y: H - (pile ? surface(run.x) : 0) - 48 * manScale() + g.oy,
      mocks: g.mock ? g.mock.text : null,
    };
  }
  function drawRun() {
    if (!run) return;
    if (run.rare) {
      drawRare();
      return;
    }
    if (run.fly) {
      drawBird();
      return;
    }
    if (run.ghost) {
      const at = ghostAt();
      drawGhost(at.x, at.y, run.age);
    }
    const k = manScale(),
      step = run.step / 11,
      swing = run.pause > 0 ? 0 : Math.sin(step);
    const ground = H - (pile ? surface(run.x) : 0) - run.hop + 2;
    ctx.save();
    ctx.translate(run.x, ground);
    ctx.scale(k, k);
    ctx.lineCap = 'round';
    ctx.shadowColor = pal.shade;
    ctx.shadowBlur = 6;
    if (run.kind === 'acrobat') {
      // cartwheels
      ctx.translate(0, -30);
      ctx.rotate(run.dir * run.age * 7);
      ctx.translate(0, 30);
    } else {
      ctx.translate(
        0,
        -Math.abs(Math.cos(step)) * (run.kind === 'clown' ? 7 : run.kind === 'cyclist' ? 0 : 2.5)
      );
      ctx.scale(run.dir, 1);
    }
    const act = run.act;
    if (act && act.kind === 'fall')
      ctx.rotate(
        (-run.dir * run.dir * Math.min(1, act.t * 4, (ACTS.fall - act.t) * 4) * Math.PI) / 2
      );
    if (act && act.kind === 'spin') {
      ctx.translate(0, -30);
      ctx.rotate((act.t / ACTS.spin) * TAU);
      ctx.translate(0, 30);
    }
    FIGURES[run.kind](swing, step);
    if (act && act.kind === 'fist') {
      const up = -58 + Math.sin(act.t * 25) * 4;
      limb(4, -38, 17, up, 4, DARK);
      dot(18, up - 3, 4.5, SKIN);
    }
    if (run.hat) drawItem(run.hat, 3, -62, 1); // the snowman's, on its own head
    ctx.restore();
    // near the snowman while it talks, speak higher up so the two can both be read
    const lift = man && man.say && Math.abs(run.x - man.x) < 240 ? 70 : 0;
    if (run.say) balloon(run.say, run.x, ground - 74 * k - lift);
    // the ghost has its say a moment later, from higher up
    const boo =
      run.ghost && (run.ghost.mock ? run.ghost.mock.text : run.age > 1.6 && run.ghost.say);
    if (boo)
      balloon(
        boo,
        run.x - run.dir * 58 * k + run.ghost.ox,
        ground - 74 * k - lift - 52 + run.ghost.oy
      );
  }
  // Call the clown that and the acrobat comes to stand by it: it pelts the
  // snowman with snowballs until only a heap is left, then leaves.
  function avenge() {
    if (avenger || !man) return;
    const dir = man.x > W / 2 ? 1 : -1; // from the side with room to stand
    avenger = { x: dir > 0 ? -40 : W + 40, dir, age: 0, wait: 0, mode: 'come', say: null, said: 0 };
    show();
    wake();
  }
  function moveAvenger(dt) {
    const a = avenger;
    if (!a) return;
    a.age += dt;
    if (a.say && a.age - a.said > 3) a.say = null;
    const done = !man || man.hp <= 0;
    const tell = (list) => {
      a.say = pick(list);
      a.said = a.age;
    };
    if (a.mode === 'go') {
      a.x -= a.dir * 220 * dt;
      if (a.x < -60 || a.x > W + 60) {
        avenger = null;
        show();
      }
    } else if (done) {
      a.mode = 'go';
      if (man) tell(lines.avenged);
    } else if (a.mode === 'come') {
      a.x += a.dir * 240 * dt;
      if ((a.x - (man.x - a.dir * 170 * manScale())) * a.dir >= 0) {
        a.mode = 'throw';
        a.wait = 1;
        tell(lines.avenge);
      }
    } else {
      man.pause = 0.5; // it stands there and takes it
      man.byOther = true; // not the visitor's doing: not counted
      if ((a.wait -= dt) > 0) return;
      a.wait = 0.8;
      const k = manScale();
      balls.push({
        x0: a.x + a.dir * 12 * k,
        y0: H - (pile ? surface(a.x) : 0) - 52 * k,
        x: man.x + (Math.random() - 0.5) * 20 * k,
        y: manGround() - manHeight() * (0.25 + Math.random() * 0.65),
        age: 0,
        side: true,
      });
    }
  }
  function drawAvenger() {
    const a = avenger;
    if (!a) return;
    const k = manScale(),
      ground = H - (pile ? surface(a.x) : 0) + 2;
    ctx.save();
    ctx.translate(a.x, ground);
    ctx.scale(k, k);
    ctx.lineCap = 'round';
    ctx.shadowColor = pal.shade;
    ctx.shadowBlur = 6;
    if (a.mode !== 'throw') {
      ctx.translate(0, -30);
      ctx.rotate((a.mode === 'go' ? -a.dir : a.dir) * a.age * 8);
      ctx.translate(0, 30);
    }
    FIGURES.acrobat(0);
    ctx.restore();
    if (a.say) balloon(a.say, a.x, ground - 74 * k);
  }
  /* ---- Santa (optional, comes with the passers-by) -------------------------- */
  // Now and then he crosses the sky and throws down a present. It bursts open
  // where it lands: a new part for the snowman, found from then on.
  function scheduleSanta(ms) {
    win.clearTimeout(santaTimer);
    santaTimer = null;
    // no next visit is counted down while a present waits: opening it starts that
    if (started && runOn && manOn && !gifts.length && !waiting)
      santaTimer = win.setTimeout(() => {
        if (doc.hidden || !santaNow()) scheduleSanta(60000);
      }, ms);
  }
  function santaNow() {
    if (!started || sleigh || rider || gifts.length || !manOn) return false;
    const dir = Math.random() < 0.5 ? 1 : -1;
    seen('who', 'santa');
    sleigh = {
      x: dir > 0 ? -200 : W + 200,
      y: Math.max(110, H * 0.17),
      dir,
      age: 0,
      drop: W * (0.2 + Math.random() * 0.6),
      dropped: false,
      down: null,
      vy: 0,
      rot: 0,
    };
    show();
    wake();
    return true;
  }
  const drop = (x, y, vx, vy) =>
    gifts.push({ x: Math.max(16, Math.min(W - 16, x)), y, vx, vy, rot: 0, landed: false });
  // Shot out of the air with a snowball: the sleigh crashes and spills two
  // presents, or he shakes his fist and rides off on a reindeer, or, now and
  // then, he climbs down, beats the snowman to a heap and tells it so.
  const onSleigh = (x, y) =>
    !!sleigh &&
    !sleigh.down &&
    (x - sleigh.x) * sleigh.dir > -45 * manScale() &&
    (x - sleigh.x) * sleigh.dir < 170 * manScale() &&
    Math.abs(y - sleigh.y) < 48;
  // at least one hit in five brings the sleigh down with its two presents
  let dry = Number(opts.dry) || 0;
  function shoot(how) {
    if (!sleigh || sleigh.down) return null;
    const r = Math.random();
    let way = how || (r < 0.15 ? 'beat' : r < 0.55 ? 'ride' : 'crash');
    if (way === 'beat' && !(man && man.hp > 0)) way = 'ride';
    if (!how && dry >= 4) way = 'crash';
    dry = way === 'crash' ? 0 : dry + 1;
    if (opts.onSanta) opts.onSanta(dry);
    sleigh.down = way;
    for (let i = 0; i < 12 && chunks.length < 140; i++)
      chunks.push({
        x: sleigh.x,
        y: sleigh.y,
        vx: (Math.random() - 0.5) * 300,
        vy: -Math.random() * 220,
        s: 2 + Math.floor(Math.random() * 3),
      });
    if (way !== 'crash') {
      rider = {
        mode: way,
        x: sleigh.x + sleigh.dir * 100 * manScale(),
        y: sleigh.y,
        vy: -120,
        dir: sleigh.dir,
        age: 0,
        wait: 0.5,
        say: null,
        said: 0,
      };
      if (way === 'ride') rider.say = pick(lines.santaFist);
    }
    wake();
    return way;
  }
  function moveRider(dt) {
    const a = rider;
    if (!a) return;
    a.age += dt;
    if (a.say && a.age - a.said > 3) a.say = null;
    const floor = H - (pile ? surface(a.x) : 0) + 2;
    if (a.y < floor || a.vy < 0) {
      a.vy += 500 * dt;
      a.y = Math.min(floor, a.y + a.vy * dt);
    } else {
      a.y = floor;
      a.vy = 0;
    }
    if (a.mode === 'beat' && man && man.hp > 0) {
      const gap = man.x - a.x,
        reach = 30 * manK();
      a.dir = Math.sign(gap) || a.dir;
      if (Math.abs(gap) > reach) {
        a.x += a.dir * 190 * dt;
        return;
      }
      man.pause = 0.5;
      man.byOther = true;
      if (a.y < floor || (a.wait -= dt) > 0) return;
      a.wait = 0.4;
      a.punch = a.age;
      hit(17, a.dir * 90, { x: man.x - a.dir * 8, y: manGround() - manHeight() * Math.random() });
      if (man.hp <= 0) {
        a.say = pick(lines.santaBeat);
        a.said = a.age;
      }
      return;
    }
    if (a.mode === 'beat' && a.say) return; // he has his say first
    a.x += a.dir * (a.mode === 'ride' ? 270 : 130) * dt;
    if (a.x < -80 || a.x > W + 80) {
      rider = null;
      show();
    }
  }
  // the part in the next present: one not found yet, while there is one
  function prize() {
    const all = Object.keys(VARIANTS)
      .flatMap((t) => Array.from({ length: VARIANTS[t] }, (_, v) => [t, v]))
      .filter(
        ([t, v]) => !BASIC.includes(t + ':' + v) && !Object.values(SNOW_RARE).includes(t + ':' + v)
      );
    const fresh = all.filter(([t, v]) => !have(t, v));
    const list = fresh.length ? fresh : all;
    return list[Math.floor(Math.random() * list.length)];
  }
  function moveSanta(dt) {
    if (sleigh) {
      const s = sleigh;
      s.age += dt;
      s.x += s.dir * (s.down === 'crash' ? 90 : 170) * dt;
      if (!s.dropped && !s.down && (s.x - s.drop) * s.dir >= 0) {
        s.dropped = true;
        drop(s.x, s.y + 10, s.dir * 40, -60);
      }
      if (s.down) {
        // falling out of the sky
        s.vy += 420 * dt;
        s.y += s.vy * dt;
        s.rot += s.dir * dt * 1.6;
        if (s.y > H - 20) {
          if (s.down === 'crash') {
            drop(s.x - 34, H - 40, -60, -220);
            drop(s.x + 34, H - 40, 60, -260);
            for (let i = 0; i < 24 && chunks.length < 140; i++)
              chunks.push({
                x: s.x,
                y: H - 30,
                vx: (Math.random() - 0.5) * 420,
                vy: -Math.random() * 380,
                s: 2 + Math.floor(Math.random() * 3),
              });
          }
          sleigh = null;
          show();
        }
      } else if (s.x < -240 || s.x > W + 240) {
        sleigh = null;
        show();
      }
    }
    moveRider(dt);
    let landed = false;
    for (const g of gifts) {
      const floor = H - (pile ? surface(g.x) : 0) - 9;
      if (g.y < floor || g.vy < 0) {
        g.vy = Math.min(260, g.vy + 420 * dt);
        g.x = Math.max(16, Math.min(W - 16, g.x + g.vx * dt));
        g.y += g.vy * dt;
        g.rot += dt * 4;
      } else {
        // it lies there until clicked
        g.y = floor;
        g.rot = 0;
        g.vy = 0;
        if (!g.landed) {
          g.landed = true;
          landed = true;
        }
      }
    }
    if (landed && opts.onPresent) opts.onPresent(gifts.length);
  }
  // whether (x, y) is on a present lying there, with a finger's room
  const giftAt = (x, y) => gifts.findIndex((g) => g.landed && Math.hypot(x - g.x, y - g.y) <= 24);
  const onGift = (x, y) => giftAt(x, y) >= 0;
  function openGift(at) {
    if (!gifts[at]) return;
    const [g] = gifts.splice(at, 1),
      [t, v] = prize(),
      x = g.x,
      y = g.y,
      k = manScale();
    const fresh = !have(t, v);
    unlocked.add(t + ':' + v);
    parts.push({
      kind: t,
      item: { t, v, dx: 0, up: 0, own: false },
      x,
      y: y - (reduced ? 0 : 20),
      r: SIZE[t] * k,
      vx: 0,
      vy: reduced ? 0 : -160,
      rot: 0,
      vr: 0,
      age: 1,
    });
    if (!reduced)
      for (let i = 0; i < 10 && chunks.length < 140; i++)
        chunks.push({
          x,
          y,
          vx: (Math.random() - 0.5) * 260,
          vy: -Math.random() * 260,
          s: 2 + Math.floor(Math.random() * 3),
        });
    if (opts.onUnlock) opts.onUnlock(t, v, fresh, gifts.length);
    if (!gifts.length) scheduleSanta(150000 + Math.random() * 150000);
    show();
  }
  // the reindeer and the man, drawn facing right around (0, 0)
  function reindeer(rx, stride, lead) {
    limb(rx - 9, -3, rx - 14 - stride * 7, 12, 3, '#6b4a2f');
    limb(rx + 8, -3, rx + 13 + stride * 7, 12, 3, '#6b4a2f');
    limb(rx - 10, -6, rx + 10, -7, 11, '#8a5a36');
    limb(rx + 9, -9, rx + 15, -19, 6, '#8a5a36');
    dot(rx + 17, -21, 5, '#8a5a36');
    limb(rx + 15, -25, rx + 12, -34, 1.8, '#d9c9a3');
    limb(rx + 13, -30, rx + 18, -33, 1.5, '#d9c9a3');
    dot(rx + 18, -22, 1.1, BLACK);
    dot(rx + 22, -20, 2, lead ? '#ff3b30' : BLACK);
  }
  function claus(fist) {
    box(-12, -24, 17, 18, '#d62828');
    dot(-2, -28, 7, SKIN);
    dot(1, -24, 5.5, '#f2f2f2');
    dot(2, -29, 1.2, BLACK);
    ctx.fillStyle = '#d62828';
    ctx.beginPath();
    ctx.moveTo(-9, -32);
    ctx.lineTo(5, -32);
    ctx.lineTo(-13, -44);
    ctx.fill();
    box(-9, -34, 15, 3.5, '#f2f2f2');
    dot(-13, -44, 2.8, '#f2f2f2');
    if (fist != null) {
      limb(3, -20, 17, fist, 5, '#d62828');
      dot(19, fist - 2, 4.5, SKIN);
    }
  }
  function drawSanta() {
    const k = manScale();
    for (const g of gifts) {
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.rot);
      box(-9, -9, 18, 18, '#d62828');
      box(-2, -9, 4, 18, '#f4c542');
      box(-9, -2, 18, 4, '#f4c542');
      dot(-4, -11, 3, '#f4c542');
      dot(4, -11, 3, '#f4c542');
      ctx.restore();
    }
    if (sleigh) {
      const s = sleigh;
      ctx.save();
      ctx.translate(s.x, s.y + (s.down ? 0 : Math.sin(s.age * 2) * 8));
      ctx.rotate(s.rot);
      ctx.scale(s.dir * k, k);
      ctx.lineCap = 'round';
      ctx.shadowColor = pal.shade;
      ctx.shadowBlur = 6;
      limb(10, -8, 148, -14, 1.5, '#c9a227'); // the reins
      for (const [i, rx] of [62, 104, 146].entries())
        if (!(rider && i === 1)) reindeer(rx, Math.sin(s.age * 9 + i * 2), i === 2);
      ctx.fillStyle = '#b3201f'; // the sleigh
      ctx.beginPath();
      ctx.moveTo(-34, -16);
      ctx.quadraticCurveTo(-30, 8, 0, 8);
      ctx.lineTo(22, 8);
      ctx.quadraticCurveTo(30, -2, 24, -10);
      ctx.lineTo(6, -6);
      ctx.lineTo(-20, -8);
      ctx.fill();
      limb(-28, 16, 24, 16, 3, '#c9a227');
      limb(-16, 8, -18, 16, 2, '#c9a227');
      limb(10, 8, 12, 16, 2, '#c9a227');
      dot(-24, -18, 9, '#8a6640'); // the sack
      if (!rider) claus(s.down ? -34 : null);
      ctx.restore();
    }
    const a = rider;
    if (!a) return;
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.scale(a.dir * k, k);
    ctx.lineCap = 'round';
    ctx.shadowColor = pal.shade;
    ctx.shadowBlur = 6;
    if (a.mode === 'ride') {
      // bareback, like a horse, fist in the air
      const g = Math.sin(a.age * 16);
      ctx.translate(0, -12 - Math.abs(g) * 6);
      reindeer(0, g, true);
      ctx.translate(2, 4);
      claus(-38 + Math.sin(a.age * 22) * 4);
    } else {
      const stride = a.wait === 0.4 ? 0 : Math.sin(a.age * 14);
      limb(-4, -8, -6 - stride * 8, -1, 6, '#2f333b');
      limb(1, -8, 3 + stride * 8, -1, 6, '#2f333b');
      const jab = a.punch != null && a.age - a.punch < 0.15;
      claus(null);
      limb(3, -20, jab ? 28 : 14, jab ? -26 : -18, 5, '#d62828');
      dot(jab ? 30 : 16, jab ? -26 : -18, 4.5, SKIN);
    }
    ctx.restore();
    if (a.say) balloon(a.say, a.x, a.y - 56 * k);
  }
  /* ---- the tools in sight --------------------------------------------------- */
  // At the pointer: the snowblower while it is in hand, else a shovel while the
  // pointer is down at the settled snow. Both face the way they last moved.
  let facing = 1;
  let shovel = opts.shovel !== false;
  // the shovel still to be picked up, standing at the bottom left
  const standing = () =>
    !shovel && pile && !gentle && !(man && man.gift)
      ? {
          x: Math.max(30, Math.min(96, W * 0.12)),
          ground: H - surface(Math.max(30, Math.min(96, W * 0.12))),
        }
      : null;
  const onShovel = (x, y) => {
    const s = standing();
    return !!s && Math.abs(x - s.x) <= 24 && y >= s.ground - 56 && y <= H;
  };
  function takeShovel(e) {
    if (e.isPrimary === false || e.button > 0 || !onShovel(e.clientX, e.clientY)) return;
    if (e.target && e.target.closest && e.target.closest(OVER)) return;
    swallow(e);
    shovel = true;
    if (opts.onShovel) opts.onShovel();
    pileDirty = true;
    wake();
    if (reduced) draw();
  }
  // arriveLate(): walks in to his spot, then says why he is late. true while walking.
  function moveLate(dt) {
    const far = Math.min(200, W * 0.35),
      to = man.from > 0 ? far : W - far;
    if (man.hp > 0 && (man.x - to) * man.from < 0) {
      man.pause = 0.1;
      man.next = 1;
      man.x += man.from * 90 * dt;
      return true;
    }
    man.late = false;
    excuse();
    return false;
  }
  // the first visit: the snowman walks in and hands the visitor the shovel
  const HOLD = 2.6; // s he holds it out while he has his say
  function moveGift(dt) {
    const g = man.gift;
    if (g.told) {
      man.pause = 0.5;
      if ((g.t += dt) < HOLD && man.hp > 0) return;
    } else {
      const far = Math.min(260, W * 0.4),
        to = man.from > 0 ? far : W - far;
      man.pause = 0.1;
      if (!reduced && (man.x - to) * man.from < 0) {
        man.x += man.from * 90 * dt;
        return;
      }
      g.told = true;
      if (opts.onIntro) opts.onIntro();
      return;
    }
    man.gift = null;
    shovel = true;
    if (opts.onShovel) opts.onShovel();
    pileDirty = true;
  }
  function drawStanding() {
    const held = man && man.gift;
    const at = held ? { x: man.x + man.from * 34 * manK(), ground: manGround() } : standing();
    if (!at) return;
    ctx.save();
    ctx.translate(at.x, at.ground + 4);
    ctx.rotate(held ? man.from * 0.35 : 0.22);
    ctx.lineCap = 'round';
    ctx.shadowColor = pal.shade;
    ctx.shadowBlur = 8;
    limb(0, -16, 0, -52, 4, '#7a5234');
    limb(-7, -54, 7, -54, 4, '#7a5234'); // handle and grip
    ctx.fillStyle = '#c0392b';
    ctx.beginPath();
    ctx.moveTo(-10, -18);
    ctx.lineTo(10, -18);
    ctx.lineTo(12, 2);
    ctx.lineTo(-12, 2);
    ctx.fill();
    limb(-11, 2, 11, 2, 2.5, '#b9bec6');
    ctx.restore();
  }
  const atSnow = () => pile && py != null && py >= H - Math.max(12, pileTop) - 34;
  const toolShown = () =>
    px != null &&
    !drag &&
    !gentle &&
    (tool === 'blower' || (tool !== 'ball' && shovel && atSnow()));
  // the shovel is what the visitor sees at the pointer: only then does passing hurt
  const shovelShown = () => !tool && toolShown();
  // snow thrown up out of the blower's chute
  function jet(n) {
    if (reduced || px == null) return;
    for (let i = 0; i < n && chunks.length < 140; i++) {
      chunks.push({
        x: px + facing * 8,
        y: py - 34,
        vx: facing * (120 + Math.random() * 180),
        vy: -(180 + Math.random() * 220),
        s: 2 + Math.floor(Math.random() * 3),
      });
    }
  }
  function drawTool() {
    if (!toolShown()) return;
    const k = manScale();
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(facing * k, k);
    ctx.lineCap = 'round';
    ctx.shadowColor = pal.shade;
    ctx.shadowBlur = 6;
    if (tool === 'blower') {
      const shake = holding ? (Math.random() - 0.5) * 2 : 0;
      ctx.translate(shake, shake);
      limb(-20, -12, -38, -36, 3.5, '#3a4657');
      limb(-38, -36, -46, -34, 4.5, '#15181d'); // handlebar
      box(-22, -16, 26, 16, '#d62828');
      box(-18, -22, 15, 7, '#3a4657'); // body and engine
      limb(-2, -18, 4, -32, 8, '#d62828');
      limb(4, -32, 12, -36, 7, '#d62828'); // chute
      box(4, -12, 16, 17, '#8d99ab'); // the mouth
      const spin = holding ? (performance.now() / 40) % 5 : 0;
      for (let y = -10 + spin; y < 4; y += 5) limb(6, y, 18, y + 3, 1.8, '#3a4657'); // auger
      for (const wx of [-15, -1]) {
        dot(wx, 4, 6, '#15181d');
        dot(wx, 4, 2.2, '#8d99ab');
      }
    } else {
      limb(-5, -8, -30, -40, 3.5, '#7a5234');
      limb(-34, -38, -26, -44, 3.5, '#7a5234'); // handle and grip
      ctx.fillStyle = '#c0392b';
      ctx.beginPath();
      ctx.moveTo(-9, -12);
      ctx.lineTo(3, -18);
      ctx.quadraticCurveTo(16, -6, 14, 8);
      ctx.lineTo(6, 8);
      ctx.quadraticCurveTo(6, -4, -9, -12);
      ctx.fill();
      limb(14, 8, 6, 8, 2.5, '#b9bec6'); // the steel edge
    }
    ctx.restore();
  }
  function moveTo(x, y) {
    if (drag) {
      drag.x = x;
      drag.y = y;
      px = x;
      py = y;
      wake();
      return;
    }
    if (px != null) {
      mvx += x - px;
      mvy += y - py; // read once a frame by stir()
      if (pile && !gentle && shovel) plough(px, py, x, y);
      shove(px, py, x, y);
      if (Math.abs(x - px) > 1) facing = Math.sign(x - px);
    }
    const was = toolShown();
    px = x;
    py = y;
    if (was || toolShown()) wake(); // still snow too is redrawn under the tool
  }
  // Mouse and pen through pointer events; a finger through touch events, which
  // keep coming while the finger scrolls the page (pointer events stop then).
  function onMove(e) {
    if (e.isPrimary !== false && e.pointerType !== 'touch') moveTo(e.clientX, e.clientY);
  }
  function onTouch(e) {
    const p = e.touches && e.touches[0];
    if (p) moveTo(p.clientX, p.clientY);
  }
  function onLeave() {
    const was = toolShown();
    px = py = null;
    if (was) wake();
  }

  /* ---- the loop ----------------------------------------------------------- */
  const animating = () =>
    !!hunt ||
    !!sleigh ||
    !!rider ||
    falling() ||
    !!run ||
    !!avenger ||
    balls.length > 0 ||
    splats.length > 0 ||
    floats.length > 0 ||
    frost !== frostGoal() ||
    !!man ||
    (!reduced && (fall || chunks.length > 0 || parts.length > 0));
  // stir: the pointer's wind in the falling snow, once a frame. Flakes
  // within pushRadius of a moving pointer get pushed along its movement and
  // swirled around it, the push fading smoothly with distance. A pointer
  // that does not move barely stirs anything. One distance check per flake.
  function stir(dt) {
    const vx = mvx / dt,
      vy = mvy / dt;
    mvx = mvy = 0;
    pvx += (vx - pvx) * 0.5;
    pvy += (vy - pvy) * 0.5; // smooth the pointer's speed
    if (px == null || !pushK || !pushR) return;
    const speed = Math.hypot(pvx, pvy);
    if (speed < 30) return;
    const r2 = pushR * pushR,
      cap = 900;
    for (const f of flakes) {
      const dx = f.x - px,
        dy = f.y - py,
        d2 = dx * dx + dy * dy;
      if (d2 >= r2) continue;
      const d = Math.sqrt(d2) || 1,
        w = (1 - d / pushR) * (1 - d / pushR);
      const k = pushK * w * dt * (0.6 + f.z * 0.6);
      // along the movement
      f.ix += pvx * k * 4;
      f.iy += pvy * k * 4;
      // round the pointer, turning the way the pointer passes the flake
      const turn = Math.sign(pvx * dy - pvy * dx) || 1;
      f.ix += (-dy / d) * turn * speed * k * 1.5;
      f.iy += (dx / d) * turn * speed * k * 1.5;
      const m = Math.hypot(f.ix, f.iy);
      if (m > cap) {
        f.ix *= cap / m;
        f.iy *= cap / m;
      }
    }
  }
  function step(dt) {
    t += dt;
    const wind = 10 * Math.sin(t / 9) + 5 * Math.sin(t / 3.7 + 1);
    if (fall && !reduced) {
      stir(dt);
      const speed = SNOW_STEPS.intensity[intensity].speed;
      for (const f of flakes) {
        f.y += (f.vy * speed + f.iy) * dt;
        f.x += f.ix * dt;
        if (f.ix || f.iy) {
          const ease = Math.exp(-dt * 2.2);
          f.ix *= ease;
          f.iy *= ease;
          if (Math.abs(f.ix) + Math.abs(f.iy) < 0.5) f.ix = f.iy = 0;
        }
        if (f.y < -60) f.y = -10;
        f.x += (wind * (0.3 + f.z) + Math.sin(t * f.fq + f.ph) * f.sway * (0.4 + f.z)) * dt;
        if (f.x < -8) f.x += W + 16;
        else if (f.x > W + 8) f.x -= W + 16;
        const ground = pile ? H - surface(f.x) : H + 8;
        if (f.y >= ground) {
          if (pile) {
            land(f.x, 10 + f.z * 26);
            counts.landed++;
          }
          Object.assign(f, newFlake(true));
        }
      }
    }
    for (let i = chunks.length - 1; i >= 0; i--) {
      const c = chunks[i];
      c.vy += 900 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      if (c.y > H + 20 || c.x < -40 || c.x > W + 40) chunks.splice(i, 1);
    }
    moveFrost(dt);
    moveBalls(dt);
    moveMan(dt);
    moveRun(dt);
    moveSanta(dt);
    moveAvenger(dt);
    moveHunt(dt);
    if (pile) relax(2);
  }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (fall) {
      for (const f of flakes) {
        const sp = sprites[f.s];
        ctx.globalAlpha = f.a;
        ctx.drawImage(sp.c, f.x - sp.half, f.y - sp.half, sp.size, sp.size);
      }
      ctx.globalAlpha = 1;
    }
    if (pile) {
      const now = performance.now();
      if (pileDirty && (reduced || !fall || now - pileDrawn > 60)) drawPile();
      if (pileTop >= 0.4) ctx.drawImage(pileCv, 0, H - pileCv.height / dpr, W, pileCv.height / dpr);
    }
    for (const c of chunks) {
      const sp = sprites[c.s];
      ctx.drawImage(sp.c, c.x - sp.half * 1.6, c.y - sp.half * 1.6, sp.size * 1.6, sp.size * 1.6);
    }
    drawFrost();
    drawMan();
    drawSanta();
    drawRun();
    drawAvenger();
    drawHunt();
    drawBalls();
    drawFloats();
    drawStanding();
    drawDrag();
    drawTool();
  }
  // Frame budget: when the work of a frame stays above 6 ms, or frames come
  // slower than 30 a second, for about a second, use fewer flakes (and at
  // the lowest settings a sharper but cheaper canvas).
  function budget(work, gap) {
    workEma += (work - workEma) * 0.05;
    gapEma += (Math.min(gap, 200) - gapEma) * 0.05;
    if (workEma > 6 || gapEma > 34) slowFrames++;
    else slowFrames = Math.max(0, slowFrames - 1);
    if (slowFrames > 60 && quality > 0.3) {
      quality = Math.max(0.3, quality * 0.75);
      slowFrames = 0;
      if (quality < 0.5) {
        W = 0;
        resize();
      } else fitFlakes();
    }
  }
  function frame(ts) {
    raf = 0;
    if (!started || doc.hidden) return;
    const gap = last ? ts - last : 16;
    const dt = Math.min(0.05, gap / 1000);
    last = ts;
    const t0 = performance.now();
    step(dt);
    draw();
    counts.frames++;
    budget(performance.now() - t0, gap);
    if (animating() || (pile && pileDirty)) raf = win.requestAnimationFrame(frame);
  }
  function wake() {
    if (!started || raf || doc.hidden) return;
    if (!fall && !pile && !man && !run && !hunt && !balls.length && !splats.length) return;
    if (
      reduced &&
      !hunt &&
      !man &&
      !run &&
      !sleigh &&
      !rider &&
      !falling() &&
      !avenger &&
      !chunks.length &&
      !balls.length &&
      !splats.length &&
      frost === frostGoal()
    ) {
      // still: draw once, after the snow has settled where the plough left it
      if (pile) {
        for (let k = 0; k < 40 && relax(2) > 0.05; k++);
      }
      draw();
      return;
    }
    last = 0;
    raf = win.requestAnimationFrame(frame);
  }
  function sleep() {
    if (raf) {
      win.cancelAnimationFrame(raf);
      raf = 0;
    }
  }
  function onVisible() {
    if (doc.hidden) {
      engine('off');
      sleep();
    } else wake();
  }
  function onResize() {
    resize();
    if (reduced || !animating()) {
      pileDirty = true;
      wake();
    }
  }
  function onPrint() {
    canvas.style.visibility = 'hidden';
  }
  function afterPrint() {
    canvas.style.visibility = '';
  }
  function show() {
    canvas.style.display =
      tool === 'blower' ||
      hunt ||
      sleigh ||
      rider ||
      gifts.length ||
      fall ||
      pile ||
      man ||
      run ||
      avenger ||
      balls.length ||
      splats.length
        ? ''
        : 'none';
  }

  const api = {
    canvas,
    // start({ fall, pile, intensity, buildup, palette }): put the canvas on the
    // page and begin. intensity and buildup left out keep what they were.
    // palette: 'light', 'dark', { ink, deep, shade }, or left out to read the
    // --snow-* tokens.
    start({ fall: f = true, pile: p = true, intensity: i, buildup: b, palette } = {}) {
      if (!started) {
        started = true;
        (opts.parent || doc.body).appendChild(canvas);
        win.addEventListener('resize', onResize, { passive: true });
        doc.addEventListener('visibilitychange', onVisible);
        doc.addEventListener('pointermove', onMove, { passive: true });
        doc.addEventListener('pointerleave', onLeave, { passive: true });
        doc.addEventListener('touchmove', onTouch, { passive: true });
        doc.addEventListener('touchend', onLeave, { passive: true });
        doc.addEventListener('touchcancel', onLeave, { passive: true });
        win.addEventListener('beforeprint', onPrint);
        win.addEventListener('afterprint', afterPrint);
      }
      if (tool) listenTool(true);
      if (manOn && !man) newMan(false);
      listenDrag(manOn);
      schedule(8000);
      doc.addEventListener('pointerdown', takeShovel, { capture: true, passive: true });
      scheduleSanta(45000);
      api.setPalette(palette);
      resize();
      if (i !== undefined) api.setIntensity(i);
      if (b !== undefined) api.setBuildup(b);
      api.setFall(f);
      api.setPile(p);
      return api;
    },
    // stop(): take the canvas off the page and let go of every listener.
    stop() {
      stopHunt();
      started = false;
      listenTool(false);
      doc.removeEventListener('pointerdown', takeShovel, { capture: true });
      letGo();
      listenDrag(false);
      balls = [];
      splats = [];
      floats = [];
      combo = 0;
      parts = [];
      man = null;
      run = null;
      avenger = null;
      sleigh = null;
      gifts = [];
      rider = null;
      win.clearTimeout(santaTimer);
      iceCv = null;
      win.clearTimeout(runTimer);
      frost = 0;
      frostCv = null;
      engine('off');
      if (audio) {
        audio.close().catch(() => {});
        audio = null;
      }
      sleep();
      canvas.remove();
      win.removeEventListener('resize', onResize);
      doc.removeEventListener('visibilitychange', onVisible);
      doc.removeEventListener('pointermove', onMove);
      doc.removeEventListener('pointerleave', onLeave);
      doc.removeEventListener('touchmove', onTouch);
      doc.removeEventListener('touchend', onLeave);
      doc.removeEventListener('touchcancel', onLeave);
      win.removeEventListener('beforeprint', onPrint);
      win.removeEventListener('afterprint', afterPrint);
      chunks = [];
      return api;
    },
    setFall(on) {
      fall = !!on;
      if (fall && reduced) for (const f of flakes) f.y = Math.random() * H; // a still field
      show();
      sleep();
      draw();
      wake();
      return fall;
    },
    // setPile(false) clears the settled snow; it starts again from nothing.
    setPile(on) {
      pile = !!on;
      if (!pile) {
        heights.fill(0);
        chunks = [];
        frost = 0;
      } else if (reduced && pileStats().max < 1) quietLayer();
      pileDirty = true;
      show();
      sleep();
      draw();
      wake();
      return pile;
    },
    // setIntensity('light' | 'normal' | 'heavy'): at once; unknown names mean 'normal'.
    setIntensity(name) {
      intensity = stepName('intensity', name);
      if (W) {
        fitFlakes();
        sleep();
        draw();
        wake();
      }
      return intensity;
    },
    // setBuildup('off' | 'slow' | 'normal' | 'fast'): for the snow that lands from now on.
    setBuildup(name) {
      buildup = stepName('buildup', name);
      return buildup;
    },
    // setTool('blower' | 'ball' | null): what a click or tap anywhere then does:
    // blow a gust, or throw a snowball. null (the default): nothing.
    setTool(name) {
      tool = name === 'blower' || name === 'ball' ? name : null;
      if (started) {
        listenTool(!!tool);
        show();
      }
      // picking the blower up starts it, once the page has been pressed
      const active = win.navigator.userActivation;
      engine(started && tool === 'blower' && active && active.isActive ? 'idle' : 'off');
      return tool;
    },
    blow,
    throwBall,
    // throwBack(): the snowman throws one at the screen now, for checks
    throwBack: () => throwBack(W / 2, H / 2, true),
    // startHunt(seconds), stopHunt(): the timed round; hunt(): { left, score, targets } or null
    startHunt,
    stopHunt: () => stopHunt(),
    hunt: () =>
      hunt
        ? {
            left: hunt.left,
            score: hunt.score,
            targets: hunt.targets.map((n) => ({ x: n.x, y: n.y, say: n.say })),
          }
        : null,
    // setSound(on): the snowball's whoosh and thud.
    setSound(on) {
      sound = !!on;
      engine(sound && tool === 'blower' && started ? 'idle' : 'off');
      return sound;
    },
    // setRunner(on): passers-by cross now and then.
    setRunner(on) {
      const was = runOn;
      runOn = !!on;
      if (!runOn) {
        run = null;
        show();
      }
      if (!runOn) {
        sleigh = null;
        putAway();
      }
      if (runOn !== was) {
        schedule(3000);
        setDown();
        scheduleSanta(45000);
      }
      return runOn;
    },
    // santaNow(): send him at once, for checks. design(), setDesign(design),
    // preview(canvas, design, mark), previewPick(), previewPlace(), previewPart(),
    // nudge(), defaultDesign() and found() are for an editor of the snowman.
    santaNow,
    present: () =>
      gifts.length
        ? { x: gifts[0].x, y: gifts[0].y, landed: gifts[0].landed, count: gifts.length }
        : null,
    // shootSleigh(way): 'crash', 'ride' or 'beat', or by chance, for checks
    shootSleigh: (way) => shoot(way),
    sleighAt: () => (sleigh ? { x: sleigh.x, y: sleigh.y, dir: sleigh.dir } : null),
    santa: () => rider && { mode: rider.mode, x: rider.x, says: rider.say },
    design: () => design.map((i) => Object.assign({}, i)),
    setDesign(next) {
      if (!Array.isArray(next) || next.length > MAX_ITEMS || !next.every(okItem)) return false;
      design = next.map(bare);
      if (man) man.items = design.map((i) => Object.assign({ own: true }, i));
      if (opts.onDesign) opts.onDesign(design);
      if (W) draw();
      return true;
    },
    preview,
    previewPick,
    previewPlace,
    previewPart,
    nudge,
    defaultDesign: () => DEFAULT_DESIGN.map(bare),
    found: () => [...BASIC, ...unlocked],
    // addFound(['hat:1', ...]): parts found some other way than in a present
    addFound(keys) {
      keys.forEach((k) => unlocked.add(k));
      return api.found();
    },
    // runNow(kind): send one off at once ('crook', 'clown', 'node', ...), for checks
    runNow,
    // setTalk(on): the snowman's speech bubbles.
    setTalk(on) {
      talk = !!on;
      if (run && !talk) run.say = null;
      if (man) {
        if (!talk) man.say = null;
        else if (!man.say) say('idle');
        draw();
      }
      return talk;
    },
    // setSnowman(on): a whole new one walking along the bottom, or none.
    setSnowman(on) {
      manOn = !!on;
      if (started) {
        if (!manOn) {
          letGo();
          man = null;
          parts = [];
          avenger = null;
          sleigh = null;
          putAway();
        } else if (!man) newMan(false);
        listenDrag(manOn);
        setDown();
        scheduleSanta(45000);
        show();
        sleep();
        draw();
        wake();
      }
      return manOn;
    },
    // welcome(): a snowman walks in from the side (with reduced motion he is
    // there), stops, onIntro() for his words, and then the shovel is handed
    // over (onShovel). For a first visit.
    welcome() {
      api.setSnowman(true);
      if (!started) return false;
      newMan(!reduced);
      man.from = man.dir;
      if (reduced) man.x = W * 0.72;
      man.gift = { t: 0, told: false };
      shovel = false;
      show();
      sleep();
      draw();
      wake();
      return true;
    },
    // arriveLate(): for a visitor who has the snowman already: he walks in from
    // the side (with reduced motion he is there) and says an excuse.
    arriveLate() {
      api.setSnowman(true);
      if (!started) return false;
      newMan(!reduced);
      man.from = man.dir;
      man.say = null;
      if (reduced) {
        man.x = W * 0.72;
        excuse();
      } else man.late = true;
      show();
      sleep();
      draw();
      wake();
      return true;
    },
    // excusePool(): { generic, own } as arriveLate() picks from, for checks
    excusePool,
    // ghostAt(): { x, y, mocks } of the ghost on screen or null, for checks
    ghostAt,
    // snowman(): { x, ground, height, hp, stage } or null, for checks
    snowman: () =>
      man
        ? {
            x: man.x,
            ground: manGround(),
            height: manHeight(),
            hp: man.hp,
            stage: stageOf(man.hp),
            size: man.size,
            says: man.say && man.say.text,
            dir: man.dir,
            has: man.items.map((i) => i.t),
            items: man.items.map((i) => Object.assign({}, i)),
            building: !!man.building,
            dragging: drag && drag.item.t,
            lying: parts
              .filter((p) => p.item)
              .map((p) => ({ name: p.item.t, v: p.item.v, x: p.x, y: p.y })),
          }
        : null,
    // setSwearing(on): whether the snowman may use the rude words.
    setSwearing(on) {
      swearing = !!on;
      return swearing;
    },
    // setGentle(on): the pointer then neither hurts the snowman nor pushes snow.
    setGentle(on) {
      gentle = !!on;
      return gentle;
    },
    announce,
    // setPace('calm' | 'normal' | 'busy'): from the next line and passer-by on.
    setPace(name) {
      paceStep = stepName('pace', name);
      if (man) man.next = Math.min(man.next, soon());
      if (runTimer) schedule(soon() * 1000);
      return paceStep;
    },
    // setFrost('off' | 'slow' | 'normal' | 'fast'): how fast the screen freezes.
    setFrost(name) {
      frostStep = stepName('frost', name);
      if (!SNOW_STEPS.frost[frostStep]) frost = 0;
      if (W) {
        sleep();
        draw();
        wake();
      }
      return frostStep;
    },
    // setFloor(px): the snow and everybody on it move up or down with it.
    // room: the snow stays lower than this many px (none given: as high as usual).
    setFloor(px, room) {
      const next = Math.max(0, Math.round(Number(px) || 0));
      const nextRoom = room > 0 ? room : Infinity;
      if (nextRoom !== pileRoom) {
        pileRoom = nextRoom;
        fitPile();
        const top = maxHeap();
        for (let i = 0; i < heights.length; i++) heights[i] = Math.min(heights[i], top);
        pileDirty = true;
      }
      if (next === floor) return floor;
      floor = next;
      if (started) onResize();
      return floor;
    },
    // setLines(lines): the same kinds of lines in another language.
    setLines,
    setPalette(p) {
      pal =
        typeof p === 'object' && p
          ? Object.assign({}, PALETTES.dark, p)
          : PALETTES[p] || readPalette();
      if (dpr && W) {
        makeSprites();
        pileDirty = true;
        draw();
      }
      return pal;
    },
    plough,
    // flakes(): the falling flakes ({ x, y, ix, iy, ... }), for checks
    flakes: () => flakes,
    // step(seconds): advance and draw without the loop, for tests.
    step(sec = 1 / 60) {
      const n = Math.ceil(sec * 60);
      for (let i = 0; i < n; i++) step(1 / 60);
      draw();
      return api.stats();
    },
    stats() {
      const p = pileStats();
      return {
        fall,
        pile,
        floor,
        reduced,
        running: !!raf,
        width: W,
        height: H,
        dpr,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        flakes: fall ? flakes.length : 0,
        intensity,
        buildup,
        frost,
        tool,
        runner: runOn,
        running_past: run && Math.round(run.x),
        sleigh: sleigh && Math.round(sleigh.x),
        present: gifts.length > 0,
        avenger: avenger && avenger.mode,
        passer: run && run.kind,
        passer_act: run && run.act && run.act.kind,
        passer_hat: run && run.hat,
        passer_says: run && run.say,
        ghost: !!(run && run.ghost),
        ghost_says: run && run.ghost && run.ghost.say,
        engine: motor ? motor.state : 'off',
        sound,
        sounds: Object.assign({}, played),
        swearing,
        combo,
        pace: paceStep,
        next_line: man && man.next,
        gentle,
        shovel,
        audio: audio && audio.state,
        balls: balls.length,
        splats: splats.length,
        quality,
        maxPile,
        pileMax: p.max,
        pileMean: p.mean,
        chunks: chunks.length,
        ink: pal.ink,
        landed: counts.landed,
        ploughedOff: counts.ploughedOff,
        frames: counts.frames,
        workMs: workEma,
      };
    },
  };
  return api;
}
