# PacketVisualizer3D Architecture

This document explains the architecture and design of the `PacketVisualizer3D` component, which renders a graph on rings of hops (or a force-directed one, flat or 3D) of mesh network packet traffic using Three.js and `d3-force-3d`.

## Overview

The visualizer displays:

- **Nodes**: Network participants (your radio, repeaters, companions, room servers, sensors, unknown), a shape and a colour per kind
- **Links**: Connections between nodes based on observed packet paths
- **Particles**: Animated colored dots traveling along links representing packets in transit

## Architecture

### Semantic Data Layer (`networkGraph/packetNetworkGraph.ts`)

The packet-network module owns the canonical mesh representation and the visibility-aware projection logic:

```
Packets → Parse → Canonical observations/adjacency → Projection by settings
```

**Key responsibilities:**

- Resolves packet source / repeater / destination nodes into a canonical path
- Maintains canonical node, link, observation, and neighbor state independent of UI toggles
- Applies ambiguous repeater heuristics and advert-path hints while building canonical data
- Projects canonical paths into rendered links, including dashed bridges over hidden ambiguous runs
- Exposes a reusable semantic surface for other consumers besides the 3D visualizer

### Visualizer Data Hook (`components/visualizer/useVisualizerData3D.ts`)

The hook manages render-specific state and animation timing on top of the shared packet-network data layer:

```
Canonical projection → Aggregate by key → Observation window → Publish → Animate
```

**Key responsibilities:**

- Adapts semantic packet-network nodes/links into `GraphNode` / `GraphLink` render objects
- Runs `d3-force-3d` simulation for 3D layout (`.numDimensions(3)`)
- Processes incoming packets with deduplication and feeds them into the semantic layer
- Aggregates packet repeats across multiple projected paths
- Manages particle queue and animation timing

**State:**

- `networkStateRef`: Canonical packet-network state (nodes, links, observations, neighbors)
- `nodesRef`: Map of node ID → GraphNode
- `linksRef`: Map of link key → GraphLink
- `particlesRef`: Array of active Particle objects
- `simulationRef`: d3-force-3d simulation instance
- `pendingRef`: Packets in observation window awaiting animation
- `timersRef`: Per-packet publish timers

### Rendering Layer (Three.js)

Scene creation, render-loop updates, raycasting hover, and click-to-pin interaction live in `components/visualizer/useVisualizer3DScene.ts`.

- `THREE.WebGLRenderer`, with the names in one layer of plain elements over it (`nameLayer.ts`)
- `OrbitControls` for camera interaction (orbit, pan, zoom)
- `NodeMarks` (`nodeMarks.ts`): all nodes in one `THREE.Points`, flat marks that face the camera, never below 4 px radius (8 for your radio). The shader works out the shape per pixel. A shader that does not compile only logs an error and draws nothing, and no unit test sees it: look at the page after a change. `active` and other GLSL ES 3.00 keywords cannot be names
- `LinkLines` (`linkLines.ts`) for links: three's wide lines (`LineSegments2`), one object per width, dash and drawing order, colour per link; buffers grow and are updated in place
- `THREE.Points` with vertex colors for particles (persistent geometry + circular sprite texture)
- `nodeAt()` for hover and click: the node right there, else the one whose name is there, else the nearest within 6 px (mouse) or 18 px (finger)
- `focusNode(id)` pins a node and fits it with its neighbours into the part of the picture the card leaves free. While a node is pinned the rest is mixed towards the background and only its own and its neighbours' names are written; hovering only lights a node up

### Shared Utilities

- `networkGraph/packetNetworkGraph.ts`
  - Canonical packet-network types and replay/projection logic
- `components/visualizer/shared.ts`
  - Graph-specific types: `GraphNode`, `GraphLink`
  - Shared rendering helpers: line shades, relative-time formatting, typed-array growth helpers
- `utils/visualizerUtils.ts`
  - Packet parsing, identity helpers, ambiguous repeater heuristics, constants shared across visualizer code

### UI Overlays

- `components/visualizer/VisualizerControls.tsx`
  - Contents of the Controls panel: settings, drift/orbit/stretch under Advanced, legends
- `components/visualizer/StoredMeshBar.tsx`
  - Over a stored period: the "Seen at least" slider and the legend of the lines
- `components/visualizer/PlaybackBar.tsx`
  - Under the graph while playing back: play, time bar, speed, how far back, events
- `components/visualizer/VisualizerTooltip.tsx`
  - Hovered/pinned node metadata and neighbor list
