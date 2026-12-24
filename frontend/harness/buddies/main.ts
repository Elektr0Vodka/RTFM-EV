/**
 * Preview page for RTFM-EV's own buddies. A studio (turntable, every movement
 * and expression, sizes, the character-cell view), the three of them standing
 * together, and a fake page where one does the notification sequence.
 * `shots.ts` writes the review screenshots.
 */
import {
  decodeEvCustomBuddy,
  encodeEvCustomBuddy,
  EV_ACTION_NAMES,
  EV_CHARACTER_IDS,
  EV_CUSTOM_LIMITS,
  EV_EDITOR_FIELDS,
  EV_EDITOR_GROUPS,
  EV_EXPRESSIONS,
  EvBuddy,
  evCharacterOf,
  evFeetPoint,
  newEvCustomBuddy,
  parseEvCustomBuddy,
  randomEvOptions,
  type EvActionName,
  type EvCalmMode,
  type EvCharacterId,
  type EvCustomBuddy,
  type EvOptions,
} from '../../src/buddy/own';
import { drawCells, excusesOf, nameOf, SAMPLE_FACES, screenShades, signatureOf } from './shared';
import { installShots } from './shots';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const studio = new EvBuddy({
  canvas: $<HTMLCanvasElement>('#studio'),
  heightPx: 320,
  fidgets: false,
});
const stage = $('#stage');
const walkerCanvas = $<HTMLCanvasElement>('#walker');
let walkerHeight = 110;
const walker = new EvBuddy({
  canvas: walkerCanvas,
  heightPx: walkerHeight,
  onFrame: (frame) => {
    const feet = evFeetPoint(walkerHeight);
    walkerCanvas.style.transform = `translate(${frame.x - feet.x}px, ${frame.y - feet.y}px)`;
    for (const event of frame.events) {
      if (event === 'knock') flashTarget();
      // Back from wandering off: an excuse in his own voice.
      if (event === 'returned') window.setTimeout(sayExcuse, 0);
    }
  },
});
const both = [studio, walker];

// The three of them together, each with his own habits switched on.
const family = EV_CHARACTER_IDS.map((id) => {
  const figure = document.createElement('figure');
  const canvas = document.createElement('canvas');
  const caption = document.createElement('figcaption');
  caption.textContent = nameOf(id);
  figure.append(canvas, caption);
  $('#family').append(figure);
  const buddy = new EvBuddy({ canvas, heightPx: 170, character: id, fidgets: true, restAfter: 12 });
  canvas.addEventListener('click', () => pickCharacter(id));
  return buddy;
});
const everyone = [...both, ...family];

function sayExcuse(): void {
  const list = excusesOf(walker.character.id);
  walker.say(list[Math.floor(Math.random() * list.length)]);
}

// ---- the fake page ---------------------------------------------------------

const home = () => ({ x: stage.clientWidth - 90, y: stage.clientHeight - 24 });
walker.place(home());
// With nothing to do for a while he wanders off the page; any input or message
// brings him back. Shorter here than the app would use, so it can be seen.
const roam = () =>
  walker.setWander({
    stage: { width: stage.clientWidth, height: stage.clientHeight },
    home: home(),
    minSeconds: 30,
    maxSeconds: 50,
  });
roam();
window.addEventListener('resize', () => {
  if (!walker.animator.isBusy) walker.place(home());
  roam();
});

let lastTarget: HTMLElement | null = null;
function flashTarget(): void {
  if (!lastTarget) return;
  const el = lastTarget;
  el.classList.add('hit');
  window.setTimeout(() => el.classList.remove('hit'), 180);
}

function pointOf(el: HTMLElement): { x: number; y: number } {
  const box = (el.querySelector('.badge') ?? el).getBoundingClientRect();
  const frame = stage.getBoundingClientRect();
  return { x: box.left + box.width / 2 - frame.left, y: box.top + box.height / 2 - frame.top };
}

