import { useEffect, useMemo, useRef, useState } from 'react';

import { isMadeBuddy, loadSpriteBuddyAssets } from '../buddy/agents';
import { BUDDY_PREFS_CHANGE_EVENT, getBuddyAgent } from '../buddy/buddyPrefs';
import { EV_CHARACTERS, isEvCharacterId, type EvCharacter } from '../buddy/own/evCharacters';
import { evCharacterOf } from '../buddy/own/evEditor';
import { findMadeBuddy } from '../buddy/own/madeBuddies';
import { useT } from '../i18n';
import { computeGuessedLocations } from '../map/guessedLocations';
import { latestAdvertHops } from '../map/hopFilter';
import { useAdvertPathSummaries } from '../map/useAdvertPathSummaries';
import { useOpenDistressAlarms } from '../stores/distressStore';
import { prefersReducedMotion } from '../utils/a11y';
import { watchAccessibility } from '../utils/accessibility';
import { THEME_CHANGE_EVENT } from '../utils/theme';
import { AppCockpitSource } from './appSource';
import {
  chatContextOf,
  chatCountsOf,
  ownPositionOf,
  radioStateOf,
  scopeNodesOf,
  type CockpitAppData,
} from './cockpitAppData';
import { CockpitRuntime, type CockpitContext } from './cockpitRuntime';
import { useCockpitPrefs } from './cockpitSettings';
import { boundText, CHAT_NAME_MAX } from './data/chatModel';
import type { LatLon } from './data/scopeModel';
import type { LabelFn } from './instruments/types';
import { SpriteCabin } from './pilot/spriteCabin';
import { useActiveCockpit } from './setup/activeCockpit';
import { readThemePalette } from './setup/themePalette';
import type { PilotKind } from './scene/cockpitScene';

/**
 * The cockpit on screen: one canvas and the runtime that draws on it. This
 * file and everything it imports is the cockpit's own chunk; nothing of it is
 * loaded until the Cockpit page opens or the screensaver starts. Mounting it
 * takes the scene's one WebGL context and unmounting gives it back.
 */

export interface CockpitStageProps {
  data: CockpitAppData;
  /** The WebGL context was lost and the scene cannot go on. */
  onLost?: () => void;
  /** The editor is open: every slot shows, also an empty one. */
  editing?: boolean;
}

function readFont(): string {
  const mono = getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim();
  return mono || "ui-monospace, 'Cascadia Mono', Consolas, monospace";
}

/** The character of an own buddy: one of the family, or one the user made. */
async function ownCharacterOf(id: string): Promise<EvCharacter> {
  if (isEvCharacterId(id)) return EV_CHARACTERS[id];
  const made = await findMadeBuddy(id.slice('made:'.length));
  // A made buddy that is gone (deleted on another device) leaves the first of the family.
  return made ? evCharacterOf(made.buddy) : EV_CHARACTERS.elektrovodka;
}

