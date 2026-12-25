import { useCallback } from 'react';
import { useT } from '../../i18n';
import { shareFilename } from '../filename';
import { loadShareBrand } from '../shareBrand';
import type { ShareBuildOptions, ShareCardResult } from '../ShareCardDialog';
import { loadSvgImage, type ChartSnapshot } from './chartCapture';
import { isAtlasTheme } from '../atlasLook';
import { atlasLosChartSize } from './lineOfSightAtlas';
import { fitLosChart, renderLosCard, type LosCardText } from './lineOfSightRender';

/** One end of the path as the dialog shows it. */
export interface LosShareEnd {
  tag: string;
  /** Node name; empty for a point picked on the map. */
  name: string;
  /** Formatted coordinates; left out when the position is hidden. */
  coords: string;
}

/** What the line of sight panel hands over when Share is pressed. */
export interface LosShareInput {
  snap: ChartSnapshot;
  from: string;
  to: string;
  ends: LosShareEnd[];
  card: Omit<LosCardText, 'kicker' | 'title' | 'ends'>;
}

/** A CSS colour as the canvas understands it (`hsl(var(--x))` only resolves in the page). */
export function resolveCssColor(el: HTMLElement, color: string): string {
  const probe = document.createElement('span');
  probe.style.color = color;
  el.appendChild(probe);
  const out = getComputedStyle(probe).color;
  probe.remove();
  return out || color;
}

/**
 * The SVG drawn at the size it gets on the card, so the canvas rasterises
 * the vector chart sharp instead of scaling up the on-screen size.
 */
function svgAtSize(svg: string, w: number, h: number): string {
  try {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const root = doc.documentElement;
    if (root.nodeName.toLowerCase() !== 'svg') return svg;
    root.setAttribute('width', String(Math.round(w)));
    root.setAttribute('height', String(Math.round(h)));
    return new XMLSerializer().serializeToString(root);
  } catch {
    return svg;
  }
}

function endText(end: LosShareEnd, hidePosition: boolean): string {
  if (hidePosition) return end.name;
  return end.name ? `${end.name} (${end.coords})` : end.coords;
}

/** The share dialog's `build` for a line of sight result; null until Share is pressed. */
export function useLosShareBuild(
  input: LosShareInput | null
): (opts: ShareBuildOptions) => Promise<ShareCardResult> {
  const t = useT();
  return useCallback(
    async (opts: ShareBuildOptions): Promise<ShareCardResult> => {
      if (!input) throw new Error('no line of sight result');
      const { snap } = input;
      const at = isAtlasTheme() ? atlasLosChartSize(snap) : fitLosChart(snap);
      const image = await loadSvgImage(svgAtSize(snap.fullSvg, at.w, at.h));
      const text: LosCardText = {
        ...input.card,
        kicker: t('los_title'),
        title: t('los_dialog_description', { from: input.from, to: input.to }),
        at: Date.now(),
        ends: input.ends.map((e) => ({ tag: e.tag, text: endText(e, opts.hidePosition) })),
      };
      const brand = await loadShareBrand();
      const { png } = await renderLosCard(snap, image, text, brand);
      const shareTitle = t('los_hop_title', { from: input.from, to: input.to });
      return {
        png,
        filenameBase: shareFilename('line-of-sight', new Date()),
        alt: shareTitle,
        shareTitle,
      };
    },
    [input, t]
  );
}
