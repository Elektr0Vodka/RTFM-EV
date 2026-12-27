import { useT } from '../../i18n';
import type { AlikePair } from '../../lib/themes/alikeColors';

/** Colours with the name that the app has for the thing itself. */
const NAMED_ELSEWHERE: Readonly<Record<string, string>> = {
  'packet-unknown': 'mesh_ptypes_unknown',
  'node-self': 'dashboards_entity_own_radio',
  'node-companion': 'dashboards_entity_type_client',
  'node-repeater': 'common_repeater',
  'node-room': 'common_room_server',
  'node-sensor': 'common_sensor',
};

/** The text key of a colour's name; none for a packet type, which has its protocol name. */
export function tokenNameKey(token: string): string | null {
  if (NAMED_ELSEWHERE[token]) return NAMED_ELSEWHERE[token];
  // The categories have the names of the event colours.
  if (token.startsWith('cat-')) return `event_colour_${token.slice(4)}`;
  if (token.startsWith('chart-')) return 'theme_color_chart';
  if (token.startsWith('packet-')) return null;
  return `theme_color_${token.replace(/-/g, '_')}`;
}

/** What a colour is called. */
export function useTokenName(): (token: string) => string {
  const t = useT();
  return (token) => {
    const key = tokenNameKey(token);
    // As the charts write it: GROUP_TEXT.
    if (!key) return token.slice('packet-'.length).replace(/-/g, '_').toUpperCase();
    return t(key, { number: token.slice(token.lastIndexOf('-') + 1) });
  };
}

/** A text colour and what it is on: "Text on cards", else "Quiet text on Card". */
export function usePairName(): (text: string, ground: string) => string {
  const t = useT();
  const nameOf = useTokenName();
  return (text, ground) =>
    // Quiet text has a name of its own: it is on more than the quiet area.
    ground !== 'muted' && text === `${ground}-foreground`
      ? nameOf(text)
      : t('theme_editor_pair', { text: nameOf(text), ground: nameOf(ground) });
}

/** "ACK and PATH are hard to tell apart." */
export function useAlikeText(): (pair: AlikePair) => string {
  const t = useT();
  const nameOf = useTokenName();
  return ({ a, b, onlyCvd }) =>
    t(onlyCvd ? 'theme_editor_alike_cvd' : 'theme_editor_alike', { a: nameOf(a), b: nameOf(b) });
}

/** Fonts by their own name; the two that are not a font of their own have a key. */
export const FONT_NAMES: Readonly<Record<string, string>> = {
  figtree: 'Figtree',
  bricolage: 'Bricolage Grotesque',
  'plex-sans': 'IBM Plex Sans',
  atkinson: 'Atkinson Hyperlegible',
  lexend: 'Lexend',
  aldrich: 'Aldrich',
  tahoma: 'Tahoma',
  'jetbrains-mono': 'JetBrains Mono',
  'plex-mono': 'IBM Plex Mono',
  courier: 'Courier New',
};
