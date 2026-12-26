import { useT } from '../../i18n';

/** What a colour is called: the categories have the names of the event colours. */
export function useTokenName(): (token: string) => string {
  const t = useT();
  return (token) =>
    token.startsWith('cat-')
      ? t(`event_colour_${token.slice(4)}`)
      : t(`theme_color_${token.replace(/-/g, '_')}`);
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
