import type { initAgent } from 'clippyjs';
import { actingFor } from './buddyActing';
import { restLayers, SpriteFigure, type SpriteData } from './buddyFigure';
import { BUDDY_SCALE, DEFAULT_BUDDY_LOOK, type BuddyLook } from './buddyLook';
import { BuddyPainter, loadSheet } from './buddyPainter';
import { BuddyPlayer, SCREEN_EDGE_PX } from './buddyPlayer';
import { CUSTOM_BUDDY_AGENTS, type CustomBuddyAgent } from './customAgents';
import {
  EV_CHARACTER_IDS,
  EV_CHARACTER_NAMES,
  isEvCharacterId,
  type EvCharacterId,
} from './own/evIds';

/**
 * The desktop buddies shipped by `clippyjs` (MIT library code; the characters
 * and sprite sheets are Microsoft's). Each agent is its own dynamic import, so
 * Vite emits it as a separate chunk and a browser only downloads the sprite
 * sheet (0.9-2.5 MB) of the buddy it picked. Sounds are never loaded.
 */
const CLIPPYJS_AGENT_IDS = [
  'clippy',
  'merlin',
  'bonzi',
  'f1',
  'genie',
  'genius',
  'links',
  'peedy',
  'rocky',
  'rover',
] as const;

type ClippyjsAgentId = (typeof CLIPPYJS_AGENT_IDS)[number];
type CustomAgentId = keyof typeof CUSTOM_BUDDY_AGENTS;

/**
 * RTFM-EV's own buddies (`own/`): 3D characters built from code, not sprite
 * sheets. Their chunk (with three.js) is only downloaded when one is picked.
 */
export type OwnAgentId = EvCharacterId;

/** A buddy somebody made in the character editor; the part after the colon is its id on the server. */
export type MadeAgentId = `made:${string}`;

export type BuddyAgentId = ClippyjsAgentId | CustomAgentId | OwnAgentId | MadeAgentId;

const MADE_ID = /^made:[0-9a-f]{32}$/;

export function isMadeBuddy(id: unknown): id is MadeAgentId {
  return typeof id === 'string' && MADE_ID.test(id);
}

export function madeAgentId(serverId: string): MadeAgentId {
  return `made:${serverId}`;
}

/** Buddies converted from `.acs` files (see `customAgents.ts`), keyed by id. */
const CUSTOM_AGENTS: Record<string, CustomBuddyAgent> = CUSTOM_BUDDY_AGENTS;

/** RTFM-EV's own buddies, for a picker that lists them first. */
export const OWN_BUDDY_IDS: readonly OwnAgentId[] = EV_CHARACTER_IDS;

/**
 * The sprite-sheet buddies. The own ones are in `OWN_BUDDY_IDS` and made ones
 * come from the server: they are not sprite sheets, and code that steps
 * through this list reads sprite data.
 */
export const BUDDY_AGENT_IDS: readonly BuddyAgentId[] = [
  ...CLIPPYJS_AGENT_IDS,
  ...(Object.keys(CUSTOM_AGENTS) as CustomAgentId[]),
];

/** Character names are proper nouns, identical in every UI language. */
const CLIPPYJS_AGENT_NAMES: Record<ClippyjsAgentId, string> = {
  clippy: 'Clippy',
  merlin: 'Merlin',
  bonzi: 'Bonzi',
  f1: 'F1',
  genie: 'Genie',
  genius: 'Genius',
  links: 'Links',
  peedy: 'Peedy',
  rocky: 'Rocky',
  rover: 'Rover',
};

export const BUDDY_AGENT_NAMES = {
  ...EV_CHARACTER_NAMES,
  ...CLIPPYJS_AGENT_NAMES,
  ...Object.fromEntries(Object.entries(CUSTOM_AGENTS).map(([id, custom]) => [id, custom.name])),
} as Record<BuddyAgentId, string>;

type LibraryAgent = Awaited<ReturnType<typeof initAgent>>;

interface AgentModuleLoaders {
  agent: () => Promise<{ default: unknown }>;
  map: () => Promise<{ default: string }>;
  mouth?: () => Promise<{ default: string }>;
}