- `components/visualizer/NodeFinder.tsx`, `NodeLinks.tsx`
  - Search box over the graph (combobox), and the links in the node card to other pages; the routes come from `ConversationPane`
- `components/visualizer/NodeList.tsx`
  - The nodes as a sortable table. Rows come from `meshNodes()` (`meshNodes.ts`) over `shown`: the nodes and links before companions are folded

### Type Declarations (`types/d3-force-3d.d.ts`)

Minimal `.d.ts` file for `d3-force-3d` which has no bundled TypeScript types. Declares `SimulationNodeDatum3D` extending `SimulationNodeDatum` with `z`/`vz`/`fz` properties.

## Live and a Stored Period

`period` (`utils/visualizerSettings.ts`, default `live`) picks what is drawn. Live is the packet network of the packets this page has. The other periods draw the server's link log (`GET /api/links?since=`):

- `useStoredMesh` reads the whole period (`base`), again every 1 to 30 minutes, and after new packets at most every 5 seconds the links since the newest one in `base` (`tail`). The two never overlap in time, so `addTail` may add the counts up. The browser never counts a packet itself: the server decides which links it proves. Answers for an older period, or a `tail` older than the current `base`, are dropped.
- `buildStoredGraph` (`storedMesh.ts`, pure) applies "Seen at least" and `MAX_STORED_NODES` (400, the nodes with the most use; `leftOut` is said above the graph) and gives every link a width step, an age step and `isGuess`.
- Width steps follow the spread of the counts (50, 80 and 95 percent), rounded to plain numbers, so one very busy link does not flatten the rest. They come from `base` before the filter. Age steps are fixed per period (`STORED_PERIODS`).
- `useVisualizerData3D` gets it as `stored`. The packet network keeps running underneath, so Live is complete when chosen again, but over a stored period a packet only sends dots along links that are drawn, or lights them up with reduced motion. New counts update the lines in place; only a node or link that came or went restarts the layout.
- Settings that shape the packet network (ambiguous nodes, sibling collapse, pruning) and Clear & reset do nothing over a stored period and are hidden or disabled.
- LAN observer packets are never in it: the link log is our own radio's.

A guess is dashed, in Live too. There a link is a guess (`ProjectedPacketNetworkLink.isGuess`) unless a packet went between two nodes that were both known for sure.

## Playback

Off until the button is pressed; not a saved setting.

- `usePlaybackSource` asks for the span (`GET /api/links/playback`) and for every link of it (`GET /api/links?since=`). The links give one `buildStoredGraph` with `playback: true`: the nodes, their places, the folding, the list and what is a guess are those of the whole span and do not change while it plays.
- `usePlaybackClock` runs the clock of the Node Map (`map/packets/playbackController.ts` and `playbackStore.ts`, both unchanged) from a timer of 100 ms, or steps of 1 s with reduced motion. The time given to it only passes while the packets are there, so loading is not caught up. Only the bar reads the store, so the page does not render on every tick.
- `createFloodParts` (`playback.ts`) loads the copies in parts as long as the trail, one request at a time: the part of the clock first, then about 10 seconds of playing ahead. It keeps 16 parts.
- `stretchAt` says from when on the lines at a moment count: the trail, cut at the start and at the last gap. Inside a gap there is no picture; playing jumps to its end.
- `momentOf` gives width and age per link; `showMoment` writes them into the links that are there (`stored.quiet` is a link without a line) and raises `moment.version`, which makes the scene draw. No React and no layout is involved. `playFloods` sends the dots, up to about 1200 at once.
- New packets draw nothing over a playback.
- `PlaybackBar` has the slider, gaps and event marks. Marks follow the event mark settings under the graph name `mesh-playback`.

## Which Packets Prove a Link

`provesTravelledPath` (`networkGraph/packetNetworkGraph.ts`) decides it for the visualizer and the Node Map; its comment has the rule with the firmware functions behind it. In short: flooded packets, whose relays add their own code, and a node's own local advert (direct, empty path, no transport codes), which was heard from its sender. The path of a direct packet is the route still to come, and a trace carries its planned route. Those are not ingested at all.

A proven hop is not a proven identity: `resolveNode` takes a short code that fits exactly one contact as that contact, also when an unknown node has the same code. A companion does not relay, so a relay code that only fits a companion gives an ambiguous node with that companion as "Possible".

## Packet Processing Pipeline

### 1. Packet Arrival

When a new packet arrives from the WebSocket:

```typescript
packets.forEach((packet) => {
  const observationKey = getRawPacketObservationKey(packet);
  if (processedRef.current.has(observationKey)) return; // Skip duplicates
  processedRef.current.add(observationKey);

  const parsed = parsePacket(packet.data);
  const key = generatePacketKey(parsed, packet);
  // ...
});
```

### 2. Key Generation

Packets are grouped by a unique key to aggregate repeats:

| Packet Type    | Key Format                                             |
| -------------- | ------------------------------------------------------ |
| Advertisement  | `ad:{pubkey_prefix_12}`                                |
| Group Text     | `gt:{channel}:{sender}:{message_hash_or_data_hash}`    |
| Direct Message | `dm:{src_hash}:{dst_hash}:{message_hash_or_data_hash}` |
| Other          | `other:{message_hash_or_data_hash}`                    |

`parsePacket()` exposes decoder `messageHash` (path-insensitive). `generatePacketKey()` prefers that hash, falling back to a local data hash for malformed/unsupported packets.

### 3. Observation Window

Same packets arriving via different paths are aggregated:

```typescript
if (existing && now < existing.expiresAt) {
  // Append path to existing entry
  existing.paths.push({ nodes: path, snr: packet.snr, timestamp: now });
} else {
  // Create new pending entry with observation window
  pendingPacketsRef.current.set(key, {
    key,
    label,
    paths: [{ nodes: path, ... }],
    expiresAt: now + OBSERVATION_WINDOW_MS,
  });
}
```

### 4. Publishing & Animation

When the observation window expires, all paths animate simultaneously:

```typescript
function publishPacket(pending: PendingPacket) {
  // Ensure all nodes exist in graph
  // Create links between consecutive nodes
  // Queue particles for ALL paths at once

  for (const observedPath of pending.paths) {
    for (let i = 0; i < path.length - 1; i++) {
      // Spawn particle with negative initial progress for smooth flow
      particlesRef.current.push({
        progress: -(i * HOP_DELAY), // Stagger by hop index
        // ...
      });
    }
  }
}
```

**Key insight:** Particles start with negative progress. This creates smooth flow through multi-hop paths without pausing at intermediate nodes.

## Rings, Names and Folding

- `ringLayout.ts` (no React, no chance): `planRings(nodes, links, before?)` gives every node a hop, an angle and a radius. Hops: sure links first, then guesses, then through companions. A first plan (or one for a graph with twice the nodes, or mostly others) starts from the tree of shortest routes and sweeps over the rings towards the neighbours. With `before` nobody who stays on their ring moves; the others take the nearest free angle.
- `placesMemory.ts` keeps `RingMemory` in `localStorage` (`remoteterm-visualizer-places`), per radio. Without it other packet counts turned the picture by up to 170 degrees between visits.
- `placeNames.ts` (no DOM) decides which names have room, in the order given; `nameLayer.ts` measures and writes them. Ring captions take part, right after your own radio. What was written in the last picture goes before what was not (within a rank) and tries its own side first; without that memory names swap when a count changes and jump around their node while the graph turns.
- `steadyNames` (setting, Free and 3D only) uses `placeUnder` instead: every name under its node, the nearest on top.
- Folding is in `useVisualizerData3D` (`fold`): only contacts of type companion with one repeater as their only drawn neighbour. They leave `nodes` and `links`, and `folded` says where they went.
- With the rings on the simulation is empty and stopped, so `isMoving()` is false.
- `rings`, `foldHandhelds` and `openRelays` go into effects: pass the same object when nothing changed.

## D3 Force Simulation (Free and 3D)

The layout uses `d3-force-3d` with `.numDimensions(3)`:

| Force               | Purpose                                        |
| ------------------- | ---------------------------------------------- |
| `link`              | Pulls connected nodes together (distance: 120) |
| `charge`            | Repels nodes (self node 6x stronger, max: 800) |
| `center`            | Gently pulls graph toward origin (0, 0, 0)     |
| `selfX/selfY/selfZ` | Anchors self node near origin                  |

### Flat and 3D

Flat (the default, `threeD: false`) is the same scene with `numDimensions(2)`, every node at `z = 0`, seen straight from above; dragging pans. 3D gives the nodes depth and dragging turns.

### Continuous Drift

When "Let 'em drift" is enabled (off by default, and off with reduced motion), `alphaTarget(0.05)` keeps the simulation running indefinitely, allowing the graph to continuously reorganize.

### Expand/Contract ("Oooh Big Stretch!")

Temporarily increases repulsion to push nodes apart, then relaxes back. Useful for untangling dense graphs.