stage.addEventListener('click', (event) => {
  const el = (event.target as HTMLElement).closest<HTMLElement>('[data-target]');
  if (!el) return;
  lastTarget = el;
  walker.notify({
    count: Number(el.dataset.count ?? 1),
    label: el.dataset.label,
    target: pointOf(el),
    home: home(),
  });
});
// "Look with me": he follows what the user attends to on this page (a click, a
// focused element, the pointer once it rests), never the moving pointer.
const toStage = (clientX: number, clientY: number) => {
  const frame = stage.getBoundingClientRect();
  const inside =
    clientX >= frame.left &&
    clientX <= frame.right &&
    clientY >= frame.top &&
    clientY <= frame.bottom;
  return inside ? { x: clientX - frame.left, y: clientY - frame.top } : null;
};
let lookWithMe = true;
const applyLookWith = () => walker.lookWith(lookWithMe ? { map: toStage, root: stage } : null);
applyLookWith();

// A spot that can be dragged about: "this is what I am looking at".
const spot = document.createElement('div');
spot.id = 'attention';
spot.title = 'Drag me: he looks at this';
stage.append(spot);
let spotOn = false;
const placeSpot = (x: number, y: number) => {
  spot.style.transform = `translate(${x - 9}px, ${y - 9}px)`;
  if (spotOn) walker.setAttention({ x, y });
};
placeSpot(300, 150);
spot.addEventListener('pointerdown', (event) => {
  event.stopPropagation();
  spot.setPointerCapture(event.pointerId);
  spotOn = true;
  spot.classList.add('on');
  const move = (e: PointerEvent) => {
    const at = toStage(e.clientX, e.clientY);
    if (at) placeSpot(at.x, at.y);
  };
  move(event);
  spot.addEventListener('pointermove', move);
  spot.addEventListener('pointerup', () => spot.removeEventListener('pointermove', move), {
    once: true,
  });
});

// ---- controls --------------------------------------------------------------

const controls = $('#controls');

function group(title: string): HTMLFieldSetElement {
  const set = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = title;
  set.append(legend);
  controls.append(set);
  return set;
}

function row(parent: HTMLElement, label?: string): HTMLDivElement {
  const div = document.createElement('div');
  div.className = 'row';
  if (label) {
    const l = document.createElement('label');
    l.textContent = label;
    div.append(l);
  }
  parent.append(div);
  return div;
}

function button(parent: HTMLElement, label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.addEventListener('click', onClick);
  parent.append(b);
  return b;
}

function choice<T extends string>(
  parent: HTMLElement,
  values: readonly T[],
  initial: T,
  onPick: (value: T) => void,
  label: (value: T) => string = (value) => value
): (value: T) => void {
  const buttons = values.map((value) => button(parent, label(value), () => pick(value)));
  const mark = (value: T) =>
    buttons.forEach((b, i) => b.classList.toggle('on', values[i] === value));
  const pick = (value: T) => {
    mark(value);
    onPick(value);
  };
  mark(initial);
  return mark;
}

const act = (name: EvActionName, params = {}) => both.forEach((b) => b.play(name, params));

// Who is in the studio and on the page.
const who = group('Character');
const markCharacter = choice(
  row(who),
  EV_CHARACTER_IDS,
  'elektrovodka',
  (id) => pickCharacter(id, false),
  nameOf
);
const signature = document.createElement('p');
signature.className = 'hint';
who.append(signature);
button(row(who), 'say his line', () => both.forEach((b) => b.say(signatureOf(b.character.id))));

function pickCharacter(id: EvCharacterId, mark = true): void {
  if (mark) markCharacter(id);
  custom = newEvCustomBuddy(id);
  walker.place(home());
  signature.textContent = `"${signatureOf(id)}"`;
  showCustom();
}

