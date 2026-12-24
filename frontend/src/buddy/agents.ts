import type { initAgent } from 'clippyjs';
import { actingFor } from './buddyActing';
import { SpriteFigure, type SpriteData } from './buddyFigure';
import { BuddyPlayer } from './buddyPlayer';
import { CUSTOM_BUDDY_AGENTS, type CustomBuddyAgent } from './customAgents';
import {
  EV_CHARACTER_IDS,
  EV_CHARACTERS,
  isEvCharacterId,
  type EvCharacterId,
} from './own/evCharacters';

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
  ...Object.fromEntries(EV_CHARACTER_IDS.map((id) => [id, EV_CHARACTERS[id].name])),
  ...CLIPPYJS_AGENT_NAMES,
  ...Object.fromEntries(Object.entries(CUSTOM_AGENTS).map(([id, custom]) => [id, custom.name])),
} as Record<BuddyAgentId, string>;

type LibraryAgent = Awaited<ReturnType<typeof initAgent>>;

interface AgentModuleLoaders {
  agent: () => Promise<{ default: unknown }>;
  map: () => Promise<{ default: string }>;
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

/**
 * A player for a sprite sheet character. clippyjs supplies the elements on the
 * page, the balloon and dragging; its own animator and queue are left idle,
 * because an animation that never ends blocks them for good.
 */
function playerFor(id: string, agent: LibraryAgent): BuddyPlayer {
  const el = agent._el;
  const { _data: data, _mapUrl: mapUrl, _overlays: overlays } = agent._animator;
  // An empty picture hides the buddy but keeps its box, which the balloon and
  // the menu are placed by.
  const figure = new SpriteFigure(data as SpriteData, mapUrl, (layers) => {
    el.style.visibility = layers.length > 0 ? '' : 'hidden';
    overlays.forEach((overlay, i) => {
      const layer = layers[i];
      if (layer) overlay.style.backgroundPosition = `${-layer[0]}px ${-layer[1]}px`;
      if (overlay !== el) overlay.style.display = layer ? 'block' : 'none';
    });
  });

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
  const player = new BuddyPlayer({
    el,
    balloon: {
      el: balloon._balloon,
      speak: (text, done) => balloon.speak(done, text, false),
      hide: () => balloon.hide(true),
    },
    figure,
    acting: actingFor(id, figure),
    reposition: () => agent.reposition(),
    dispose: () => agent.dispose(),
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

/** Load the character's data + sprite sheet and create it (hidden, appended to body). */
export async function loadBuddyAgent(id: BuddyAgentId): Promise<BuddyPlayer> {
  if (isEvCharacterId(id)) {
    const { createOwnPlayer } = await import('./own/evFigure');
    return createOwnPlayer(id);
  }
  if (isMadeBuddy(id)) {
    const [{ createOwnPlayer }, { evCharacterOf }, { findMadeBuddy }] = await Promise.all([
      import('./own/evFigure'),
      import('./own/evEditor'),
      import('./own/madeBuddies'),
    ]);
    // A made buddy that is gone (deleted on another device) leaves the first of the family.
    const made = await findMadeBuddy(id.slice('made:'.length));
    return createOwnPlayer(made ? evCharacterOf(made.buddy) : 'elektrovodka');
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
  return playerFor(id, agent);
}
