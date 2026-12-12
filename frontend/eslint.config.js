import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import i18next from 'eslint-plugin-i18next';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// Font sizes come from the token scale (text-micro, text-tiny, text-xs,
// text-compact, text-sm, ...). The exceptions are shared with the codemod,
// scripts/font_size_tokens.py.
const FONT_SIZES = JSON.parse(
  readFileSync(new URL('./font-size-tokens.json', import.meta.url), 'utf-8')
);
const FONT_LEN = String.raw`\d*\.?\d+(?:px|rem|em)`;
const FONT_CLASS_RE = new RegExp(String.raw`(?<![\w-])text-\[(${FONT_LEN})\]`, 'g');
const FONT_CSS_RE = new RegExp(String.raw`\bfont-size\s*:\s*(${FONT_LEN})`, 'g');
const FONT_SIZE_MESSAGE =
  'Use a font-size token (text-micro 10px, text-tiny 11px, text-xs, text-compact 13px, text-sm, ...) ' +
  'or var(--text-*) in a style. Exceptions: frontend/font-size-tokens.json.';
const fontSizePlugin = {
  rules: {
    'no-arbitrary-font-size': {
      meta: { type: 'suggestion', schema: [] },
      create(context) {
        const file = path.relative(context.cwd, context.filename).split(path.sep).join('/');
        const classOk = FONT_SIZES.classExceptions[file] ?? {};
        const inlineOk = file in FONT_SIZES.inlineExceptions;
        const scan = (node, text) => {
          for (const m of text.matchAll(FONT_CLASS_RE)) {
            if (!(m[1] in classOk)) context.report({ node, message: FONT_SIZE_MESSAGE });
          }
          if (!inlineOk && FONT_CSS_RE.test(text))
            context.report({ node, message: FONT_SIZE_MESSAGE });
          FONT_CSS_RE.lastIndex = 0;
        };
        const isLiteralSize = (node) =>
          !!node &&
          ((node.type === 'Literal' && typeof node.value === 'number') ||
            (node.type === 'Literal' &&
              typeof node.value === 'string' &&
              new RegExp(`^${FONT_LEN}$|^\\d*\\.?\\d+$`).test(node.value)));
        return {
          Literal(node) {
            if (typeof node.value === 'string') scan(node, node.value);
          },
          TemplateElement(node) {
            scan(node, node.value.raw);
          },
          Property(node) {
            const key = node.key.type === 'Identifier' ? node.key.name : node.key.value;
            if (!inlineOk && key === 'fontSize' && isLiteralSize(node.value)) {
              context.report({ node, message: FONT_SIZE_MESSAGE });
            }
          },
          JSXAttribute(node) {
            if (inlineOk || node.name.name !== 'fontSize') return;
            const value =
              node.value?.type === 'JSXExpressionContainer' ? node.value.expression : node.value;
            if (isLiteralSize(value)) context.report({ node, message: FONT_SIZE_MESSAGE });
          },
          AssignmentExpression(node) {
            const left = node.left;
            if (
              !inlineOk &&
              left.type === 'MemberExpression' &&
              left.property.type === 'Identifier' &&
              left.property.name === 'fontSize' &&
              isLiteralSize(node.right)
            ) {
              context.report({ node, message: FONT_SIZE_MESSAGE });
            }
          },
        };
      },
    },
  },
};

// Colours come from the theme tokens (text-warning-text, bg-success/10,
// border-cat-sky, var(--cat-sky), hsl(var(--primary)), ...), never a palette
// class or a colour literal. The exceptions are shared with the codemod,
// scripts/colour_tokens.py, which uses the same patterns.
const COLOURS = JSON.parse(readFileSync(new URL('./colour-tokens.json', import.meta.url), 'utf-8'));
const COLOUR_HUES =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|' +
  'cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const COLOUR_PROPS = String.raw`text|bg|border(?:-[trblxyse])?|ring(?:-offset)?|fill|stroke|from|via|to|outline|decoration|divide|accent|caret|shadow|placeholder`;
const COLOUR_PATTERNS = [
  // Palette classes, white and black included: `hover:bg-green-600/10`, `text-white`.
  String.raw`(?<![\w/-])(?:[\w-]+:)*!?(?:${COLOUR_PROPS})-(?:(?:${COLOUR_HUES})-\d{2,3}|white|black)(?:/\d+)?(?![\w/-])`,
  // Arbitrary colour values: `text-[#fff]`, `bg-[rgb(0,0,0)]`, `text-[hsl(var(--x))]`.
  String.raw`(?<![\w/-])(?:[\w-]+:)*!?(?:${COLOUR_PROPS})-\[(?:#|rgba?\(|hsla?\()[^\]\s]*\](?:/\d+)?`,
  // Hex colours, not an issue reference such as `issue #123`.
  String.raw`(?<![\w&#/])(?<!(?:issue|PR|pull|upstream|see)\s*)#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])`,
  // Colour functions with literal numbers (`hsl(var(--x))` is a token, fine).
  String.raw`\b(?:rgba?|hsla?)\(\s*-?[\d.][^)]*\)`,
].map((p) => new RegExp(p, 'gi'));
const COLOUR_MESSAGE =
  'Use a colour token (text-warning-text, bg-success/10, border-cat-sky, var(--cat-sky), ' +
  'hsl(var(--primary))) instead of a palette class or a colour literal. ' +
  'Exceptions: frontend/colour-tokens.json; see frontend/AGENTS.md "Colour tokens".';
