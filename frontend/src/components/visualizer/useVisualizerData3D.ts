import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  forceCenter,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  forceZ,
  type ForceLink3D,
  type Simulation3D,
} from 'd3-force-3d';

import type { PacketNetworkNode } from '../../networkGraph/packetNetworkGraph';
import { useSoftResolutions } from '../../hooks/useSoftResolutions';
import {
  buildPacketNetworkContext,
  clearPacketNetworkState,
  createPacketNetworkState,
  ensureSelfNode,
  ingestPacketIntoPacketNetwork,
  projectCanonicalPath,
  projectPacketNetwork,
  prunePacketNetworkState,
  snapshotNeighborIds,
} from '../../networkGraph/packetNetworkGraph';
import {
  CONTACT_TYPE_CLIENT,
  type Contact,
  type ContactAdvertPathSummary,
  type RadioConfig,
  type RawPacket,
} from '../../types';
import { getRawPacketObservationKey } from '../../utils/rawPacketIdentity';
import {
  buildLinkKey,
  dedupeConsecutive,
  generatePacketKey,
  type PacketLabel,
  type Particle,
  PARTICLE_COLOR_MAP,
  PARTICLE_SPEED,
  type PendingPacket,
} from '../../utils/visualizerUtils';
import { normalizePacketTimestampMs, type GraphLink, type GraphNode } from './shared';
import type { ShownMesh } from './meshNodes';
import { NO_LINKS, type Flood, type Moment } from './playback';
import { loadPlaces, savePlaces } from './placesMemory';
import {
  handheldsOnOneRelay,
  placeToPoint,
  planRings,
  type Ring,
  type RingLink,
  type RingMemory,
} from './ringLayout';
import type { StoredGraph } from './storedMesh';

export interface UseVisualizerData3DOptions {
  packets: RawPacket[];
  /** The mesh of a stored period; null draws the packets of this page (Live). */
  stored: StoredGraph | null;
  contacts: Contact[];
  config: RadioConfig | null;
  repeaterAdvertPaths: ContactAdvertPathSummary[];
  showAmbiguousPaths: boolean;
  showAmbiguousNodes: boolean;
  useAdvertPathHints: boolean;
  collapseLikelyKnownSiblingRepeaters: boolean;
  splitAmbiguousByTraffic: boolean;
  chargeStrength: number;
  letEmDrift: boolean;
  particleSpeedMultiplier: number;
  observationWindowSec: number;
  pruneStaleNodes: boolean;
  pruneStaleMinutes: number;
  /** false: every node in one plane. */
  threeD: boolean;
  /** Every node on the ring of its number of hops, in place of the force layout. */
  rings: boolean;
  /** Leave out the handhelds that hang on one relay, except on the relays in `openRelays`. */
  foldHandhelds: boolean;
  openRelays: ReadonlySet<string>;
  /** No drift, no dots travelling along links; a link that carried a packet lights up. */
  reducedMotion: boolean;
}

export interface VisualizerData3D {
  nodes: Map<string, GraphNode>;
  links: Map<string, GraphLink>;
  canonicalNodes: Map<string, PacketNetworkNode>;
  canonicalNeighborIds: Map<string, string[]>;
  renderedNodeIds: Set<string>;
  particles: Particle[];
  /** Link key to the time (ms) until which it is lit. Used with reduced motion only. */
  litLinks: Map<string, number>;
  /** Start of what is drawn: the first packet seen on this page, or the last clear. */
  heardSinceMs: number | null;
  /** The rings of the layout; empty with the force layout. */
  rings: Ring[];
  /** Relay to the handhelds that only hang on it and are not drawn. */
  folded: Map<string, string[]>;
  /** What the page shows, with the folded companions still in it. */
  shown: ShownMesh;
  /** Forget where the nodes on the rings are, and arrange them again. */
  arrangeAgain: () => void;
  /** Is the layout still moving nodes? */
  isMoving: () => boolean;
  /** Playback only: draw the links as they were at one moment. `jumped`: not the next one,
   *  so the dots that are on their way go. */
  showMoment: (links: Moment, jumped: boolean) => void;
  /** Counts the moments shown, and the last one that was drawn. */
  moment: { version: number; drawn: number };
  /** Playback only: send a dot along the links of each. Nothing with reduced motion. */
  playFloods: (floods: Flood[]) => void;
  stats: { processed: number; animated: number; nodes: number; links: number };
  expandContract: () => void;
  clearAndReset: () => void;
}