const actions = group('Movements');
function renderActions(): void {
  actions.querySelectorAll('.row').forEach((el) => el.remove());
  const r1 = row(actions);
  button(r1, 'tap', () => act('tap'));
  button(r1, 'tap left', () => act('tap', { side: -1 }));
  button(r1, 'point →', () => act('point', { dirX: 1, dirY: 0.15 }));
  button(r1, 'point ←', () => act('point', { dirX: -1, dirY: 0.1 }));
  button(r1, 'point ↑', () => act('point', { dirX: 0.35, dirY: 0.94 }));
  for (const name of EV_ACTION_NAMES) {
    if (name === 'tap' || name === 'point') continue;
    const params =
      name === 'antenna' || name === 'radioCall'
        ? { text: '+1 node' }
        : name === 'fistPump'
          ? { text: '$ gotcha' }
          : {};
    const b = button(r1, name, () => act(name, params));
    // He cannot do what he has no prop for (a sip without a mug).
    if (!studio.animator.canPlay(name)) b.style.opacity = '0.4';
  }
  const r2 = row(actions);
  button(r2, 'fall asleep', () => both.forEach((b) => b.sleep()));
  button(r2, 'wake', () => both.forEach((b) => b.wake()));
  button(r2, 'walk a square', () => {
    const h = home();
    walker.run([
      { do: 'walk', to: { x: h.x - 380, y: h.y } },
      { do: 'walk', to: { x: h.x - 380, y: h.y - 250 } },
      { do: 'walk', to: { x: h.x, y: h.y - 250 } },
      { do: 'walk', to: h },
    ]);
    studio.run([
      { do: 'turn', yaw: Math.PI / 2 },
      { do: 'wait', seconds: 0.6 },
      { do: 'turn', yaw: Math.PI },
      { do: 'wait', seconds: 0.6 },
      { do: 'turn', yaw: -Math.PI / 2 },
      { do: 'wait', seconds: 0.6 },
      { do: 'turn', yaw: 0 },
    ]);
  });
  button(r2, 'stop', () => both.forEach((b) => b.stopActing()));
  const r3 = row(actions);
  const input = document.createElement('input');
  input.type = 'text';
  input.value = 'Het staat in de handleiding.';
  input.style.flex = '1';
  r3.append(input);
  button(r3, 'say', () => both.forEach((b) => b.say(input.value)));
  const r4 = row(actions);
  button(r4, 'notify #test [3]', () => {
    stage.querySelector<HTMLElement>('[data-label="#test"]')!.click();
  });
  button(r4, 'new node heard', () => act('antenna', { text: '+1 node' }));
  const r5 = row(actions);
  button(r5, 'wander off now', () => {
    // Ignore the click itself as a sign of the user for a moment.
    walker.setWander(null);
    window.setTimeout(() => {
      roam();
      walker.animator.wanderSoon(0);
      walker.lookAt(null);
    }, 50);
  });
  button(r5, 'user is back', () => walker.comeBack());
  const r6 = row(actions, 'look with me');
  choice(r6, ['on', 'off'] as const, lookWithMe ? 'on' : 'off', (v) => {
    lookWithMe = v === 'on';
    applyLookWith();
  });
  button(r6, 'forget the spot', () => {
    spotOn = false;
    spot.classList.remove('on');
    walker.setAttention(null);
  });
  const r7 = row(actions, 'studio looks');
  button(r7, 'left', () => studio.setAttention({ x: -320, y: -200 }));
  button(r7, 'into the page', () => studio.setAttention({ x: 0, y: -260 }));
  button(r7, 'right', () => studio.setAttention({ x: 320, y: -200 }));
  button(r7, 'back at me', () => studio.setAttention(null));
}

{
  const set = group('Expressions');
  choice(row(set), ['auto', ...EV_EXPRESSIONS] as const, 'auto', (value) => {
    both.forEach((b) => b.setExpression(value === 'auto' ? null : SAMPLE_FACES[value]));
  });
}

// ---- the character editor ---------------------------------------------------
// Drawn from the field list in the module (evEditor.ts), so the app's settings
// can draw the same editor later. Saved buddies live in this page's own storage.

const SAVED_KEY = 'ev-preview-buddies';
let custom: EvCustomBuddy = newEvCustomBuddy('elektrovodka');
const editor = group('Character editor');

const savedCodes = (): string[] => {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((code) => decodeEvCustomBuddy(code) !== null) : [];
  } catch {
    return [];
  }
};
const storeCodes = (codes: string[]) => localStorage.setItem(SAVED_KEY, JSON.stringify(codes));

/** Show `custom` in the studio and on the page (name, voice and look). */
function showCustom(): void {
  both.forEach((b) => b.setCharacter(evCharacterOf(custom)));
  renderLook();
  renderActions();
}

function setOption<K extends keyof EvOptions>(key: K, value: EvOptions[K]): void {
  both.forEach((b) => b.setOptions({ [key]: value } as Partial<EvOptions>));
  custom = { ...custom, options: { ...studio.getOptions() } };
  renderActions();
}