const colourFileException = (file) =>
  Object.keys(COLOURS.dirExceptions).some((d) => file.startsWith(d)) ||
  file in COLOURS.fileExceptions;
const noHardCodedColour = {
  meta: { type: 'suggestion', schema: [] },
  create(context) {
    const file = path.relative(context.cwd, context.filename).split(path.sep).join('/');
    if (colourFileException(file)) return {};
    const allowed = COLOURS.valueExceptions[file] ?? {};
    const scan = (node, text) => {
      for (const re of COLOUR_PATTERNS) {
        for (const m of text.matchAll(re)) {
          if (m[0] in allowed) continue;
          // A shadow is drawn in black with alpha on every theme.
          if (/shadow/i.test(text.slice(0, m.index).split(';').pop())) continue;
          context.report({ node, message: `${COLOUR_MESSAGE} Found: ${m[0]}` });
        }
      }
    };
    return {
      Literal(node) {
        if (typeof node.value === 'string') scan(node, node.value);
      },
      TemplateElement(node) {
        scan(node, node.value.raw);
      },
    };
  },
};
// One plugin object for the local rules: flat config refuses two different
// objects under the same plugin name.
const localPlugin = {
  rules: { ...fontSizePlugin.rules, 'no-hard-coded-colour': noHardCodedColour },
};

// Raw checkboxes are allowed only in the files listed here (with a reason). The
// codemod scripts/shared_controls.py reads the same list.
const SHARED_CONTROLS = JSON.parse(
  readFileSync(new URL('./shared-controls.json', import.meta.url), 'utf-8')
);
const CHECKBOX_RULE = {
  selector:
    "JSXOpeningElement[name.name='input']:has(JSXAttribute[name.name='type'][value.value='checkbox'])",
  message:
    'Use <Checkbox> from components/ui/checkbox (native input underneath, onChange still works). ' +
    'Exceptions: frontend/shared-controls.json.',
};
const CHECKBOX_EXCEPTIONS = Object.keys(SHARED_CONTROLS.checkboxExceptions);
// What no-literal-string does not see: English in an attribute, and an error's
// own text (backend or browser English) used as a toast title.
const TOAST_ERROR_CALL =
  "CallExpression[callee.object.name='toast'][callee.property.name=/^(error|warning)$/]";
const TOAST_MESSAGE =
  "Give the toast a translated title and put the error's text in `description`.";
const I18N_SYNTAX = [
  {
    selector: `${TOAST_ERROR_CALL} > ConditionalExpression.arguments:first-child[consequent.property.name='message']`,
    message: TOAST_MESSAGE,
  },
  {
    selector: `${TOAST_ERROR_CALL} > MemberExpression.arguments:first-child[property.name='message']`,
    message: TOAST_MESSAGE,
  },
  {
    // Two or more words: a sentence, not an example value or a token.
    selector:
      'JSXAttribute[name.name=/^(placeholder|title|aria-label|alt|label)$/] > Literal[value=/[A-Za-z]{2,} +[A-Za-z]{2,}/]',
    message: 'Translate this with t().',
  },
];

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
  'src/stores/databaseUpdateStore.ts', // migration probe; must not redirect to sign-in
  'src/los/ahn.ts', // PDOK AHN (external)
  'src/los/bag3d.ts', // 3D BAG (external)
  'src/los/elevation.ts', // elevation tiles (external)
  'src/map/engine/basemaps.ts', // map styles (external, via proxy)
  'src/map/engine/buildings3D.ts', // OpenFreeMap style (external, via proxy)
  'src/utils/emojiData.ts', // emoji data (CDN)
  'src/components/CrackerPanel.tsx', // static wordlist files
  'src/hooks/useFaviconBadge.ts', // static favicon file
];