export default function CockpitStage({ data, onLost, editing = false }: CockpitStageProps) {
  const t = useT();
  const prefs = useCockpitPrefs();
  const hostRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<CockpitRuntime | null>(null);
  const sourceRef = useRef<AppCockpitSource | null>(null);
  const cabinRef = useRef<SpriteCabin | null>(null);
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const [ready, setReady] = useState(0);
  const sceneLabelRef = useRef('');
  sceneLabelRef.current = t('cockpit_scene_label');
  const onLostRef = useRef(onLost);
  onLostRef.current = onLost;

  const label = useMemo<LabelFn>(() => (key, vars) => t(key, vars), [t]);
  const labelRef = useRef(label);
  labelRef.current = label;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  // The cockpit the user set up, and whether the editor is open on it.
  const cockpit = useActiveCockpit()?.cockpit ?? null;
  const cockpitRef = useRef(cockpit);
  cockpitRef.current = cockpit;
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(query.matches);
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  // The runtime: made once per quality level (the level decides buffer sizes).
  const { quality } = prefs;
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // A canvas of its own for every runtime: a canvas whose WebGL context was
    // given back cannot be given a new one.
    const canvas = document.createElement('canvas');
    canvas.className = 'block h-full w-full';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', sceneLabelRef.current);
    canvas.dataset.testid = 'cockpit-canvas';
    host.append(canvas);
    const source = new AppCockpitSource();
    sourceRef.current = source;
    let runtime: CockpitRuntime;
    try {
      runtime = new CockpitRuntime({
        canvas,
        source,
        prefs: prefsRef.current,
        reducedMotion: reducedRef.current,
        palette: readThemePalette(),
        cockpit: cockpitRef.current,
        font: readFont(),
        label: (key, vars) => labelRef.current(key, vars),
        pilot: { type: 'none' },
        cabin: () => cabinRef.current?.picture() ?? null,
        onLost: () => onLostRef.current?.(),
        onNews: () => cabinRef.current?.attention(),
      });
    } catch {
      // No WebGL context to be had.
      source.close();
      sourceRef.current = null;
      canvas.remove();
      onLostRef.current?.();
      return;
    }
    runtimeRef.current = runtime;
    const fit = () => {
      const { width, height } = host.getBoundingClientRect();
      runtime.resize(width, height, window.devicePixelRatio || 1);
    };
    fit();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    observer?.observe(host);
    window.addEventListener('resize', fit);

    // The theme or the colourblind mode changed: new colours, same scene.
    const repaint = () => runtime.setPalette(readThemePalette(), readFont());
    window.addEventListener(THEME_CHANGE_EVENT, repaint);
    const stopAccessibility = watchAccessibility(repaint);

    // A mention or a direct message: the buddy on the cabin screen reacts too.
    const stopAttention = source.onEvent((event) => {
      if (event.type === 'mention' || event.type === 'direct') cabinRef.current?.attention();
    });

    let cancelled = false;
    const seatPilot = async () => {
      const id = getBuddyAgent();
      cabinRef.current?.dispose();
      cabinRef.current = null;
      let pilot: PilotKind = { type: 'none' };
      try {
        if (id === null) {
          pilot = { type: 'none' };
        } else if (isEvCharacterId(id) || isMadeBuddy(id)) {
          pilot = { type: 'own', character: await ownCharacterOf(id) };
        } else {
          const assets = await loadSpriteBuddyAssets(id);
          if (assets && !cancelled) {
            cabinRef.current = new SpriteCabin(assets, reducedRef.current);
            pilot = { type: 'screen' };
          }
        }
      } catch {
        // A buddy that cannot be loaded leaves the seat empty.
        pilot = { type: 'none' };
      }
      if (!cancelled) runtime.setPilot(pilot);
    };
    void seatPilot();
    const onBuddy = () => void seatPilot();
    window.addEventListener(BUDDY_PREFS_CHANGE_EVENT, onBuddy);

    runtime.start();
    setReady((n) => n + 1);
    return () => {
      cancelled = true;
      observer?.disconnect();
      window.removeEventListener('resize', fit);
      window.removeEventListener(THEME_CHANGE_EVENT, repaint);
      window.removeEventListener(BUDDY_PREFS_CHANGE_EVENT, onBuddy);
      stopAccessibility();
      stopAttention();
      cabinRef.current?.dispose();
      cabinRef.current = null;
      runtimeRef.current = null;
      sourceRef.current = null;
      runtime.dispose();
      source.close();
      canvas.remove();
    };
  }, [quality]);

  useEffect(() => {
    runtimeRef.current?.setPrefs(prefs, reducedMotion);
  }, [prefs, reducedMotion, ready]);

  useEffect(() => {
    runtimeRef.current?.setLabel(label);
  }, [label, ready]);
  useEffect(() => {
    runtimeRef.current?.setCockpit(cockpit);
  }, [cockpit, ready]);
  useEffect(() => {
    runtimeRef.current?.setEditing(editing);
  }, [editing, ready]);

  // Hop counts and guessed positions come from the advert paths the map also uses.
  const summaries = useAdvertPathSummaries(true);
  const { contacts, config, health } = data;
  const own = useMemo(() => ownPositionOf(config), [config]);
  const ownKey = config?.public_key?.toLowerCase() ?? null;
  const nodes = useMemo(() => scopeNodesOf(contacts), [contacts]);
  const hops = useMemo(() => latestAdvertHops(summaries ?? []), [summaries]);
  const guessed = useMemo(() => {
    const out = new Map<string, LatLon>();
    if (!summaries) return out;
    const self =
      own && ownKey ? { public_key: ownKey, lat: own.lat, lon: own.lon, isSelf: true } : null;
    for (const guess of computeGuessedLocations(contacts, summaries, Date.now() / 1000, { self })) {
      out.set(guess.public_key.toLowerCase(), { lat: guess.lat, lon: guess.lon });
    }
    return out;
  }, [contacts, summaries, own, ownKey]);
  const chat = useMemo(
    () => chatContextOf(data),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the fields chatContextOf reads
    [
      data.channels,
      data.contacts,
      data.blockedKeys,
      data.blockedNames,
      data.activeConversation,
      data.config,
    ]
  );
  const counts = useMemo(
    () => chatCountsOf(data),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the fields chatCountsOf reads
    [
      data.channels,
      data.contacts,
      data.unreadCounts,
      data.mentions,
      data.blockedKeys,
      data.blockedNames,
    ]
  );

  // When the connection to the radio was seen to go.
  const lostAtRef = useRef<number | null>(null);
  const connected = health ? health.radio_connected : true;
  if (connected) lostAtRef.current = null;
  else if (lostAtRef.current === null) lostAtRef.current = Date.now() / 1000;

  useEffect(() => {
    const push = () => {
      const context: CockpitContext = {
        nodes,
        own,
        ownKey,
        hops,
        guessed,
        radio: radioStateOf(health, lostAtRef.current, Date.now() / 1000),
        chat,
        counts,
      };
      runtimeRef.current?.setContext(context);
    };
    push();
    // While the radio is gone, "for 3 min" keeps counting.
    if (connected) return;
    const timer = window.setInterval(push, 5000);
    return () => window.clearInterval(timer);
  }, [nodes, own, ownKey, hops, guessed, health, chat, counts, connected, ready]);

  // A distress call nobody acknowledged yet: a steady alert.
  const alarms = useOpenDistressAlarms();
  const distressName = alarms.length > 0 ? boundText(alarms[0].sender_name, CHAT_NAME_MAX) : null;
  const hasDistress = alarms.length > 0;
  useEffect(() => {
    sourceRef.current?.emit({
      type: 'distress',
      distress: hasDistress ? { sender: distressName ?? '' } : null,
    });
  }, [hasDistress, distressName, ready]);

  return <div ref={hostRef} className="absolute inset-0 overflow-hidden" />;
}