const AGENT_MODULES: Record<ClippyjsAgentId, () => Promise<{ default: AgentModuleLoaders }>> = {
  clippy: () => import('clippyjs/agents/clippy'),
  merlin: () => import('clippyjs/agents/merlin'),
  bonzi: () => import('clippyjs/agents/bonzi'),
  f1: () => import('clippyjs/agents/f1'),
  genie: () => import('clippyjs/agents/genie'),
  genius: () => import('clippyjs/agents/genius'),
  links: () => import('clippyjs/agents/links'),
  peedy: () => import('clippyjs/agents/peedy'),
  rocky: () => import('clippyjs/agents/rocky'),
  rover: () => import('clippyjs/agents/rover'),
};

export function isBuddyAgentId(value: unknown): value is BuddyAgentId {
  return (
    isMadeBuddy(value) ||
    isEvCharacterId(value) ||
    (typeof value === 'string' && (BUDDY_AGENT_IDS as readonly string[]).includes(value))
  );
}

/** How long the balloon lingers after the last word (library default: 2 s). */
const BALLOON_LINGER_MS = 6000;
/** Room between the buddy and its balloon, for the tail. */
const BALLOON_GAP_PX = 12;

/** Move a placed fixed element back inside the window (its top left wins). */
function keepInWindow(el: HTMLElement): void {
  const inside = (value: string, size: number, room: number) =>
    `${Math.max(SCREEN_EDGE_PX, Math.min(parseFloat(value), room - size - SCREEN_EDGE_PX))}px`;
  el.style.left = inside(el.style.left, el.offsetWidth, window.innerWidth);
  el.style.top = inside(el.style.top, el.offsetHeight, window.innerHeight);
}

/**
 * A player for a sprite sheet character. clippyjs supplies the elements on the
 * page, the balloon and dragging; its own animator and queue are left idle,
 * because an animation that never ends blocks them for good.
 */
function playerFor(
  id: string,
  agent: LibraryAgent,
  sheet: HTMLImageElement,
  mouthSheet: HTMLImageElement | null,
  look: BuddyLook
): BuddyPlayer {
  const el = agent._el;
  const data = agent._animator._data as SpriteData;
  // The library shows the sheet as a background, one element per layer.
  el.style.background = '';
  el.replaceChildren();
  const [width, height] = data.framesize;
  const mouths = mouthSheet ? data.mouths : undefined;
  const painter = new BuddyPainter(
    el,
    sheet,
    { width, height },
    restLayers(data),
    mouthSheet && mouths ? { image: mouthSheet, height: mouths.size[1] } : undefined,
    BUDDY_SCALE[look.size]
  );
  const figure = new SpriteFigure(
    data,
    sheet,
    (layers, cut, mouth) => painter.paint(layers, cut, mouth),
    painter.size,
    mouths
  );

  // Its own double-click plays a random animation through that queue.
  el.removeEventListener('dblclick', agent._dblClickHandle);
  // While the button is down the library keeps the buddy at the target of the
  // last drag, also when the buddy has been moved since.
  const settle = () => {
    // Before the library reads where the buddy is (this runs first: capture).
    player.still();
    const { left, top } = el.getBoundingClientRect();
    agent._targetX = left;
    agent._targetY = top;
  };
  el.addEventListener('mousedown', settle, { capture: true });

  const balloon = agent._balloon;
  balloon.CLOSE_BALLOON_DELAY = BALLOON_LINGER_MS;
  balloon._BALLOON_MARGIN = BALLOON_GAP_PX;
  // The look comes from themes.css, which the library's inline styles would beat.
  Object.assign(balloon._balloon.style, {
    background: '',
    color: '',
    border: '',
    borderRadius: '',
    padding: '',
  });
  Object.assign(balloon._content.style, { fontFamily: '', fontSize: '' });
  balloon._tip.remove();
  // Set from the start: the look hangs on it, and the balloon is measured first.
  balloon._balloon.dataset.side = 'top-left';
  balloon._positionTip = (side: string) => {
    balloon._balloon.dataset.side = side;
  };
  // When the balloon is out on every side the library leaves it at the last one.
  const placeBalloon = balloon.reposition;
  balloon.reposition = () => {
    placeBalloon.call(balloon);
    keepInWindow(balloon._balloon);
  };
  const player = new BuddyPlayer({
    el,
    balloon: {
      el: balloon._balloon,
      speak: (text, done) => balloon.speak(done, text, false),
      hide: () => balloon.hide(true),
    },
    figure,
    motion: look.motion,
    acting: actingFor(id, figure),
    reposition: () => agent.reposition(),
    dispose: () => {
      painter.dispose();
      agent.dispose();
    },
  });
  return player;
}

