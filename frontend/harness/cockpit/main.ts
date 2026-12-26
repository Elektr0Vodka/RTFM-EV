import '../../src/index.css';
import '../../src/app-layers.css';

import { loadSpriteBuddyAssets, type BuddyAgentId } from '../../src/buddy/agents';
import { EV_CHARACTERS, isEvCharacterId } from '../../src/buddy/own/evCharacters';
import { CockpitRuntime } from '../../src/cockpit/cockpitRuntime';
import {
  DEFAULT_COCKPIT_PREFS,
  parseCockpitPrefs,
  type CockpitPrefs,
} from '../../src/cockpit/cockpitSettings';
import type { LabelFn } from '../../src/cockpit/instruments/types';
import { SpriteCabin } from '../../src/cockpit/pilot/spriteCabin';
import { buildCockpitPalette, readThemeTokens } from '../../src/cockpit/scene/cockpitPalette';
import type { PilotKind } from '../../src/cockpit/scene/cockpitScene';
import { checkCockpit, type CockpitDocument } from '../../src/cockpit/setup/parseCockpit';
import { COCKPIT_PRESETS } from '../../src/cockpit/setup/presets';
import en from '../../src/i18n/locales/en.json';
import { FakeMesh } from './fakeMesh';

/**
 * The cockpit preview page. Everything is chosen in the address:
 *
 *   ?theme=crt-green&buddy=clippy&motion=calm&quality=low&chat=text&dm=1
 *   &layout=compact&hide=chat,radio&scene=lost|alert|distress|flood|quiet|noposition
 *   &cockpit=watch|traffic|amber (a ready-made cockpit) or a cockpit file as JSON
 *
 * `window.lab` drives it from the console or from a script: `lab.jump()`,
 * `lab.mention()`, `lab.flood(true)`, `await lab.shot('name')`,
 * `await lab.record('name', 8)`, `lab.stats()`.
 */

const params = new URLSearchParams(location.search);
const theme = params.get('theme') ?? 'original';
if (theme !== 'original') document.documentElement.dataset.theme = theme;
const buddy = params.get('buddy') ?? 'elektrovodka';
const sceneName = params.get('scene') ?? 'normal';

const prefs: CockpitPrefs = parseCockpitPrefs({
  ...DEFAULT_COCKPIT_PREFS,
  quality: params.get('quality') ?? 'normal',
  motion: params.get('motion') ?? 'full',
  chat: params.get('chat') ?? 'counts',
  dmText: params.get('dm') === '1',
  layout: params.get('layout') ?? 'auto',
  warp: Number(params.get('warp') ?? 60),
  hidden: (params.get('hide') ?? '').split(',').filter(Boolean),
});

const words = en as Record<string, unknown>;
const label: LabelFn = (key, vars) => {
  const text = typeof words[key] === 'string' ? (words[key] as string) : key;
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? ''));
};

function fontFamily(): string {
  const mono = getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim();
  return mono || "ui-monospace, 'Cascadia Mono', Consolas, monospace";
}

/** `?cockpit=watch` (a ready-made one) or `?cockpit=<a cockpit file as JSON>`. */
function startingCockpit(): CockpitDocument | null {
  const wanted = params.get('cockpit');
  if (!wanted) return null;
  const preset = COCKPIT_PRESETS.find((each) => each.id === wanted);
  let value: unknown = preset ? { ...preset.cockpit, name: preset.id } : null;
  if (!preset) {
    try {
      value = JSON.parse(wanted);
    } catch {
      value = null;
    }
  }
  const result = checkCockpit(value);
  return result.ok ? result.cockpit : null;
}

