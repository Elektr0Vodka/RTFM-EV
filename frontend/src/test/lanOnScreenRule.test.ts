// The report button can take a screenshot for a public issue, so it is away while LAN
// observer data is on the screen. That only works when whatever brings the data there says
// so with useMarkLanOnScreen(). A viewpoint hides the button by itself.

import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(SRC, path), 'utf8');
const files = globSync('**/*.{ts,tsx}', { cwd: SRC, exclude: (path) => path === 'test' }).map(
  (path) => path.replace(/\\/g, '/')
);

/** Everything that shows LAN data lives here. */
const LAN_FOLDER = /^components\/(lanObservers|lanPackets)\//;
/** Only seen in a viewpoint, or bring LAN data to the folders above. */
const SOURCES =
  /^(components\/viewpoint\/|hooks\/useLan|stores\/viewpointStore|utils\/lanObserverEv)/;
const LAN_DATA =
  /\bapi\s*\.(lanObserver\w*|lanTraffic|lanPackets|lookupLanPacket)\b|\bsubscribeLan(Observer|Packets)Events\b|\buseLan(Packets|ObserverNames)\b/;
/** Used from outside the folders without showing what an observer reported. */
const NO_DATA = [
  // Which source to show: words, and a value.
  'components/lanPackets/PacketSourceSelect',
  'components/lanPackets/usePacketSource',
];

describe('LAN observer data on the screen', () => {
  it('is only read in the LAN folders and viewpoints', () => {
    const readers = files.filter((path) => LAN_DATA.test(read(path)));
    expect(readers.length).toBeGreaterThan(5);
    expect(readers.filter((path) => !LAN_FOLDER.test(path) && !SOURCES.test(path))).toEqual([]);
  });

  it('comes in through a component that marks it', () => {
    const entries = files
      .filter((path) => !LAN_FOLDER.test(path) && !path.startsWith('components/viewpoint/'))
      .flatMap((path) =>
        [
          ...read(path).matchAll(
            /(?:from|import\()\s*'[./]*(?:components\/)?(lan(?:Observers|Packets)\/[^']+)'/g
          ),
        ].map(([, module]) => `components/${module}`)
      );
    const unmarked = [...new Set(entries)].filter((entry) => {
      const path = files.find((file) => file.replace(/\.tsx?$/, '') === entry)!;
      return !/^\s*useMarkLanOnScreen\(/m.test(read(path));
    });
    expect(entries).toContain('components/lanObservers/LanObserversView');
    expect(unmarked.sort()).toEqual(NO_DATA);
  });
});