// Form controls, tables, menus and dialogs come from components/ui. One rule
// entry holds all of them, so the exception blocks below repeat the rest.
const FORM_SYNTAX = [
  {
    selector: "JSXOpeningElement[name.name='select']",
    message: 'Use <Select> from components/ui/select.',
  },
  {
    selector: "JSXOpeningElement[name.name='textarea']",
    message: 'Use <Textarea> from components/ui/textarea.',
  },
];
const TABLE_SYNTAX = {
  selector: "JSXOpeningElement[name.name='table']",
  message: 'Use <Table> and <TableScroll> from components/ui/table.',
};
const MENU_SYNTAX = {
  selector: "JSXAttribute[name.name='role'][value.value='menu']",
  message:
    'Use DropdownMenu from components/ui/dropdown-menu (or Popover for a panel of controls).',
};
const DIALOG_SYNTAX = {
  selector: "JSXAttribute[name.name='role'][value.value=/^(dialog|alertdialog)$/]",
  message:
    'Use Dialog from components/ui/dialog, useConfirm() for a question, or Popover from components/ui/popover.',
};
// Hand-built role="menu": placed next to the floating buddy, with its own recap view.
const HAND_BUILT_MENU_ALLOWED = ['src/buddy/BuddyMenu.tsx'];
// Hand-built role="dialog": non-modal panels that must leave the page usable.
const HAND_BUILT_DIALOG_ALLOWED = [
  'src/buddy/BuddyTourOffer.tsx', // offer strip in the page flow
  'src/buddy/BuddyTourRunner.tsx', // walkthrough panel that follows its target
  'src/wardrive/coverage/Cards.tsx', // cards over the coverage map
  'src/wardrive/coverage/Intro.tsx', // first-visit note over the coverage map
];

// Raw <button> is allowed only in the files listed in shared-controls.json
// (buttonExceptions, with the reason: list rows, map controls, swatches, tiles,
// items of the shared tabs and menus). components/ui is not checked.
const BUTTON_RULE = {
  selector: "JSXOpeningElement[name.name='button']",
  message:
    'Use <Button> from components/ui/button (variant link + size inline for a text link, ' +
    'size 2xs/xs for a compact text button, icon-xs/icon-sm for an icon button with an ' +
    'aria-label), <ToggleChip> from components/ui/toggle-chip for an on/off chip, or ' +
    '<SegmentedControl> for "pick one of N". Exceptions: frontend/shared-controls.json.',
};
const BUTTON_EXCEPTIONS = Object.keys(SHARED_CONTROLS.buttonExceptions ?? {});

// One block per file that is on any exception list, with the rules it keeps:
// ESLint takes the whole rule entry from the last matching block, so a file on
// two lists needs one block that drops both rules.
function restrictedFor(file) {
  const rules = [...I18N_SYNTAX, ...FORM_SYNTAX, TABLE_SYNTAX];
  if (!CHECKBOX_EXCEPTIONS.includes(file)) rules.push(CHECKBOX_RULE);
  if (!BUTTON_EXCEPTIONS.includes(file)) rules.push(BUTTON_RULE);
  if (!HAND_BUILT_MENU_ALLOWED.includes(file)) rules.push(MENU_SYNTAX);
  if (!HAND_BUILT_DIALOG_ALLOWED.includes(file)) rules.push(DIALOG_SYNTAX);
  return rules;
}
const EXCEPTION_BLOCKS = [
  ...new Set([
    ...CHECKBOX_EXCEPTIONS,
    ...BUTTON_EXCEPTIONS,
    ...HAND_BUILT_MENU_ALLOWED,
    ...HAND_BUILT_DIALOG_ALLOWED,
  ]),
].map((file) => ({
  files: [file],
  rules: { 'no-restricted-syntax': ['error', ...restrictedFor(file)] },
}));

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
    // Form controls come from components/ui so they look the same in every theme:
    // no raw <select>, <textarea>, <input type="checkbox"> or <button>.
    files: ['src/**/*.tsx'],
    ignores: ['src/test/**', 'src/components/ui/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...I18N_SYNTAX,
        ...FORM_SYNTAX,
        CHECKBOX_RULE,
        BUTTON_RULE,
        TABLE_SYNTAX,
        MENU_SYNTAX,
        DIALOG_SYNTAX,
      ],
    },
  },
  // Files on an exception list keep every other restriction (see restrictedFor).
  ...EXCEPTION_BLOCKS,
  {
    files: ['src/**/*.ts'],
    ignores: ['src/test/**'],
    rules: { 'no-restricted-syntax': ['error', ...I18N_SYNTAX] },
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
    // Hand-typed font sizes (`text-[11px]`, `fontSize: 10`, `font-size: 13px`)
    // bypass the token scale. Exceptions per file in font-size-tokens.json.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/test/**', 'src/wardrive/**'],
    plugins: { local: localPlugin },
    rules: {
      'local/no-arbitrary-font-size': 'error',
    },
  },
  {
    // Palette colour classes and colour literals bypass the theme tokens.
    // Exceptions (folders, files, single values) in colour-tokens.json.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/test/**', 'src/vendor/**', 'src/**/*.test.{ts,tsx}'],
    plugins: { local: localPlugin },
    rules: {
      'local/no-hard-coded-colour': 'error',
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