/** One of the three family members (not a made buddy). */
export function isEvOwnId(id: unknown): id is OwnAgentId {
  return isEvCharacterId(id);
}

/** Whether this buddy is one of RTFM-EV's own 3D characters, or one made from them. */
export function isOwnBuddy(id: BuddyAgentId): id is OwnAgentId | MadeAgentId {
  return isEvCharacterId(id) || isMadeBuddy(id);
}

/** The mouths of a character. One that cannot be loaded costs only the talking. */
async function loadMouths({ mouth }: AgentModuleLoaders): Promise<HTMLImageElement | null> {
  if (!mouth) return null;
  try {
    return await loadSheet((await mouth()).default);
  } catch {
    return null;
  }
}

/** The data and pictures of a sprite-sheet buddy. */
export interface SpriteBuddyAssets {
  data: SpriteData;
  sheet: HTMLImageElement;
  /** The patches of its mouth, for one that can talk. */
  mouthSheet: HTMLImageElement | null;
}

/**
 * The sprite-sheet buddies by id, as maps: a map only answers for the ids put
 * into it, where an object also answers for names every object has
 * (`constructor`, `toString`).
 */
const CUSTOM_SPRITES: ReadonlyMap<string, AgentModuleLoaders> = new Map(
  Object.entries(CUSTOM_AGENTS)
);
const LIBRARY_SPRITES: ReadonlyMap<string, () => Promise<{ default: AgentModuleLoaders }>> =
  new Map(Object.entries(AGENT_MODULES));

/**
 * The data and pictures of a sprite-sheet buddy, without putting it on the
 * page: for a host that draws it somewhere else (the Cockpit's cabin screen).
 * Null for a buddy that is not a sprite sheet, and for an id that names no
 * buddy at all: the id comes from stored settings and is never trusted to be
 * one.
 */
export async function loadSpriteBuddyAssets(id: BuddyAgentId): Promise<SpriteBuddyAssets | null> {
  if (isEvCharacterId(id) || isMadeBuddy(id)) return null;
  let loaders = CUSTOM_SPRITES.get(id);
  if (!loaders) {
    const load = LIBRARY_SPRITES.get(id);
    if (typeof load !== 'function') return null;
    loaders = (await load()).default;
  }
  if (typeof loaders.agent !== 'function' || typeof loaders.map !== 'function') return null;
  const [data, map] = await Promise.all([loaders.agent(), loaders.map()]);
  const [sheet, mouthSheet] = await Promise.all([loadSheet(map.default), loadMouths(loaders)]);
  return { data: data.default as SpriteData, sheet, mouthSheet };
}

/**
 * Load the character's data + sprite sheet and create it (hidden, appended to
 * body). `look` is for good: another size or motion means loading it again.
 */
export async function loadBuddyAgent(
  id: BuddyAgentId,
  look: BuddyLook = DEFAULT_BUDDY_LOOK
): Promise<BuddyPlayer> {
  if (isEvCharacterId(id)) {
    const { createOwnPlayer } = await import('./own/evFigure');
    return createOwnPlayer(id, look);
  }
  if (isMadeBuddy(id)) {
    const [{ createOwnPlayer }, { evCharacterOf }, { findMadeBuddy }] = await Promise.all([
      import('./own/evFigure'),
      import('./own/evEditor'),
      import('./own/madeBuddies'),
    ]);
    // A made buddy that is gone (deleted on another device) leaves the first of the family.
    const made = await findMadeBuddy(id.slice('made:'.length));
    return createOwnPlayer(made ? evCharacterOf(made.buddy) : 'elektrovodka', look);
  }
  const custom: AgentModuleLoaders | undefined = CUSTOM_AGENTS[id];
  const [{ initAgent: init }, loaders] = await Promise.all([
    import('clippyjs'),
    custom ?? AGENT_MODULES[id as ClippyjsAgentId]().then((module) => module.default),
  ]);
  const agent = await init({
    agent: loaders.agent,
    map: loaders.map,
    // Silent: an empty sound map means the animator never creates <audio>.
    sound: async () => ({ default: {} }),
  });
  try {
    const [sheet, mouthSheet] = await Promise.all([
      loadSheet(agent._animator._mapUrl),
      loadMouths(loaders),
    ]);
    return playerFor(id, agent, sheet, mouthSheet, look);
  } catch (error) {
    agent.dispose();
    throw error;
  }
}
