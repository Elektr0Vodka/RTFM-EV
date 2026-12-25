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
  '../map/screensaverRunning',
  '../utils/a11y',
  '../utils/accessibility',
  '../utils/conversationState',
  '../utils/cvd/palettes',
  '../utils/messageParser',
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

/**
 * The app's server client can send. One cockpit file may import it, under its
 * own name, and may use it for these two calls only: both read stored state.
 */
const API_MODULE = '../api';
const API_FILE = '../cockpit/appSource.ts';
const API_IMPORT = "import { api } from '../api';";
const ALLOWED_API = new Set(['getSpamGuard', 'getNodeWatchEvents']);

/** Comments say what the code does not do; only the code counts. */
function codeOf(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** Every module a file names: `from '…'`, `import '…'` and `import('…')`, in any quotes. */
function specifiersOf(code: string): string[] {
  const found: string[] = [];
  const pattern =
    /\bfrom\s*(['"`])([^'"`]*)\1|\bimport\s*\(\s*(['"`])([^'"`]*)\3\s*\)|\bimport\s*(['"`])([^'"`]*)\5/g;
  for (const match of code.matchAll(pattern)) found.push(match[2] ?? match[4] ?? match[6]);
  return found;
}

/**
 * What is wrong with how one file reaches the server client. Empty for a file
 * that keeps to the rules.
 */
function apiProblems(file: string, source: string): string[] {
  const code = codeOf(source);
  const problems: string[] = [];
  // A module name built at run time cannot be checked: every import names its module outright.
  if (/\bimport\s*\(\s*(?!['"])/.test(code))
    problems.push('an import() without a plain module name');
  if (/\bimport\s*\(\s*`|\bfrom\s*`/.test(code)) problems.push('a module name in a template');
  // A name that says it sends, however it is reached (`api.x`, `api['x']`, `const { x } = api`).
  const sender = code.match(/\bsend[A-Z]\w*/);
  if (sender) problems.push(`names a sender: ${sender[0]}`);

  const importsApi = specifiersOf(code).some(
    (specifier) => fromCockpit(file, specifier) === API_MODULE
  );
  if (file !== API_FILE) {
    if (importsApi) problems.push('imports the server client');
    return problems;
  }
  if (!importsApi) return problems;
  // Under its own name only: an alias would hide every use below.
  if (!code.includes(API_IMPORT)) problems.push('imports the server client in another form');
  const rest = code.replace(API_IMPORT, '');
  const uses = rest.match(/\bapi\b/g)?.length ?? 0;
  const calls = [...rest.matchAll(/\bapi\.(\w+)\s*\(/g)].map((match) => match[1]);
  // Every mention of it is a direct call: not handed on, not taken apart, not indexed.
  if (uses !== calls.length) problems.push('uses the server client other than by a direct call');
  for (const call of calls) {
    if (!ALLOWED_API.has(call)) problems.push(`calls api.${call}`);
  }
  return problems;
}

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
      for (const specifier of specifiersOf(codeOf(source))) {
        const outside = fromCockpit(file, specifier);
        if (outside !== null && outside !== API_MODULE) reached.set(outside, file);
      }
    }
    const unknown = [...reached].filter(([module]) => !ALLOWED_IMPORTS.has(module));
    expect(unknown).toEqual([]);
    // And the list has no entry that is not used any more.
    expect([...ALLOWED_IMPORTS].filter((module) => !reached.has(module))).toEqual([]);
  });

  it('reaches the server client in one file, for two calls that read stored state', () => {
    for (const [file, source] of files) expect(apiProblems(file, source), file).toEqual([]);
    // The one file does make both calls, so the rule above is not empty.
    const calls = [...codeOf(SOURCES[API_FILE]).matchAll(/\bapi\.(\w+)\s*\(/g)].map((m) => m[1]);
    expect([...new Set(calls)].sort()).toEqual([...ALLOWED_API].sort());
  });

  it('catches every way round that rule', () => {
    const inSource = (body: string) => apiProblems(API_FILE, `${API_IMPORT}\n${body}`);
    const elsewhere = (source: string) => apiProblems('../cockpit/instruments/chat.ts', source);
    // The form that is allowed.
    expect(
      inSource('void api.getSpamGuard();\nvoid api.getNodeWatchEvents(undefined, 20);')
    ).toEqual([]);
    // A call that is not one of the two.
    expect(inSource("void api.createChannel('x');")).not.toEqual([]);
    // Taken apart, indexed, handed on.
    expect(inSource('const { sendChannelMessage } = api;')).not.toEqual([]);
    expect(inSource('const { getContacts: load } = api;')).not.toEqual([]);
    expect(inSource("void api['sendDirectMessage']('k', 't');")).not.toEqual([]);
    expect(inSource('const client = api;\nvoid client.getSpamGuard();')).not.toEqual([]);
    expect(inSource('run(api);')).not.toEqual([]);
    // An alias, and the client from any other cockpit file.
    expect(
      apiProblems(API_FILE, "import { api as a } from '../api';\nvoid a.getSpamGuard();")
    ).not.toEqual([]);
    expect(elsewhere("import { api } from '../../api';\nvoid api.getSpamGuard();")).not.toEqual([]);
    expect(elsewhere('import { api } from "../../api";')).not.toEqual([]);
    // A module name that is put together when the code runs.
    expect(elsewhere("const part = 'i';\nvoid import(`../../ap${part}`);")).not.toEqual([]);
    expect(elsewhere("const name = '../../api';\nvoid import(name);")).not.toEqual([]);
    // A sender by any route.
    expect(elsewhere('helpers.sendAdvert();')).not.toEqual([]);
  });

  it('opens no connection of its own', () => {
    for (const [file, source] of files) {
      const code = codeOf(source);
      expect(code, file).not.toMatch(/\bfetch\s*\(/);
      expect(code, file).not.toMatch(/XMLHttpRequest|new WebSocket|sendBeacon|EventSource/);
      expect(code, file).not.toMatch(/\.send\w*\s*\(/);
    }
  });
});
