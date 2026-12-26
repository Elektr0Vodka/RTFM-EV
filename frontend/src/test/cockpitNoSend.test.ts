import { readFileSync } from 'node:fs';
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
  '../utils/meshNames',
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
  '../components/ui/select',
  '../components/ui/setting-row',
  '../components/ui/slider',
  // a notice on screen (why a start by hand was refused): it shows text, it sends nothing
  '../components/ui/sonner',
]);

/**
 * The app's server client can send. Two cockpit files may import it, each
 * under its own name and each for the calls named here and no others:
 *
 * - `appSource.ts` reads stored state (is Spam Guard in lockdown, is a node
 *   watch condition open);
 * - `setup/madeCockpits.ts` keeps the saved cockpits: the cockpit's own store
 *   on this server (`/api/cockpits/made`), which holds a layout and a look.
 *   Those four calls write to that store and reach nothing else; the server
 *   side of it has no way to the radio (`app/routers/made_cockpits.py` imports
 *   the repository and the file check only, which a test below reads).
 */
const API_MODULE = '../api';
const API_FILE = '../cockpit/appSource.ts';
const STORE_FILE = '../cockpit/setup/madeCockpits.ts';
const API_IMPORT = "import { api } from '../api';";
const STORE_IMPORT = "import { api } from '../../api';";
const ALLOWED_API = new Set(['getSpamGuard', 'getNodeWatchEvents']);
const API_FILES: Record<string, { line: string; calls: Set<string> }> = {
  [API_FILE]: { line: API_IMPORT, calls: ALLOWED_API },
  [STORE_FILE]: {
    line: STORE_IMPORT,
    calls: new Set([
      'listMadeCockpits',
      'createMadeCockpit',
      'saveMadeCockpit',
      'deleteMadeCockpit',
    ]),
  },
};

/**
 * Modules on the list above that talk to this server themselves. The cockpit
 * may take these names from them and no others, and what those names do is
 * read stored state. A module of the list that starts to talk to the server
 * has to be added here by hand, with what it asks for.
 */
const SERVER_READERS: Record<string, { names: string[]; reads: string[] }> = {
  // The stored advert paths, every minute: hop counts and guessed positions.
  '../map/useAdvertPathSummaries': {
    names: ['useAdvertPathSummaries'],
    reads: ['getRepeaterAdvertPaths'],
  },
  // The list of made buddies, once, for a pilot the user made. The module can
  // also save and delete one; the cockpit takes the reader only.
  '../buddy/own/madeBuddies': { names: ['findMadeBuddy'], reads: ['listMadeBuddies'] },
};

/** The source of every module of the app, to look into the ones the cockpit imports. */
const APP_SOURCES = import.meta.glob(['../**/*.{ts,tsx}', '!../test/**'], {
  query: '?raw',
  import: 'default',
}) as Record<string, () => Promise<string>>;