## Node Resolution

Nodes are resolved from various sources:

```typescript
function resolveNode(source, isRepeater, showAmbiguous): string | null {
  // source.type can be: 'pubkey', 'prefix', or 'name'
  // Use precomputed contact indexes (by 12-char prefix, by name, by shorter prefixes)
  // If found: use full 12-char prefix as node ID
  // If not found and showAmbiguous: create "?prefix" node
  // Otherwise: return null (path terminates)
}
```

### Ambiguous Nodes

When only a partial hop token is known (for example a 1-byte hop from an older radio), the node is marked ambiguous and shown with a `?` prefix and gray styling. Full 2-byte and 3-byte hop tokens are preserved as distinct identities and are not collapsed back to their first byte. However, if the node is identified as a repeater (via advert or path hop), it shows blue regardless of ambiguity.

### Advert-Path Identity Hints

**Problem:** During mixed-radio operation, some observations may only carry a 1-byte hop while others carry a full 2-byte or 3-byte hop token. The visualizer must not collapse the full token back to the first byte, but it also cannot over-resolve the short token.

**Solution:** The backend tracks recent unique advertisement paths per contact in `contact_advert_paths` (see root `AGENTS.md` § "Contact Advert Path Memory"). On mount (and when new contacts appear), the visualizer fetches this data via `GET /api/contacts/repeaters/advert-paths` and builds an index keyed by 12-char prefix.

**Scoring:** `pickLikelyRepeaterByAdvertPath(candidates, nextPrefix)` scores each candidate repeater by how often its stored advert paths' `next_hop` matches the packet's actual next-hop token. It requires:

- At least 2 matching observations (stronger-than-trivial evidence)
- The top candidate's match score must be at least 2x the runner-up's

