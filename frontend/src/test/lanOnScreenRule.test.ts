// The report button can take a screenshot for a public issue, so it is away while LAN
// observer data is on the screen. That only works when whatever brings the data there says
// so with useMarkLanOnScreen(). A viewpoint hides the button by itself.

import { globSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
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
  /\bapi\s*\.(lan(?!Scan)[A-Z]\w*|lookupLanPacket)\b|\bsubscribeLan(Observer|Packets)Events\b|\buseLan(Packets|ObserverNames)\b/;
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

  // These hold the ways a user can do something with LAN data, LAN_ACTIONS in
  // tests/test_outbound_paths.py. A new one is the owner's decision, not a line here.
  const source = read('api.ts');
  const writers = source
    .slice(source.indexOf('export const api'))
    .split(/\n {2}(?=[A-Za-z]\w*: )/)
    .filter((member) => /method: '(POST|PUT|PATCH|DELETE)'/.test(member))
    .map((member) => /^\w+/.exec(member)![0]);
  const written = (path: string) =>
    [...read(path).matchAll(/\bapi\s*\.(\w+)/g)]
      .map(([, name]) => name)
      .filter((name) => writers.includes(name));
  const lanFiles = files.filter(
    (path) => LAN_FOLDER.test(path) || path.startsWith('components/viewpoint/')
  );
  const short = (path: string) => path.split('/').pop();
  /** The modules of ours that a file uses. */
  const modules = (path: string) =>
    [...read(path).matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)].flatMap(([, module]) => {
      const base = relative(SRC, resolve(SRC, dirname(path), module)).replace(/\\/g, '/');
      const ends = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];
      return ends.map((end) => base + end).filter((file) => files.includes(file));
    });
  const helpers = [...new Set(lanFiles.flatMap(modules))].filter(
    (path) => path !== 'api.ts' && !lanFiles.includes(path)
  );

  it('uses `api` only as `api.name`, which the next tests go by', () => {
    // Not taken apart, not under another name, not handed on.
    const other = [...lanFiles, ...helpers].flatMap((path) =>
      [
        ...read(path)
          .replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, '')
          .replace(/import (type )?\{( type)?[\w\s,]*?\} from '[^']*';/g, (line) =>
            /\bapi as\b/.test(line) ? line : ''
          )
          .matchAll(/.*\bapi\b(?!\s*\.\s*[a-zA-Z]).*/g),
      ].map(([line]) => `${short(path)}: ${line.trim()}`)
    );
    expect(other).toEqual(["types.ts: export type { WardriveData } from './wardrive/api';"]);
  });

  it('is not next to anything that sends or writes, but for what is listed', () => {
    expect(writers).toContain('sendChannelMessage');
    const used = lanFiles.flatMap((path) => written(path).map((name) => `${short(path)} ${name}`));
    expect([...new Set(used)].sort()).toEqual([
      // Setting observers up.
      'LanBrokerForm.tsx saveLanObserverSettings',
      'LanObserverEditor.tsx addLanObserver',
      'LanObserverEditor.tsx updateLanObserver',
      'LanObserverTitle.tsx updateLanObserver',
      'LanObserversView.tsx deleteLanObserver',
      // Reads, with the packet in the body.
      'LanReports.tsx lookupLanPacket',
      // The user's own choice: a switch that is off, and a question.
      'viewpointActions.ts addLanContact',
    ]);
  });

  it('gets no way to send handed in, but for what is listed', () => {
    // Callbacks that open, close or choose something on the screen.
    const SCREEN =
      /^on(Back|Cancel|Change|Changed|Close|Delete|LoadingChange|Open|OpenChannel|OpenLinkWalk|Saved|Source|Start|Window)$/;
    const handed = lanFiles.flatMap((path) =>
      [...read(path).matchAll(/^\s+(\w+)\??:\s*(\(.*)?/gm)]
        .filter(([line, name]) => /^on[A-Z]/.test(name) || /=>\s*Promise</.test(line))
        .filter(([, name]) => !SCREEN.test(name))
        .map(([, name]) => `${short(path)} ${name}`)
    );
    expect([...new Set(handed)]).toEqual([
      // What the user types themself, and the name a reply starts with.
      'ViewpointChat.tsx onSend',
      // The question a page asks, again and again; the two tests around this one hold what
      // those questions can be.
      'useRefreshed.ts load',
    ]);
    const chat = read('components/viewpoint/ViewpointChat.tsx');
    // It only goes to the message box: no button of a message can call it.
    expect(chat.match(/\bonSend\b.*/g)).toEqual([
      'onSend: (text: string, smaz?: boolean) => Promise<void>;',
      'onSend,',
      'onSend={onSend}',
    ]);
  });

  it('uses no hook or helper that writes, but for what is listed', () => {
    const used = helpers.flatMap((path) => written(path).map((name) => `${short(path)} ${name}`));
    // A read: which of these hashes our own radio has, with the hashes in the body.
    expect([...new Set(used)]).toEqual(['useKnownPackets.ts knownPackets']);
    const raw = /\bfetch\(|sendBeacon|XMLHttpRequest|new WebSocket|clipboard|navigator\.share/;
    expect(lanFiles.filter((path) => raw.test(read(path)))).toEqual([]);
  });

  it('sends no event that code elsewhere could act on', () => {
    const event = /dispatchEvent|new (Custom|Message)?Event\b|postMessage|BroadcastChannel/;
    expect(lanFiles.filter((path) => event.test(read(path)))).toEqual([]);
    // What the WebSocket said about observers. Only LAN code listens, by the first test.
    expect(helpers.filter((path) => event.test(read(path)))).toEqual([
      'utils/lanObserverEvents.ts',
    ]);
  });
});
