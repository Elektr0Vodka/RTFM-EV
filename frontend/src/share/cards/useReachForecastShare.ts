import { useCallback } from 'react';
import { useT } from '../../i18n';
import { shareFilename } from '../filename';
import { loadShareBrand } from '../shareBrand';
import type { ShareBuildOptions, ShareCardResult } from '../ShareCardDialog';
import type { ReachCardInput } from './reachForecast';
import { renderReachForecastCard } from './reachForecastRender';

/** The share dialog's `build` for a reach forecast; null until there is a result. */
export function useReachForecastShareBuild(
  input: ReachCardInput | null
): (opts: ShareBuildOptions) => Promise<ShareCardResult> {
  const t = useT();
  return useCallback(
    async (opts: ShareBuildOptions): Promise<ShareCardResult> => {
      if (!input) throw new Error('no reach forecast');
      const brand = await loadShareBrand();
      const { png } = await renderReachForecastCard(
        { ...input, at: Date.now() },
        { kicker: t('reach_title'), hiddenTitle: t('reach_card_hidden_title') },
        brand,
        opts
      );
      const shareTitle = t('reach_title');
      return {
        png,
        filenameBase: shareFilename('reach-forecast', new Date()),
        alt: shareTitle,
        shareTitle,
      };
    },
    [input, t]
  );
}
