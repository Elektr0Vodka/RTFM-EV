import { describe, expect, it } from 'vitest';

/**
 * The cockpit shows what the radio hears and never sends. This reads the
 * cockpit's own source and checks what it reaches for: which modules it
 * imports from the rest of the app, which server calls it makes, and that it
 * opens no connection of its own.
 */
const SOURCES = import.meta.glob('../cockpit/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/**
 * Everything outside its folder the cockpit may import. Each is a store it
 * reads, an event stream it listens to, a pure helper, or something to draw
 * with. A new import has to be added here by hand, which is the moment to ask
 * whether it can send.
 */
const ALLOWED_IMPORTS = new Set([
  // listening and reading
  '../api',
  '../buddy/buddyEvents',
  '../soundscape/feed',
  '../stores/rawPacketStore',
  '../stores/distressStore',
  '../utils/messageEvents',
  '../utils/spamGuardEvents',
  '../map/useAdvertPathSummaries',
  // the buddy as a pilot
  '../buddy/agents',
  '../buddy/buddyFigure',
  '../buddy/buddyPrefs',
  '../buddy/own/evAnimator',
  '../buddy/own/evCharacters',
  '../buddy/own/evClips',
  '../buddy/own/evEditor',
  '../buddy/own/evFace',
  '../buddy/own/evModel',
  '../buddy/own/evOptions',
  '../buddy/own/evPose',
  '../buddy/own/madeBuddies',
  // pure helpers and settings
  '../i18n',
  '../types',
  '../map/engine/webgl',
  '../map/guessedLocations',
  '../map/hopFilter',
  '../map/mapPrefs',
  '../map/screensaver',
  '../utils/a11y',
  '../utils/accessibility',
  '../utils/conversationState',
  '../utils/cvd/palettes',
  '../utils/theme',
  '@/lib/utils',
  // shared controls of the page and its settings
  '../components/ui/button',
  '../components/ui/input',
  '../components/ui/page',
  '../components/ui/segmented',
  '../components/ui/setting-row',
  '../components/ui/slider',
]);

/** The server calls the cockpit makes: both read stored state. */
const ALLOWED_API = new Set(['getSpamGuard', 'getNodeWatchEvents']);

/** A path as the cockpit folder sees it: `../../buddy/x` from a subfolder is `../buddy/x`. */
function fromCockpit(file: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return specifier.startsWith('@/') ? specifier : null;
  const depth = file.replace('../cockpit/', '').split('/').length - 1;
  const parts = [...Array(depth).fill('sub'), ...[]];
  const stack: string[] = ['cockpit', ...parts.map((_, i) => `d${i}`)];
  for (const part of specifier.split('/')) {
    if (part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  // Still inside the cockpit folder: its own code.
  if (stack[0] === 'cockpit') return null;
  return `../${stack.join('/')}`;
}

describe('the cockpit never sends', () => {
  const files = Object.entries(SOURCES);

  it('finds its own source', () => {
    expect(files.length).toBeGreaterThan(25);
    expect(Object.keys(SOURCES)).toContain('../cockpit/cockpitRuntime.ts');
  });

  it('imports only modules that read, listen or draw', () => {
    const reached = new Map<string, string>();
    for (const [file, source] of files) {
      for (const match of source.matchAll(
        /from\s+'([^']+)'|import\(\s*'([^']+)'\s*\)|import\s+'([^']+)'/g
      )) {
        const specifier = match[1] ?? match[2] ?? match[3];
        const outside = fromCockpit(file, specifier);
        if (outside !== null) reached.set(outside, file);
      }
    }
    const unknown = [...reached].filter(([module]) => !ALLOWED_IMPORTS.has(module));
    expect(unknown).toEqual([]);
    // And the list has no entry that is not used any more.
    expect([...ALLOWED_IMPORTS].filter((module) => !reached.has(module))).toEqual([]);
  });

  it('calls the server only to read stored state', () => {
    const calls = new Set<string>();
    for (const [, source] of files) {
      for (const match of source.matchAll(/\bapi\.(\w+)/g)) calls.add(match[1]);
    }
    expect([...calls].sort()).toEqual([...ALLOWED_API].sort());
  });

  it('opens no connection of its own', () => {
    for (const [file, source] of files) {
      // Comments say what the code does not do; only the code counts.
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(code, file).not.toMatch(/\bfetch\s*\(/);
      expect(code, file).not.toMatch(/XMLHttpRequest|new WebSocket|sendBeacon|EventSource/);
      expect(code, file).not.toMatch(/\.send\w*\s*\(/);
    }
  });
});