When a winner is found, the ambiguous node gets a `probableIdentity` label (the likely repeater's name) and the display name updates accordingly. The remaining candidates are listed as "Other possible" in the tooltip.

**Interaction with traffic splitting:** Advert-path hints run first. If a probable identity is found, the display name is set. Traffic splitting can still produce separate node IDs (`?XX:>YY`), but won't overwrite the advert-path display name.

**Sibling collapse projection:** When an ambiguous repeater has a high-confidence likely identity and that likely repeater also appears as a definitely-known sibling connecting to the same next hop, the projection layer can collapse the ambiguous node into the known repeater. This is projection-only: canonical observations and canonical neighbor truth remain unchanged.

**Toggle:** "Use repeater advert-path identity hints" checkbox (enabled by default, disabled when ambiguous repeaters are hidden).

### Traffic Pattern Splitting (Experimental)

**Problem:** Multiple physical repeaters can share the same short hop token emitted by older radios. Since those packets only carry the short token, we can't directly distinguish them. However, traffic patterns provide a heuristic.

**Key Insight:** A single physical repeater (even acting as a hub) will have the same sources routing through it regardless of next-hop. But if prefix `32` has completely disjoint sets of sources for different next-hops, those are likely different physical nodes sharing the same prefix.

**Example:**

```
ae -> 32 -> ba -> self   (source: ae)
c1 -> 32 -> ba -> self   (source: c1)
d1 -> 32 -> 60 -> self   (source: d1)
e2 -> 32 -> 60 -> self   (source: e2)
```

Analysis:

- Sources {ae, c1} always route through `32` to `ba`
- Sources {d1, e2} always route through `32` to `60`
- These source sets are **disjoint** (no overlap)
- Conclusion: Likely two different physical repeaters sharing prefix `32`

Counter-example (same physical hub):

```
ae -> 32 -> ba -> self
ae -> 32 -> 60 -> self   (same source 'ae' routes to different next-hops!)
```

Here source `ae` routes through `32` to BOTH `ba` and `60`. This proves `32` is a single physical hub node with multiple downstream paths. No splitting should occur.

**Algorithm:** When "Heuristically group repeaters by traffic pattern" is enabled:

1. **Record observations** for each ambiguous repeater: `(packetSource, nextHop)` tuples
2. **Analyze disjointness**: Group sources by their next-hop, check for overlap
3. **Split conservatively**: Only split when:
   - Multiple distinct next-hop groups exist
   - Source sets are completely disjoint (no source appears in multiple groups)
   - Each group has at least 20 unique sources (conservative threshold)
4. **Final repeaters** (no next hop, connects directly to self): Never split

**Node ID format:**

- Without splitting (default): `?{hop}` (examples: `?32`, `?aa11`, `?bb22cc`)
- With splitting (after evidence threshold met): `?{hop}:>{nextHop}` (example: `?32:>ba`, `?aa11:>bb22`)
- Final repeater: `?{hop}` (unchanged, no suffix)

## Path Building

Paths are constructed from packet data:

```typescript
function buildPath(parsed, packet, myPrefix): string[] {
  const path = [];

  // 1. Add source node (from advert pubkey, DM src hash, or group text sender)
  // 2. Add repeater path (from path bytes in packet header)
  // 3. Add destination (self for incoming, or DM dst hash for outgoing)

  return dedupeConsecutive(path); // Remove consecutive duplicates
}
```

## Packet Types & Colors

| Label | Type           | Color name (`PACKET_TYPE_COLORS`) |
| ----- | -------------- | --------------------------------- |
| AD    | Advertisement  | `advert`                          |
| GT    | Group Text     | `group-text`                      |
| DM    | Direct Message | `text-message`                    |
| ACK   | Acknowledgment | `ack`                             |
| RQ    | Request        | `request`                         |
| RS    | Response       | `response`                        |
| ?     | Any other      | `unknown`                         |

Traces (`TR`) are never drawn. A dot has a label, not a colour: the colour is looked up when it is drawn, so dots on their way change too. In colourblind mode the usual colours are too close together (CIEDE2000 6 to 7), and the seven take the first seven of the `hops` palette (at least 14). The colours come from `utils/packetMarkColors.ts`, which the Node Map's animation uses too.

### Sender Extraction by Packet Type

| Packet Type    | Sender Info Available          | Resolution                     |
| -------------- | ------------------------------ | ------------------------------ |
| Advertisement  | Full 32-byte public key        | Exact contact match            |
| AnonRequest    | Full 32-byte public key        | Exact contact match            |
| Group Text     | Sender name (after decryption) | Name lookup                    |
| Direct Message | 1-byte source hash             | Ambiguous (may match multiple) |
| Request        | 1-byte source hash             | Ambiguous                      |
| Other          | None                           | Path bytes only                |

## Node Shapes and Colors

`roleOfNode` (`nodeRoles.ts`) says what a node is: your radio, then unknown for an ambiguous node, then the type of its contact, then a repeater when it was seen relaying, else unknown. `nodeKindLabel` there names it, for the list and the card. `SHAPES` there is the one definition of the shapes, for the shader and for `NodeMark.tsx` in the legend.

`readSceneColors()` (`sceneColors.ts`) gives every colour as `#rrggbb`, whatever the source wrote (hex, HSL, `rgb()` with any alpha):

- Nodes: `effectiveRoleColors` (picked colour, colourblind palette, theme), your radio `ownRadioColor()`.
- Packets: `paintedPacketColor`, see above.
- Background, names and lines: `--background`, `--foreground`, `--muted-foreground`. The node pointed at or tapped has a ring in `--primary`, as do its links; it and its neighbours keep their own colours.
- `seenOn`: below 3:1 on the background a colour gives way to the app's own, then to the same hue with the lightness turned round (near white repeaters become near black on a light page and stay apart from slate companions), then to the nearest readable shade.

`useSceneColors()` gives the same object until a colour changes. A new one only sets `colorsRef` and `dirtyRef`: never let a colour reach the data hook, or the layout is built again. `NameLayer.fontChanged()` measures the names again for a theme's font or the reading font.

## Mouse Interactions

| Action                  | Behavior                                |
| ----------------------- | --------------------------------------- |
| Left-click on node      | Pin: highlight node + links + neighbors |
| Left-click pinned node  | Unpin: remove highlights                |
| Left-click empty space  | Unpin any pinned node                   |
| Hover over node (mouse) | Shows its card with details + neighbors |
| Left-drag on space      | Flat: pan. 3D: rotate around the scene  |
| Pan (right-drag)        | Pan the camera                          |
| Scroll wheel            | Zoom in/out                             |

**Click-to-pin:** When a node is pinned, hovering other nodes does not change the highlight. The card shows "Next to this node in packet paths:" using canonical packet-network adjacency, not rendered-link adjacency, so hidden repeaters still appear truthfully as hidden neighbors.

## Configuration Options

| Option                     | Default | Description                                                  |
| -------------------------- | ------- | ------------------------------------------------------------ |
| Period                     | Live    | Live, or the stored links of 1 h, 24 h, 7 d or 30 d          |
| Seen at least              | 1       | Stored period: hide links that fewer packets used            |
| Ambiguous repeaters        | On      | Show nodes when only partial prefix known                    |
| Ambiguous sender/recipient | Off     | Show placeholder nodes for unknown senders                   |
| Advert-path identity hints | On      | Use stored advert paths to label ambiguous repeaters         |
| Collapse sibling repeaters | On      | Merge likely ambiguous repeater with known sibling repeater  |
| Split by traffic pattern   | Off     | Split ambiguous repeaters by next-hop routing (see above)    |
| Observation window         | 15 sec  | Wait time for duplicate packets before animating (1-60s)     |
| 3D                         | Off     | Flat graph, or one with depth that can be turned             |
| Let 'em drift              | Off     | Continuous layout optimization                               |
| Repulsion                  | 200     | Force strength (50-2500)                                     |
| Packet speed               | 2x      | Particle animation speed multiplier (1x-5x)                  |
| Oooh Big Stretch!          | -       | Button to temporarily increase repulsion then relax          |
| Fit                        | -       | Show the whole graph; also at opening, until the user moves  |
| Clear & reset              | -       | Empty the graph; only packets heard later are drawn          |
| Controls                   | Off     | Legend and settings, beside the graph                        |
| Packet feed                | Off     | Beside the graph, on a phone in its place (`VisualizerView`) |

## File Structure

```
PacketVisualizer3D.tsx
├── TYPES (GraphNode extends SimulationNodeDatum3D, GraphLink)
├── SEMANTIC DATA LAYER (networkGraph/packetNetworkGraph.ts)
│   ├── Contact/advert indexes
│   ├── Canonical node/link/neighbor/observation state
│   ├── Path building (resolveNode, buildCanonicalPathForPacket)
│   ├── Traffic pattern analysis (for repeater disambiguation)
│   └── Projection (projectCanonicalPath, projectPacketNetwork)
├── DATA HOOK (useVisualizerData3D)
│   ├── Refs (network state, render nodes, links, particles, simulation, pending, timers, stretchRaf)
│   ├── d3-force-3d simulation initialization (.numDimensions(3))
│   ├── Semantic→render adaptation
│   ├── Observation-window packet aggregation
│   └── Particle publishing
└── MAIN COMPONENT (PacketVisualizer3D)
    ├── Three.js scene setup (WebGLRenderer, NameLayer, OrbitControls)
    ├── Node rendering (NodeMarks: one draw, a shape per role)
    ├── Link rendering (LinkLines: wide lines per look, updated in place)
    ├── Particle rendering (persistent Points + dynamic position/color buffer updates)
    ├── Hover detection and click-to-pin (`nodeAt`)
    ├── State (options, pinned/hovered node, neighbors; change-detected UI updates)
    └── JSX (container, legend overlay, options panel, tooltip)

utils/visualizerUtils.ts
├── Types (NodeType, PacketLabel, Particle, PendingPacket, ParsedPacket, etc.)
├── Constants (PARTICLE_SPEED, traffic analysis thresholds)
└── Functions (parsePacket, generatePacketKey, analyzeRepeaterTraffic, etc.)

networkGraph/packetNetworkGraph.ts
├── Types (PacketNetworkNode, PacketNetworkLink, PacketNetworkObservation, projection types)
├── Context builders (contact and advert-path indexes)
├── Canonical replay (ingestPacketIntoPacketNetwork)
├── Projection helpers (projectCanonicalPath, projectPacketNetwork)
└── State maintenance (clear, prune, neighbor snapshots)

types/d3-force-3d.d.ts
└── Type declarations for d3-force-3d (SimulationNodeDatum3D, Simulation3D, forces)
```

## Performance Considerations

- **Draw on change**: a frame is drawn only while something changes; hover testing only while the mouse is over the graph
- **Observation window**: Configurable (default 15s) to balance latency vs. path aggregation
- **Persistent geometries**: Links/highlights/particles are created once; buffers are updated per frame to reduce GC/GPU churn
- **Particle culling**: Particles removed when progress > 1
- **Change-detected React updates**: Hover + neighbor UI state updates only when values change
- **requestAnimationFrame**: Render loop tied to display refresh rate
- **Orbit speed**: give `controls.update()` the seconds of the frame, and 0 for a second call in the same frame. Without an argument every call turns the camera a fixed step, so the orbit follows the refresh rate and doubles with two calls
- **Names z-index**: 1, so UI overlays (z-10) are above the names
- **Frames with only moving dots** redraw the dots and nothing else: lines, names and places are worked out again only when something changed or the picture moved
