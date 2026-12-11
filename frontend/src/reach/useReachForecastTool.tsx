// MapView's side of the Reach forecast tool, kept small: on/off (mutually
// exclusive with Line of sight, both take over map clicks), the map button,
// node clicks forwarded to the tool, and the lazily loaded panel. The tool
// itself (ReachForecastTool) only loads when it is first switched on.

import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { Radar } from 'lucide-react';
import type { Map as MlMap } from 'maplibre-gl';
import { useT } from '../i18n';
import type { MapToolToggle } from '../map/controls/MapControls';
import type { Contact, RadioConfig } from '../types';
import { getEffectiveLocation } from '../utils/pathUtils';
import type { ReachNode } from './ReachForecastTool';
import { reachInputsFromAddress } from './shareParams';
import { defaultInputs, type ReachInputs, type ReachSite } from './studies';

const ReachForecastTool = lazy(() => import('./ReachForecastTool'));

export interface UseReachForecastToolOptions {
  mapRef: RefObject<MlMap | null>;
  config: RadioConfig | null | undefined;
  contacts: Contact[];
  signalColors: { bad: string; mid: string; good: string };
  lineOfSightOn: boolean;
  setLineOfSight: (on: boolean) => void;
  /** The map has loaded: a share link in the address opens the tool then. */
  mapReady?: boolean;
}

function nodeName(c: Contact): string {
  return c.nickname?.trim() || c.name || c.public_key.slice(0, 12);
}

export function useReachForecastTool(opts: UseReachForecastToolOptions) {
  const t = useT();
  const { lineOfSightOn, setLineOfSight } = opts;
  const [on, setOn] = useState(false);
  // Line of sight switched on (its button or a node popup): this tool goes off.
  const [prevLos, setPrevLos] = useState(lineOfSightOn);
  if (prevLos !== lineOfSightOn) {
    setPrevLos(lineOfSightOn);
    if (lineOfSightOn && on) setOn(false);
  }
  const pickRef = useRef<((site: ReachSite) => void) | null>(null);
  // Inputs to open with: a share link (`reach=` in the address, read once on
  // mount; the map drops the key from the address afterwards) or a node's
  // "Reach forecast from here".
  const [initial, setInitial] = useState<ReachInputs | null>(() => {
    try {
      return reachInputsFromAddress();
    } catch {
      return null;
    }
  });
  const [linkPending, setLinkPending] = useState(initial !== null);
  const { mapReady } = opts;
  useEffect(() => {
    if (!linkPending || !mapReady) return;
    setLinkPending(false);
    setLineOfSight(false);
    setOn(true);
  }, [linkPending, mapReady, setLineOfSight]);

  const toggle: MapToolToggle = useMemo(
    () => ({
      id: 'reach-forecast',
      label: t('reach_title'),
      icon: <Radar size={20} aria-hidden />,
      active: on,
      onClick: () => {
        if (!on) setLineOfSight(false);
        setOn(!on);
      },
    }),
    [on, t, setLineOfSight]
  );

  /** Open the tool with this site (a node popup's "Reach forecast from here"). */
  const openAt = useCallback(
    (site: ReachSite) => {
      if (on && pickRef.current) {
        pickRef.current(site);
        return;
      }
      setInitial({ ...defaultInputs(opts.config), site });
      setLineOfSight(false);
      setOn(true);
    },
    [on, opts.config, setLineOfSight]
  );

  /** A node click while the tool is on: that node becomes the site. Returns false when off. */
  const pickContact = useCallback(
    (contact: Contact | undefined): boolean => {
      if (!on) return false;
      const loc = contact ? getEffectiveLocation(contact) : null;
      if (contact && loc) pickRef.current?.({ ...loc, label: nodeName(contact) });
      return true;
    },
    [on]
  );

  const nodes: ReachNode[] = useMemo(() => {
    if (!on) return [];
    const out: ReachNode[] = [];
    for (const c of opts.contacts) {
      const loc = getEffectiveLocation(c);
      if (loc) out.push({ id: c.public_key, name: nodeName(c), lat: loc.lat, lon: loc.lon });
    }
    return out;
  }, [on, opts.contacts]);

  const panel = on ? (
    <Suspense fallback={null}>
      <ReachForecastTool
        mapRef={opts.mapRef}
        config={opts.config}
        nodes={nodes}
        signalColors={opts.signalColors}
        pickRef={pickRef}
        initialInputs={initial}
        onClose={() => {
          setOn(false);
          setInitial(null);
        }}
      />
    </Suspense>
  ) : null;

  return { on, toggle, pickContact, openAt, panel };
}