const hex = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;

function renderLook(): void {
  editor.querySelectorAll('.row, h3, textarea').forEach((el) => el.remove());
  const options = studio.getOptions();

  const textRow = (
    label: string,
    value: string,
    maxLength: number,
    onChange: (value: string) => void
  ) => {
    const input = document.createElement('input');
    input.type = 'text';
    input.value = value;
    input.maxLength = maxLength;
    input.style.flex = '1';
    input.addEventListener('change', () => onChange(input.value));
    row(editor, label).append(input);
  };
  const heading = (text: string) => {
    const h = document.createElement('h3');
    h.textContent = text;
    editor.append(h);
  };

  heading('who');
  textRow('name', custom.name, EV_CUSTOM_LIMITS.name, (value) => {
    custom = parseEvCustomBuddy({ ...custom, name: value }) ?? custom;
    showCustom();
  });
  textRow('prompt', custom.prompt, EV_CUSTOM_LIMITS.prompt, (value) => {
    custom = parseEvCustomBuddy({ ...custom, prompt: value }) ?? custom;
    showCustom();
  });
  textRow('large word', custom.bigWord, EV_CUSTOM_LIMITS.bigWord, (value) => {
    custom = parseEvCustomBuddy({ ...custom, bigWord: value }) ?? custom;
    showCustom();
  });

  for (const groupId of EV_EDITOR_GROUPS) {
    heading(groupId);
    for (const field of EV_EDITOR_FIELDS.filter((f) => f.group === groupId)) {
      const current = options[field.key];
      if (field.kind === 'text') {
        textRow(field.key, String(current), field.maxLength, (value) => {
          setOption(field.key, value as never);
          renderLook();
        });
        continue;
      }
      const r = row(editor, field.key);
      const s = document.createElement('select');
      const values = field.kind === 'choice' ? field.choices : Object.keys(field.presets);
      for (const value of values) s.add(new Option(value, value, false, value === current));
      r.append(s);
      if (field.kind === 'choice') {
        s.addEventListener('change', () => setOption(field.key, s.value as never));
        continue;
      }
      // A colour: one of the presets, or any colour from the picker.
      const picker = document.createElement('input');
      picker.type = 'color';
      picker.value = hex(typeof current === 'number' ? current : field.presets[String(current)]);
      if (typeof current === 'number') s.add(new Option('own colour', '', true, true));
      s.addEventListener('change', () => {
        setOption(field.key, s.value as never);
        picker.value = hex(field.presets[s.value]);
      });
      picker.addEventListener('input', () => {
        setOption(field.key, parseInt(picker.value.slice(1), 16) as never);
      });
      picker.addEventListener('change', renderLook);
      r.append(picker);
    }
  }

  heading('keep and share');
  const r1 = row(editor);
  button(r1, 'surprise me', () => {
    custom = { ...custom, options: randomEvOptions(Math.random, studio.getOptions()) };
    showCustom();
  });
  button(r1, 'back to his own look', () => {
    custom = newEvCustomBuddy(custom.base, custom.name);
    showCustom();
  });
  button(r1, 'save', () => {
    const code = encodeEvCustomBuddy(custom);
    storeCodes([code, ...savedCodes().filter((other) => other !== code)].slice(0, 12));
    renderLook();
  });
  const code = document.createElement('textarea');
  code.rows = 2;
  code.style.width = '100%';
  code.value = encodeEvCustomBuddy(custom);
  code.spellcheck = false;
  editor.append(code);
  const r2 = row(editor);
  button(r2, 'load this code', () => {
    const loaded = decodeEvCustomBuddy(code.value);
    if (!loaded) {
      code.value = 'not a buddy code';
      return;
    }
    custom = loaded;
    markCharacter(custom.base);
    showCustom();
  });
  for (const saved of savedCodes()) {
    const buddy = decodeEvCustomBuddy(saved);
    if (!buddy) continue;
    const r = row(editor, buddy.name);
    button(r, 'load', () => {
      custom = buddy;
      markCharacter(custom.base);
      showCustom();
    });
    button(r, 'forget', () => {
      storeCodes(savedCodes().filter((other) => other !== saved));
      renderLook();
    });
  }
}