/** A stored mesh has its own, with counts (`StoredGraph.neighbors`). */
const NO_NEIGHBORS = new Map<string, string[]>();

const NO_RINGS: Ring[] = [];

/** The places on the rings are written to the browser this long after the last change. */
const SAVE_PLACES_MS = 2000;

/** How long a link stays lit after a packet, with reduced motion. */
const LIT_MS = 1500;

/** Above this many dots at once a fast playback leaves the rest out. */
const MAX_PLAYED_DOTS = 1200;

/** What "Clear & reset" leaves out from then on. */
interface Cleared {
  keys: Set<string>;
  /** Newest packet time at the click, by the server's clock like every packet time. */
  newest: number;
}

const QUIET = { widthStep: 0, ageStep: 2, quiet: true } as const;
const lookAt = (links: Moment, key: string): GraphLink['stored'] => {
  const look = links.get(key);
  return look ? { ...look, quiet: false } : QUIET;
};

const endId = (end: string | GraphNode) => (typeof end === 'string' ? end : end.id);
const toRingLink = ({ source, target, count, isGuess }: GraphLink): RingLink => ({
  a: endId(source),
  b: endId(target),
  count,
  isGuess,
});

function buildInitialRenderNode(node: PacketNetworkNode, threeD: boolean): GraphNode {
  if (node.id === 'self') {
    return {
      ...node,
      x: 0,
      y: 0,
      z: 0,
      fx: 0,
      fy: 0,
      fz: 0,
      vx: 0,
      vy: 0,
      vz: 0,
    };
  }

  const theta = Math.random() * Math.PI * 2;
  const phi = threeD ? Math.acos(2 * Math.random() - 1) : Math.PI / 2;
  const r = 80 + Math.random() * 100;
  return {
    ...node,
    x: r * Math.sin(phi) * Math.cos(theta),
    y: r * Math.sin(phi) * Math.sin(theta),
    z: threeD ? r * Math.cos(phi) : 0,
  };
}