async function sourceOfModule(module: string): Promise<string | null> {
  for (const file of [`${module}.ts`, `${module}.tsx`, `${module}/index.ts`]) {
    if (APP_SOURCES[file]) return APP_SOURCES[file]();
  }
  return null;
}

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
  const allowed = API_FILES[file];
  if (!allowed) {
    if (importsApi) problems.push('imports the server client');
    return problems;
  }
  if (!importsApi) return problems;
  // Under its own name only: an alias would hide every use below.
  if (!code.includes(allowed.line)) problems.push('imports the server client in another form');
  const rest = code.replace(allowed.line, '');
  const uses = rest.match(/\bapi\b/g)?.length ?? 0;
  const calls = [...rest.matchAll(/\bapi\.(\w+)\s*\(/g)].map((match) => match[1]);
  // Every mention of it is a direct call: not handed on, not taken apart, not indexed.
  if (uses !== calls.length) problems.push('uses the server client other than by a direct call');
  for (const call of calls) {
    if (!allowed.calls.has(call)) problems.push(`calls api.${call}`);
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

  it('reaches the server client in two files: to read stored state, and for its own store of cockpits', () => {
    for (const [file, source] of files) expect(apiProblems(file, source), file).toEqual([]);
    // Each of the two files does make its calls, so the rule above is not empty.
    for (const [file, allowed] of Object.entries(API_FILES)) {
      const calls = [...codeOf(SOURCES[file]).matchAll(/\bapi\.(\w+)\s*\(/g)].map((m) => m[1]);
      expect([...new Set(calls)].sort(), file).toEqual([...allowed.calls].sort());
    }
  });

  it('the store of saved cockpits has no way to the radio on the server either', () => {
    const router = readFileSync('../app/routers/made_cockpits.py', 'utf-8');
    const repository = readFileSync('../app/repository/made_cockpits.py', 'utf-8');
    const imports = (source: string) =>
      [...source.matchAll(/^(?:from\s+(\S+)\s+import|import\s+(\S+))/gm)]
        .map((match) => match[1] ?? match[2])
        .filter((module) => module.startsWith('app'))
        .sort();
    expect(imports(router)).toEqual([
      'app.cockpit_documents',
      'app.models',
      'app.repository.made_cockpits',
      'app.websocket',
    ]);
    expect(imports(repository)).toEqual(['app.cockpit_documents', 'app.database', 'app.models']);
    // The comments say what it does not do; only the code counts.
    const code = (source: string) =>
      source.replace(/"""[\s\S]*?"""/g, '').replace(/^\s*#.*$/gm, '');
    for (const source of [router, repository]) {
      expect(code(source)).not.toMatch(/radio|meshcore|send_|fanout|httpx|requests|urllib/i);
    }
    // The one thing it takes from the WebSocket module: an empty note to this
    // install's own open browsers, to read the list again. Nothing of a
    // cockpit is in it, and such an event is not handed to any way out.
    const routerCode = code(router);
    expect(routerCode).toContain('from app.websocket import broadcast_event');
    const told = [...routerCode.matchAll(/broadcast_event\(([^)]*)\)/g)].map((match) => match[1]);
    expect(told).toEqual(['"made_cockpits", {}']);
    expect(code(repository)).not.toMatch(/broadcast/);
    const websocket = readFileSync('../app/websocket.py', 'utf-8');
    expect(websocket).not.toContain('made_cockpits');
    const fanout = websocket.slice(websocket.indexOf('def broadcast_event'));
    // Only these kinds of event go on from there; an event of another kind stops at the browsers.
    expect([...fanout.matchAll(/event_type == "(\w+)"/g)].map((match) => match[1]).sort()).toEqual(
      expect.not.arrayContaining(['made_cockpits'])
    );
  });

  it('knows every module it imports that talks to the server, and takes only readers from them', async () => {
    const modules = [...ALLOWED_IMPORTS].filter((module) => !module.startsWith('@/'));
    const sources = await Promise.all(modules.map(sourceOfModule));
    const talkers: string[] = [];
    modules.forEach((module, index) => {
      const source = sources[index];
      expect(source, module).not.toBeNull();
      const code = codeOf(source as string);
      // The app's server client (`api` at the top of `src`), or a request of its own.
      const talks =
        specifiersOf(code).some((specifier) => /^(\.\.?\/)+api$/.test(specifier)) ||
        /\bfetch\s*\(/.test(code);
      if (!talks) return;
      talkers.push(module);
      // What the cockpit may take from it does read what the list says.
      for (const read of SERVER_READERS[module]?.reads ?? []) {
        expect(code, module).toMatch(new RegExp(`\\b${read}\\b`));
      }
    });
    expect(talkers.sort()).toEqual(Object.keys(SERVER_READERS).sort());

    // The names the cockpit takes from those modules.
    for (const [module, known] of Object.entries(SERVER_READERS)) {
      const taken = new Set<string>();
      for (const [file, source] of files) {
        const pattern = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*'([^']+)'/g;
        for (const match of codeOf(source).matchAll(pattern)) {
          if (fromCockpit(file, match[2]) !== module) continue;
          for (const name of match[1].split(',')) {
            const clean = name.trim();
            if (clean) taken.add(clean);
          }
        }
        // Not as a whole, where every function of it would be at hand.
        expect(codeOf(source), file).not.toMatch(
          new RegExp(
            `import\\s+\\*\\s+as\\s+\\w+\\s+from\\s*'[./]*${module.replace(/^(?:\.\.\/)+/, '')}'`
          )
        );
      }
      expect([...taken].sort(), module).toEqual([...known.names].sort());
    }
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