let cellSize: [number, number] = [40, 20];
{
  const set = group('View');
  choice(row(set, 'size'), ['110', '160', '320'] as const, '320', (v) =>
    studio.setHeight(Number(v))
  );
  choice(row(set, 'page buddy'), ['110', '160'] as const, '110', (v) => {
    walkerHeight = Number(v);
    walker.setHeight(walkerHeight);
    walker.place(home());
  });
  choice(row(set, 'background'), ['light', 'dark'] as const, 'light', (v) => {
    document.body.classList.toggle('dark', v === 'dark');
    everyone.forEach((b) => b.setOptions({ outline: v === 'dark' ? 'light' : 'dark' }));
    renderLook();
  });
  choice(row(set, 'backdrop'), ['checker', 'plain'] as const, 'checker', (v) =>
    document.body.classList.toggle('plain', v === 'plain')
  );
  choice(row(set, 'reduced motion'), ['auto', 'on', 'off'] as const, 'auto', (v) => {
    const mode: EvCalmMode = v === 'auto' ? 'auto' : v === 'on';
    everyone.forEach((b) => b.setCalm(mode));
  });
  const r4 = row(set, 'turntable');
  let spin = 0;
  let yaw = 0;
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '-180';
  slider.max = '180';
  slider.value = '0';
  slider.style.flex = '1';
  slider.addEventListener('input', () => {
    yaw = (Number(slider.value) * Math.PI) / 180;
    studio.setViewYaw(yaw);
  });
  const spinButton = button(r4, 'spin', () => {
    const on = !spin;
    spinButton.classList.toggle('on', on);
    if (!on) {
      cancelAnimationFrame(spin);
      spin = 0;
      return;
    }
    let last = performance.now();
    const turn = (now: number) => {
      yaw += ((now - last) / 1000) * 0.9;
      last = now;
      if (yaw > Math.PI) yaw -= Math.PI * 2;
      slider.value = String(Math.round((yaw * 180) / Math.PI));
      studio.setViewYaw(yaw);
      spin = requestAnimationFrame(turn);
    };
    spin = requestAnimationFrame(turn);
  });
  r4.append(slider);
  choice(row(set, 'fidgets'), ['off', 'on'] as const, 'off', (v) =>
    studio.animator.setFidgets(v === 'on')
  );
  choice(row(set, 'cells'), ['40x20', '60x30', '80x40'] as const, '40x20', (v) => {
    const [c, r] = v.split('x').map(Number);
    cellSize = [c, r];
  });
}

const stats = document.createElement('div');
stats.id = 'stats';
group('Cost (studio instance)').append(stats);

// ---- character cells -------------------------------------------------------

const cellsCanvas = $<HTMLCanvasElement>('#cells');
window.setInterval(() => {
  // Not while the studio gave its WebGL context back (off screen): asking for
  // cells would take a new one.
  if (document.hidden || !studio.renderer.hasContext) return;
  const frame = studio.renderCells(cellSize[0], cellSize[1]);
  if (frame) drawCells(cellsCanvas, frame, screenShades(studio));
}, 125);

window.setInterval(() => {
  const s = studio.stats;
  const info = studio.renderer.info();
  stats.textContent =
    `activity: ${studio.lastFrame.activity}   frames drawn: ${s.frames}\n` +
    `draw: last ${s.lastDrawMs.toFixed(2)} ms, mean ${(s.totalDrawMs / Math.max(1, s.frames)).toFixed(2)} ms\n` +
    `WebGL contexts taken: ${studio.renderer.contextsTaken}, held now: ${studio.renderer.hasContext}\n` +
    (info
      ? `draw calls ${info.calls}, triangles ${info.triangles}, textures ${info.textures}`
      : '');
}, 500);

$('#stage-hint').textContent =
  'He is 110 px tall here, the size planned for the app. His canvas moves with a CSS transform.';

const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const calmNote = () => {
  $('#calm-note').textContent =
    motion.matches && studio.animator.isCalm
      ? 'Your system asks for reduced motion, so they stand still and only their faces change. Set "reduced motion" to off (View) to see them move.'
      : '';
};
motion.addEventListener('change', calmNote);
controls.addEventListener('click', () => window.setTimeout(calmNote, 0));
calmNote();

pickCharacter('elektrovodka');
installShots({ studio, walker, family });