async function main(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const mesh = new FakeMesh({ noPosition: sceneName === 'noposition' });
  let cabin: SpriteCabin | null = null;
  let pilot: PilotKind = { type: 'none' };
  if (isEvCharacterId(buddy)) {
    pilot = { type: 'own', character: EV_CHARACTERS[buddy] };
  } else if (buddy !== 'none') {
    const assets = await loadSpriteBuddyAssets(buddy as BuddyAgentId);
    if (assets) {
      cabin = new SpriteCabin(assets, prefs.motion === 'calm');
      pilot = { type: 'screen' };
    }
  }

  const runtime = new CockpitRuntime({
    canvas,
    source: mesh,
    prefs,
    reducedMotion: false,
    palette: buildCockpitPalette(readThemeTokens()),
    cockpit: startingCockpit(),
    font: fontFamily(),
    label,
    pilot,
    cabin: () => cabin?.picture() ?? null,
  });
  const fit = () => runtime.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio);
  window.addEventListener('resize', fit);
  fit();

  const push = () => runtime.setContext(mesh.context());
  push();
  const contextTimer = window.setInterval(push, 1000);

  // The scene to start in.
  if (sceneName === 'quiet') mesh.rate = 0.03;
  if (sceneName === 'flood') mesh.rate = 60;
  if (sceneName === 'lost') {
    mesh.setConnected(false);
    push();
  }
  for (let i = 0; i < 5; i++) mesh.message(i === 3 ? 'direct' : 'channel');
  mesh.start();
  runtime.start();
  // Spam Guard is on in the made-up mesh, so the protection instrument has a state.
  mesh.emit({ type: 'lockdown', on: false, enabled: true });
  // And the node watch state could be read: nothing is open.
  mesh.emit({ type: 'watch', watch: null, known: true });
  if (sceneName === 'alert') {
    window.setTimeout(() => mesh.emit({ type: 'lockdown', on: true }), 1500);
    window.setTimeout(
      () => mesh.emit({ type: 'watch', watch: { name: 'Dune Relay', kind: 'silent' } }),
      1500
    );
  }
  if (sceneName === 'distress') {
    window.setTimeout(() => mesh.emit({ type: 'distress', distress: { sender: 'Mara' } }), 1500);
  }

  const post = (name: string, body: Blob) => fetch(`/__save/${name}`, { method: 'POST', body });
  const lab = {
    runtime,
    mesh,
    jump: () => runtime.jumpNow(),
    mention: () => {
      mesh.message('channel');
      mesh.emit({ type: 'mention' });
      cabin?.attention();
    },
    direct: () => {
      mesh.message('direct');
      mesh.emit({ type: 'direct' });
      cabin?.attention();
    },
    brace: () => runtime.pilotControl?.brace(),
    sleep: (on = true) => runtime.pilotControl?.setAsleep(on),
    flood: (on: boolean) => {
      mesh.rate = on ? 60 : 0.9;
    },
    rate: (perSecond: number) => {
      mesh.rate = perSecond;
    },
    lost: (on: boolean) => {
      mesh.setConnected(!on);
      push();
    },
    lockdown: (on: boolean) => mesh.emit({ type: 'lockdown', on, enabled: true }),
    /** Another cockpit: a cockpit file as an object, checked like any other; null for the starting one. */
    cockpit: (value: unknown) => {
      const result = value === null ? null : checkCockpit(value);
      if (result === null || result.ok) runtime.setCockpit(result ? result.cockpit : null);
      return result === null || result.ok;
    },
    /** As with the editor open: empty places show their screen. */
    editing: (on: boolean) => runtime.setEditing(on),
    stats: (reset = false) => runtime.readStats(reset),
    /** The picture as it is on screen, written to the review folder. */
    shot: async (name: string) => {
      // Draw and read in the same task: the drawing buffer is not kept.
      runtime.step(0);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (blob) await post(`${name}.png`, blob);
      return blob?.size ?? 0;
    },
    /** A recording of `seconds`, written to the review folder as WebM. */
    record: async (name: string, seconds: number) => {
      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, {
        mimeType: 'video/webm;codecs=vp9',
        videoBitsPerSecond: 6_000_000,
      });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => chunks.push(event.data);
      const done = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
      recorder.start(500);
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      recorder.stop();
      await done;
      const blob = new Blob(chunks, { type: 'video/webm' });
      await post(`${name}.webm`, blob);
      return blob.size;
    },
    dispose: () => {
      window.clearInterval(contextTimer);
      mesh.stop();
      cabin?.dispose();
      runtime.dispose();
    },
  };
  (window as unknown as { lab: typeof lab }).lab = lab;
  const note = document.getElementById('note');
  if (note)
    note.textContent = params.get('note') === '0' ? '' : `${theme} / ${buddy} / ${sceneName}`;
}

void main();
