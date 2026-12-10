import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import i18next from 'eslint-plugin-i18next';

const CONFIRM_GLOBAL = {
  name: 'confirm',
  message: 'Use useConfirm() from components/ui/confirm-dialog.',
};
const FETCH_GLOBAL = {
  name: 'fetch',
  message: 'Call the backend through api.* or apiFetch() from src/api.ts.',
};
// Files that may call fetch() themselves: the API clients, and code that loads
// something other than this app's /api (external servers, static files).
const RAW_FETCH_ALLOWED = [
  'src/api.ts', // the client itself
  'src/gateway/api.ts', // gateway client, its own base URL
  'src/wardrive/api.ts', // Wardrive bundle client
  'src/wardrive/reports/saveExport.ts', // Wardrive bundle, file download
  'src/utils/authRedirect.ts', // session probe; api.ts imports this module
  'src/los/ahn.ts', // PDOK AHN (external)
  'src/los/bag3d.ts', // 3D BAG (external)
  'src/los/elevation.ts', // elevation tiles (external)
  'src/map/engine/basemaps.ts', // map styles (external, via proxy)
  'src/map/engine/buildings3D.ts', // OpenFreeMap style (external, via proxy)
  'src/utils/emojiData.ts', // emoji data (CDN)
  'src/components/CrackerPanel.tsx', // static wordlist files
  'src/hooks/useFaviconBadge.ts', // static favicon file
];

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      // The two classic hooks rules, spelled out. Since eslint-plugin-react-hooks 6
      // the `recommended` preset also turns on the React Compiler rules; those are
      // for code written for the compiler, which this app does not use.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // Allow unused vars prefixed with _
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // Allow any in specific cases (can tighten later)
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    // i18n guard: fail the build on hardcoded user-facing JSX text so new strings
    // must go through t(). The plugin's default only checks plain text in JSX
    // markup. Intentional non-translatables (brand wordmarks, <code> tokens,
    // unit suffixes, the ThemePreview style-reference panel) carry targeted
    // eslint-disable comments at their call sites.
    files: ['src/**/*.tsx'],
    // Exclude tests and the vendored shadcn/ui primitives (their sr-only labels
    // stay close to upstream and are not part of the app's translatable copy).
    ignores: ['src/test/**', 'src/components/ui/**'],
    plugins: { i18next },
    rules: {
      'i18next/no-literal-string': 'error',
    },
  },
  {
    // Form controls come from components/ui so they look the same in every theme.
    files: ['src/**/*.tsx'],
    ignores: ['src/test/**', 'src/components/ui/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXOpeningElement[name.name='select']",
          message: 'Use <Select> from components/ui/select.',
        },
        {
          selector: "JSXOpeningElement[name.name='textarea']",
          message: 'Use <Textarea> from components/ui/textarea.',
        },
      ],
    },
  },
  {
    // The browser's own confirm box ignores the theme and the language. Ask with
    // useConfirm() from components/ui/confirm-dialog instead.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/test/**'],
    rules: {
      // Raw fetch() is also restricted here: one rule entry holds both names.
      'no-restricted-globals': ['error', CONFIRM_GLOBAL, FETCH_GLOBAL],
      'no-restricted-properties': [
        'error',
        ...['window', 'globalThis', 'self'].map((object) => ({
          object,
          property: 'confirm',
          message: 'Use useConfirm() from components/ui/confirm-dialog.',
        })),
        ...['window', 'globalThis', 'self'].map((object) => ({
          object,
          property: 'fetch',
          message: FETCH_GLOBAL.message,
        })),
      ],
    },
  },
  {
    // The allowed raw fetch() callers keep only the confirm restriction.
    files: RAW_FETCH_ALLOWED,
    rules: {
      'no-restricted-globals': ['error', CONFIRM_GLOBAL],
    },
  },
  {
    ignores: ['dist/', 'node_modules/', '*.config.js', '*.config.ts', 'src/vendor/'],
  }
);