export function useVisualizerData3D({
  packets,
  stored,
  contacts,
  config,
  repeaterAdvertPaths,
  showAmbiguousPaths,
  showAmbiguousNodes,
  useAdvertPathHints,
  collapseLikelyKnownSiblingRepeaters,
  splitAmbiguousByTraffic,
  chargeStrength,
  letEmDrift,
  particleSpeedMultiplier,
  observationWindowSec,
  pruneStaleNodes,
  pruneStaleMinutes,
  threeD,
  rings,
  foldHandhelds,
  openRelays,
  reducedMotion,
}: UseVisualizerData3DOptions): VisualizerData3D {
  const networkStateRef = useRef(createPacketNetworkState(config?.name || 'Me'));
  const nodesRef = useRef<Map<string, GraphNode>>(new Map());
  const linksRef = useRef<Map<string, GraphLink>>(new Map());
  const particlesRef = useRef<Particle[]>([]);
  const simulationRef = useRef<Simulation3D<GraphNode, GraphLink> | null>(null);
  const processedRef = useRef<Set<string>>(new Set());
  const pendingRef = useRef<Map<string, PendingPacket>>(new Map());
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const speedMultiplierRef = useRef(particleSpeedMultiplier);
  const observationWindowRef = useRef(observationWindowSec * 1000);
  const stretchRafRef = useRef<number | null>(null);
  const litLinksRef = useRef<Map<string, number>>(new Map());
  const clearedRef = useRef<Cleared | null>(null);
  // Everything before this has been taken out of the graph. A wider window does
  // not bring it back, so the graph starts here.
  const prunedToRef = useRef(0);
  const packetsRef = useRef(packets);
  const threeDRef = useRef(threeD);
  const ringsRef = useRef(rings);
  const ownKeyRef = useRef<string | undefined>(undefined);
  const reducedMotionRef = useRef(reducedMotion);
  const storedRef = useRef(stored);
  const momentLinksRef = useRef<Moment>(NO_LINKS);
  const momentRef = useRef({ version: 0, drawn: 0 });
  const placesRef = useRef<RingMemory | undefined>(undefined);
  const savePlacesRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drawnRingsRef = useRef<Ring[]>(NO_RINGS);
  const foldedRef = useRef<Map<string, string[]>>(new Map());
  const shownRef = useRef<ShownMesh>({ nodes: [], links: [] });
  const [heardSinceMs, setHeardSinceMs] = useState<number | null>(null);
  const [stats, setStats] = useState({ processed: 0, animated: 0, nodes: 0, links: 0 });
  const [, setProjectionVersion] = useState(0);

  const softLinks = useSoftResolutions();

  const packetNetworkContext = useMemo(
    () =>
      buildPacketNetworkContext({
        contacts,
        config,
        repeaterAdvertPaths,
        softLinks,
        splitAmbiguousByTraffic,
        useAdvertPathHints,
      }),
    [contacts, config, repeaterAdvertPaths, softLinks, splitAmbiguousByTraffic, useAdvertPathHints]
  );

  useEffect(() => {
    speedMultiplierRef.current = particleSpeedMultiplier;
  }, [particleSpeedMultiplier]);

  useEffect(() => {
    packetsRef.current = packets;
  }, [packets]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
    if (reducedMotion) particlesRef.current.length = 0;
  }, [reducedMotion]);

  useEffect(() => {
    observationWindowRef.current = observationWindowSec * 1000;
  }, [observationWindowSec]);

  useEffect(() => {
    const sim = forceSimulation<GraphNode, GraphLink>([])
      .numDimensions(threeDRef.current ? 3 : 2)
      .force(
        'link',
        forceLink<GraphNode, GraphLink>([])
          .id((d) => d.id)
          .distance(120)
          .strength(0.3)
      )
      .force(
        'charge',
        forceManyBody<GraphNode>()
          .strength((d) => (d.id === 'self' ? -1200 : -200))
          .distanceMax(800)
      )
      .force('center', forceCenter(0, 0, 0))
      .force(
        'selfX',
        forceX<GraphNode>(0).strength((d) => (d.id === 'self' ? 0.1 : 0))
      )
      .force(
        'selfY',
        forceY<GraphNode>(0).strength((d) => (d.id === 'self' ? 0.1 : 0))
      )
      .force(
        'selfZ',
        forceZ<GraphNode>(0).strength((d) => (d.id === 'self' ? 0.1 : 0))
      )
      .alphaDecay(0.02)
      .velocityDecay(0.5)
      .alphaTarget(0.03);

    simulationRef.current = sim;
    return () => {
      sim.stop();
    };
  }, []);

  useEffect(() => {
    const sim = simulationRef.current;
    if (!sim) return;

    sim.force(
      'charge',
      forceManyBody<GraphNode>()
        .strength((d) => (d.id === 'self' ? chargeStrength * 6 : chargeStrength))
        .distanceMax(800)
    );
    sim.alpha(0.3).restart();
  }, [chargeStrength]);

  const ownKey = config?.public_key?.slice(0, 12).toLowerCase();
  useEffect(() => {
    ownKeyRef.current = ownKey;
    placesRef.current = ownKey ? loadPlaces(ownKey) : undefined;
    return () => {
      if (!savePlacesRef.current) return;
      clearTimeout(savePlacesRef.current);
      savePlacesRef.current = null;
      if (ownKey && placesRef.current) savePlaces(ownKey, placesRef.current);
    };
  }, [ownKey]);

  useEffect(() => {
    const sim = simulationRef.current;
    if (!sim) return;
    sim.alphaTarget(letEmDrift && !reducedMotion && !rings ? 0.05 : 0);
    sim.alpha(Math.max(sim.alpha(), 0.05)).restart();
  }, [letEmDrift, reducedMotion, rings]);

  useEffect(() => {
    const sim = simulationRef.current;
    if (!sim || threeDRef.current === threeD) return;
    threeDRef.current = threeD;
    for (const node of nodesRef.current.values()) {
      if (node.id === 'self') continue;
      node.z = threeD ? (Math.random() - 0.5) * 100 : 0;
      node.vz = 0;
    }
    sim.numDimensions(threeD ? 3 : 2);
    sim.alpha(0.5).restart();
  }, [threeD]);

  const syncSimulation = useCallback(() => {
    const sim = simulationRef.current;
    if (!sim) return;

    const nodes = Array.from(nodesRef.current.values());
    const links = Array.from(linksRef.current.values());
    const linkForce = sim.force('link') as ForceLink3D<GraphNode, GraphLink> | undefined;

    const own = ownKeyRef.current;
    if (ringsRef.current) {
      sim.nodes([]);
      linkForce?.links([]);
      sim.stop();
      const plan = planRings(nodes, links.map(toRingLink), placesRef.current);
      placesRef.current = plan;
      drawnRingsRef.current = plan.rings;
      for (const node of nodes) {
        Object.assign(node, placeToPoint(plan.places.get(node.id)!), { z: 0, vx: 0, vy: 0, vz: 0 });
      }
      if (own) {
        if (savePlacesRef.current) clearTimeout(savePlacesRef.current);
        savePlacesRef.current = setTimeout(() => {
          savePlacesRef.current = null;
          if (placesRef.current) savePlaces(own, placesRef.current);
        }, SAVE_PLACES_MS);
      }
    } else {
      sim.nodes(nodes);
      linkForce?.links(links);
      sim.alpha(0.15).restart();
    }

    setStats((prev) =>
      prev.nodes === nodes.length && prev.links === links.length
        ? prev
        : { ...prev, nodes: nodes.length, links: links.length }
    );
    setProjectionVersion((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (ringsRef.current === rings) return;
    ringsRef.current = rings;
    syncSimulation();
  }, [rings, syncSimulation]);

  const handhelds = useMemo(
    () =>
      new Set(
        contacts
          .filter((contact) => contact.type === CONTACT_TYPE_CLIENT)
          .map((contact) => contact.public_key.slice(0, 12).toLowerCase())
      ),
    [contacts]
  );

  const fold = useCallback(
    (nodes: PacketNetworkNode[], links: RingLink[]): Map<string, string> => {
      const hidden = new Map<string, string>();
      const folded = new Map<string, string[]>();
      if (foldHandhelds) {
        for (const [id, relay] of handheldsOnOneRelay(nodes, links)) {
          // What is not known to be a handheld may be anything, so it stays in sight.
          if (!handhelds.has(id) || openRelays.has(relay)) continue;
          hidden.set(id, relay);
          const list = folded.get(relay);
          if (list) list.push(id);
          else folded.set(relay, [id]);
        }
      }
      foldedRef.current = folded;
      shownRef.current = { nodes, links };
      return hidden;
    },
    [foldHandhelds, handhelds, openRelays]
  );

  const upsertRenderNode = useCallback(
    (node: PacketNetworkNode, existing?: GraphNode): GraphNode => {
      if (!existing) {
        return buildInitialRenderNode(node, threeDRef.current);
      }

      existing.name = node.name;
      existing.type = node.type;
      existing.isAmbiguous = node.isAmbiguous;
      existing.lastActivity = node.lastActivity;
      existing.lastActivityReason = node.lastActivityReason;
      existing.lastSeen = node.lastSeen;
      existing.probableIdentity = node.probableIdentity;
      existing.ambiguousNames = node.ambiguousNames;

      if (node.id === 'self') {
        existing.x = 0;
        existing.y = 0;
        existing.z = 0;
        existing.fx = 0;
        existing.fy = 0;
        existing.fz = 0;
        existing.vx = 0;
        existing.vy = 0;
        existing.vz = 0;
      }

      return existing;
    },
    []
  );

  // The stored mesh, drawn. New counts and ages go into the links that are there; the
  // layout only starts again when a node or a link came or went.
  const drawStored = useCallback(
    (graph: StoredGraph) => {
      const nodes = nodesRef.current;
      const links = linksRef.current;
      let changed = false;
      const hidden = fold(
        Array.from(graph.shown, (id) => graph.nodes.get(id)!),
        Array.from(graph.links.values(), (link) => ({
          ...link,
          a: link.sourceId,
          b: link.targetId,
        }))
      );
      const isDrawn = (link?: { sourceId: string; targetId: string }) =>
        !!link && !hidden.has(link.sourceId) && !hidden.has(link.targetId);
      for (const id of nodes.keys()) {
        if (!graph.shown.has(id) || hidden.has(id)) changed = nodes.delete(id);
      }
      for (const key of links.keys()) {
        if (!isDrawn(graph.links.get(key))) changed = links.delete(key);
      }
      for (const id of graph.shown) {
        if (hidden.has(id)) continue;
        const known = nodes.get(id);
        nodes.set(id, upsertRenderNode(graph.nodes.get(id)!, known));
        if (!known) changed = true;
      }
      for (const [key, link] of graph.links) {
        if (!isDrawn(link)) continue;
        const look = {
          lastActivity: link.lastSeen * 1000,
          hasDirectObservation: true,
          hasHiddenIntermediate: false,
          hiddenHopLabels: [],
          count: link.count,
          isGuess: link.isGuess,
          stored: graph.playback
            ? lookAt(momentLinksRef.current, key)
            : { widthStep: link.widthStep, ageStep: link.ageStep, quiet: false },
        };
        const known = links.get(key);
        if (known) {
          Object.assign(known, look);
          continue;
        }
        links.set(key, { source: link.sourceId, target: link.targetId, ...look });
        changed = true;
      }
      if (changed) syncSimulation();
      else setProjectionVersion((prev) => prev + 1);
    },
    [fold, syncSimulation, upsertRenderNode]
  );

  const rebuildRenderProjection = useCallback(() => {
    if (stored) {
      drawStored(stored);
      return;
    }
    const projection = projectPacketNetwork(networkStateRef.current, {
      showAmbiguousNodes,
      showAmbiguousPaths,
      collapseLikelyKnownSiblingRepeaters,
    });
    const previousNodes = nodesRef.current;
    const nextNodes = new Map<string, GraphNode>();
    const hidden = fold(
      [...projection.nodes.values()],
      Array.from(projection.links.values(), (link) => ({
        ...link,
        a: link.sourceId,
        b: link.targetId,
      }))
    );

    for (const [nodeId, node] of projection.nodes) {
      if (hidden.has(nodeId)) continue;
      nextNodes.set(nodeId, upsertRenderNode(node, previousNodes.get(nodeId)));
    }

    const nextLinks = new Map<string, GraphLink>();
    for (const [key, link] of projection.links) {
      if (hidden.has(link.sourceId) || hidden.has(link.targetId)) continue;
      nextLinks.set(key, {
        source: link.sourceId,
        target: link.targetId,
        lastActivity: link.lastActivity,
        hasDirectObservation: link.hasDirectObservation,
        hasHiddenIntermediate: link.hasHiddenIntermediate,
        hiddenHopLabels: [...link.hiddenHopLabels],
        count: link.count,
        isGuess: link.isGuess,
        stored: null,
      });
    }

    // On the rings only another node or link is a reason to look at the places again.
    const same =
      ringsRef.current &&
      nextNodes.size === previousNodes.size &&
      nextLinks.size === linksRef.current.size &&
      [...nextNodes.keys()].every((id) => previousNodes.has(id)) &&
      [...nextLinks].every(([key, { isGuess }]) => linksRef.current.get(key)?.isGuess === isGuess);
    nodesRef.current = nextNodes;
    linksRef.current = nextLinks;
    if (same) setProjectionVersion((prev) => prev + 1);
    else syncSimulation();
  }, [
    collapseLikelyKnownSiblingRepeaters,
    drawStored,
    fold,
    showAmbiguousNodes,
    showAmbiguousPaths,
    stored,
    syncSimulation,
    upsertRenderNode,
  ]);

  useEffect(() => {
    ensureSelfNode(networkStateRef.current, config?.name || 'Me');
    const selfNode = networkStateRef.current.nodes.get('self');
    if (selfNode) {
      nodesRef.current.set('self', upsertRenderNode(selfNode, nodesRef.current.get('self')));
    }
    syncSimulation();
  }, [config?.name, syncSimulation, upsertRenderNode]);

  useEffect(() => {
    prunedToRef.current = 0;
    processedRef.current.clear();
    clearPacketNetworkState(networkStateRef.current, { selfName: config?.name || 'Me' });
    nodesRef.current.clear();
    linksRef.current.clear();
    particlesRef.current = [];
    pendingRef.current.clear();
    timersRef.current.forEach((timer) => clearTimeout(timer));
    timersRef.current.clear();

    const selfNode = networkStateRef.current.nodes.get('self');
    if (selfNode) {
      nodesRef.current.set('self', upsertRenderNode(selfNode));
    }

    setStats({ processed: 0, animated: 0, nodes: selfNode ? 1 : 0, links: 0 });
    syncSimulation();
  }, [config?.name, splitAmbiguousByTraffic, syncSimulation, upsertRenderNode, useAdvertPathHints]);

  useEffect(() => {
    storedRef.current = stored;
    rebuildRenderProjection();
  }, [rebuildRenderProjection, stored]);

  // Dots of now and dots of then never share a picture.
  const playback = stored?.playback ?? false;
  useEffect(() => {
    particlesRef.current.length = 0;
    litLinksRef.current.clear();
    return () => {
      momentLinksRef.current = NO_LINKS;
    };
  }, [playback]);

  const travel = useCallback((hops: Flood['hops'], label: PacketLabel, sent?: Set<string>) => {
    if (hops.length === 0) return;
    // Over a stored mesh a packet only travels links that are drawn: which links
    // there are is up to the server.
    const drawn = (key: string) => !storedRef.current || linksRef.current.has(key);
    if (reducedMotionRef.current) {
      for (const [from, to] of hops) {
        const key = buildLinkKey(from, to);
        if (drawn(key)) litLinksRef.current.set(key, Date.now() + LIT_MS);
      }
      setProjectionVersion((prev) => prev + 1);
      return;
    }
    hops.forEach(([from, to], i) => {
      const linkKey = buildLinkKey(from, to);
      if (!drawn(linkKey) || sent?.has(linkKey)) return;
      sent?.add(linkKey);
      particlesRef.current.push({
        linkKey,
        progress: -i,
        speed: PARTICLE_SPEED * speedMultiplierRef.current,
        color: PARTICLE_COLOR_MAP[label],
        label,
        fromNodeId: from,
        toNodeId: to,
      });
    });
  }, []);

  const showMoment = useCallback((shown: Moment, jumped: boolean) => {
    if (jumped) particlesRef.current.length = 0;
    momentLinksRef.current = shown;
    momentRef.current.version++;
    for (const [key, link] of linksRef.current) link.stored = lookAt(shown, key);
  }, []);

  const playFloods = useCallback(
    (floods: Flood[]) => {
      if (reducedMotionRef.current) return;
      // Copies of one packet that share a link are one dot on it.
      const sent = new Map<number, Set<string>>();
      for (const { packet, hops, label } of floods) {
        if (particlesRef.current.length > MAX_PLAYED_DOTS) return;
        const links = sent.get(packet) ?? new Set();
        sent.set(packet, links);
        travel(hops, label, links);
      }
    },
    [travel]
  );

  const publishPacket = useCallback(
    (packetKey: string) => {
      const pending = pendingRef.current.get(packetKey);
      if (!pending) return;

      pendingRef.current.delete(packetKey);
      timersRef.current.delete(packetKey);

      if (document.hidden || storedRef.current?.playback) return;

      for (const path of pending.paths) {
        const nodes = dedupeConsecutive(path.nodes);
        travel(
          nodes.slice(1).map((to, i) => [nodes[i], to]),
          pending.label
        );
      }
    },
    [travel]
  );

  useEffect(() => {
    let newProcessed = 0;
    let newAnimated = 0;
    let needsProjectionRebuild = false;
    let firstMs = Infinity;
    const cleared = clearedRef.current;

    for (const packet of packets) {
      const observationKey = getRawPacketObservationKey(packet);
      if (processedRef.current.has(observationKey)) continue;
      if (cleared && (cleared.keys.has(observationKey) || packet.timestamp < cleared.newest)) {
        continue;
      }
      processedRef.current.add(observationKey);
      newProcessed++;
      firstMs = Math.min(firstMs, normalizePacketTimestampMs(packet.timestamp));

      if (processedRef.current.size > 1000) {
        processedRef.current = new Set(Array.from(processedRef.current).slice(-500));
      }

      const ingested = ingestPacketIntoPacketNetwork(
        networkStateRef.current,
        packetNetworkContext,
        packet
      );
      if (!ingested) continue;
      needsProjectionRebuild = true;

      // Over a stored mesh the path is taken as it is: projecting it goes through
      // every packet so far, and what it hides or joins is about Live.
      const projectedPath = storedRef.current
        ? { nodes: ingested.canonicalPath }
        : projectCanonicalPath(networkStateRef.current, ingested.canonicalPath, {
            showAmbiguousNodes,
            showAmbiguousPaths,
            collapseLikelyKnownSiblingRepeaters,
          });
      if (projectedPath.nodes.length < 2) continue;

      const packetKey = generatePacketKey(ingested.parsed, packet);
      const now = Date.now();
      const existing = pendingRef.current.get(packetKey);

      if (existing && now < existing.expiresAt) {
        existing.paths.push({
          nodes: projectedPath.nodes,
          snr: packet.snr ?? null,
          timestamp: now,
        });
      } else {
        const existingTimer = timersRef.current.get(packetKey);
        if (existingTimer) {
          clearTimeout(existingTimer);
        }
        const windowMs = observationWindowRef.current;
        pendingRef.current.set(packetKey, {
          key: packetKey,
          label: ingested.label,
          paths: [{ nodes: projectedPath.nodes, snr: packet.snr ?? null, timestamp: now }],
          firstSeen: now,
          expiresAt: now + windowMs,
        });
        timersRef.current.set(
          packetKey,
          setTimeout(() => publishPacket(packetKey), windowMs)
        );
      }

      if (pendingRef.current.size > 100) {
        const entries = Array.from(pendingRef.current.entries())
          .sort((a, b) => a[1].firstSeen - b[1].firstSeen)
          .slice(0, 50);
        for (const [key] of entries) {
          const timer = timersRef.current.get(key);
          if (timer) {
            clearTimeout(timer);
          }
          timersRef.current.delete(key);
          pendingRef.current.delete(key);
        }
      }

      newAnimated++;
    }

    // A stored mesh does not come from these packets, so it is not built again for them.
    if (needsProjectionRebuild && !storedRef.current) {
      rebuildRenderProjection();
    }
    if (newProcessed > 0) {
      if (!cleared) setHeardSinceMs((prev) => Math.min(prev ?? Infinity, firstMs));
      setStats((prev) => ({
        ...prev,
        processed: prev.processed + newProcessed,
        animated: prev.animated + newAnimated,
      }));
    }
  }, [
    packets,
    packetNetworkContext,
    publishPacket,
    collapseLikelyKnownSiblingRepeaters,
    rebuildRenderProjection,
    showAmbiguousNodes,
    showAmbiguousPaths,
  ]);

  const arrangeAgain = useCallback(() => {
    placesRef.current = undefined;
    syncSimulation();
  }, [syncSimulation]);

  const expandContract = useCallback(() => {
    const sim = simulationRef.current;
    if (!sim || ringsRef.current) return;

    if (stretchRafRef.current !== null) {
      cancelAnimationFrame(stretchRafRef.current);
      stretchRafRef.current = null;
    }

    const startChargeStrength = chargeStrength;
    const peakChargeStrength = -5000;
    const startLinkStrength = 0.3;
    const minLinkStrength = 0.02;
    const expandDuration = 1000;
    const holdDuration = 2000;
    const contractDuration = 1000;
    const startTime = performance.now();

    const animate = (now: number) => {
      const elapsed = now - startTime;
      let currentChargeStrength: number;
      let currentLinkStrength: number;

      if (elapsed < expandDuration) {
        const t = elapsed / expandDuration;
        currentChargeStrength =
          startChargeStrength + (peakChargeStrength - startChargeStrength) * t;
        currentLinkStrength = startLinkStrength + (minLinkStrength - startLinkStrength) * t;
      } else if (elapsed < expandDuration + holdDuration) {
        currentChargeStrength = peakChargeStrength;
        currentLinkStrength = minLinkStrength;
      } else if (elapsed < expandDuration + holdDuration + contractDuration) {
        const t = (elapsed - expandDuration - holdDuration) / contractDuration;
        currentChargeStrength = peakChargeStrength + (startChargeStrength - peakChargeStrength) * t;
        currentLinkStrength = minLinkStrength + (startLinkStrength - minLinkStrength) * t;
      } else {
        sim.force(
          'charge',
          forceManyBody<GraphNode>()
            .strength((d) => (d.id === 'self' ? startChargeStrength * 6 : startChargeStrength))
            .distanceMax(800)
        );
        sim.force(
          'link',
          forceLink<GraphNode, GraphLink>(Array.from(linksRef.current.values()))
            .id((d) => d.id)
            .distance(120)
            .strength(startLinkStrength)
        );
        sim.alpha(0.3).restart();
        stretchRafRef.current = null;
        return;
      }

      sim.force(
        'charge',
        forceManyBody<GraphNode>()
          .strength((d) => (d.id === 'self' ? currentChargeStrength * 6 : currentChargeStrength))
          .distanceMax(800)
      );
      sim.force(
        'link',
        forceLink<GraphNode, GraphLink>(Array.from(linksRef.current.values()))
          .id((d) => d.id)
          .distance(120)
          .strength(currentLinkStrength)
      );
      sim.alpha(0.5).restart();

      stretchRafRef.current = requestAnimationFrame(animate);
    };

    stretchRafRef.current = requestAnimationFrame(animate);
  }, [chargeStrength]);

  const clearAndReset = useCallback(() => {
    if (stretchRafRef.current !== null) {
      cancelAnimationFrame(stretchRafRef.current);
      stretchRafRef.current = null;
    }

    for (const timer of timersRef.current.values()) {
      clearTimeout(timer);
    }
    timersRef.current.clear();
    pendingRef.current.clear();
    processedRef.current.clear();
    particlesRef.current.length = 0;
    litLinksRef.current.clear();
    // The stored packets are still in the page's list. Without this the next
    // packet would bring them all back.
    clearedRef.current = {
      keys: new Set(packetsRef.current.map(getRawPacketObservationKey)),
      newest: packetsRef.current.reduce((max, packet) => Math.max(max, packet.timestamp), 0),
    };
    setHeardSinceMs(Date.now());
    clearPacketNetworkState(networkStateRef.current, { selfName: config?.name || 'Me' });

    linksRef.current.clear();
    nodesRef.current.clear();
    const selfNode = networkStateRef.current.nodes.get('self');
    if (selfNode) {
      nodesRef.current.set('self', upsertRenderNode(selfNode));
    }

    foldedRef.current = new Map();
    shownRef.current = { nodes: selfNode ? [selfNode] : [], links: [] };
    syncSimulation();

    setStats({ processed: 0, animated: 0, nodes: selfNode ? 1 : 0, links: 0 });
  }, [config?.name, syncSimulation, upsertRenderNode]);

  useEffect(() => {
    const stretchRaf = stretchRafRef;
    const timers = timersRef.current;
    const pending = pendingRef.current;
    return () => {
      if (stretchRaf.current !== null) {
        cancelAnimationFrame(stretchRaf.current);
      }
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
      pending.clear();
    };
  }, []);

  useEffect(() => {
    if (!pruneStaleNodes) return;

    const staleMs = pruneStaleMinutes * 60 * 1000;
    const pruneIntervalMs = 1000;

    const interval = setInterval(() => {
      const cutoff = Date.now() - staleMs;
      prunedToRef.current = Math.max(prunedToRef.current, cutoff);
      if (prunePacketNetworkState(networkStateRef.current, cutoff) && !storedRef.current) {
        rebuildRenderProjection();
      }
    }, pruneIntervalMs);

    return () => clearInterval(interval);
  }, [pruneStaleMinutes, pruneStaleNodes, rebuildRenderProjection]);

  const isMoving = useCallback(() => {
    const sim = simulationRef.current;
    return !ringsRef.current && !!sim && sim.alpha() >= sim.alphaMin();
  }, []);

  return {
    nodes: nodesRef.current,
    links: linksRef.current,
    canonicalNodes: stored ? stored.nodes : networkStateRef.current.nodes,
    canonicalNeighborIds: stored ? NO_NEIGHBORS : snapshotNeighborIds(networkStateRef.current),
    renderedNodeIds: new Set(nodesRef.current.keys()),
    particles: particlesRef.current,
    litLinks: litLinksRef.current,
    heardSinceMs: heardSinceMs === null ? null : Math.max(heardSinceMs, prunedToRef.current),
    rings: rings ? drawnRingsRef.current : NO_RINGS,
    folded: foldedRef.current,
    shown: shownRef.current,
    showMoment,
    moment: momentRef.current,
    playFloods,
    arrangeAgain,
    isMoving,
    stats,
    expandContract,
    clearAndReset,
  };
}
