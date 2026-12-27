import { useT } from '../../../i18n';
import {
  PACKET_LABELS,
  PACKET_LEGEND_KEYS,
  type PacketMarkColors,
} from '../../../utils/packetMarkColors';

const SECTION = 'mb-1 text-tiny font-semibold uppercase tracking-wide text-muted-foreground';
const ROW = 'flex items-center gap-2 py-0.5 text-xs text-muted-foreground';

/** Legend for the live packet visualization: packet-type colours, the SNR arc
 *  gradient, and the witnessed-vs-inferred line-style key. Appended to MapLegend
 *  (as its `extra`) while packet visualization is on. */
export function PacketLegend({
  typeColors,
  signalColors,
}: {
  /** As the map draws them. */
  typeColors: PacketMarkColors;
  /** Colourblind SNR stops (bad / mid / good); today's ramp when unset. */
  signalColors?: { bad: string; mid: string; good: string };
}) {
  const snrGradient = signalColors
    ? `linear-gradient(to right, ${signalColors.bad}, ${signalColors.mid}, ${signalColors.good})`
    : 'linear-gradient(to right, rgb(245,158,11), rgb(59,130,246), rgb(34,197,94))';
  const t = useT();
  return (
    <>
      <div role="group" aria-label={t('packet_types_title')}>
        <div className={SECTION}>{t('packet_types_title')}</div>
        {PACKET_LABELS.map((label) => (
          <div key={label} className={ROW}>
            <span
              aria-hidden
              className="inline-block h-3 w-3 rounded-full"
              style={{ backgroundColor: typeColors[label] }}
            />
            <span>{t(PACKET_LEGEND_KEYS[label])}</span>
          </div>
        ))}
      </div>

      <div role="group" aria-label={t('map_legend_snr')}>
        <div className={SECTION}>{t('map_legend_snr')}</div>
        <div aria-hidden className="h-2 w-full rounded" style={{ background: snrGradient }} />
        <div className="flex justify-between text-micro text-muted-foreground">
          <span>{t('map_legend_snr_low')}</span>
          <span>{t('map_legend_snr_high')}</span>
        </div>
      </div>

      <div role="group" aria-label={t('map_legend_links')}>
        <div className={SECTION}>{t('map_legend_links')}</div>
        <div className={ROW}>
          <span aria-hidden className="inline-block h-0.5 w-6 bg-current" />
          <span>{t('map_legend_witnessed')}</span>
        </div>
        <div className={ROW}>
          <span
            aria-hidden
            className="inline-block h-0 w-6 opacity-50"
            style={{ borderTop: '1px dashed currentColor' }}
          />
          <span>{t('map_legend_inferred')}</span>
        </div>
      </div>
    </>
  );
}
