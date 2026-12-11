// Reach forecast panel, Netherlands only: pick the roof under the site and
// set the site antenna to roof plus a typed mast height. Fetches on click
// only (3D BAG and AHN, see rooftop.ts).

import { useState } from 'react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { useLocale, useT } from '../i18n';
import { formatNumber } from '../utils/localeFormat';
import { AHN_ATTRIBUTION } from '../los/ahn';
import { inNetherlandsBox } from './ahnGrid';
import { BAG3D_CREDIT, pickRooftop, RooftopUnavailableError, type RooftopPick } from './rooftop';
import type { ReachSite } from './studies';

export interface ReachRooftopProps {
  site: ReachSite | null;
  txHeightM: number;
  onHeight: (metres: number) => void;
  /** Tests pass a fake. */
  pick?: typeof pickRooftop;
}

const MAX_MAST_M = 200;

export function ReachRooftop({ site, txHeightM, onHeight, pick = pickRooftop }: ReachRooftopProps) {
  const t = useT();
  const { locale } = useLocale();
  const [result, setResult] = useState<RooftopPick | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'outside' | 'failed' | null>(null);
  const [mast, setMast] = useState('2');
  const siteKey = site ? `${site.lat},${site.lon}` : '';
  const [pickedFor, setPickedFor] = useState(siteKey);
  if (pickedFor !== siteKey) {
    // A new site: the roof belonged to the old one.
    setPickedFor(siteKey);
    setResult(null);
    setError(null);
  }
  if (!site || !inNetherlandsBox(site)) return null;
  const num = (v: number) =>
    formatNumber(locale, v, { maximumFractionDigits: 1, minimumFractionDigits: 0 });
  const mastM = Number(mast);
  const mastValid =
    mast.trim() !== '' && Number.isFinite(mastM) && mastM >= 0 && mastM <= MAX_MAST_M;
  const total = result ? Math.round((result.roofM + (mastValid ? mastM : 0)) * 10) / 10 : null;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await pick({ lat: site.lat, lon: site.lon });
      setResult(r);
      onHeight(Math.round((r.roofM + (mastValid ? mastM : 0)) * 10) / 10);
    } catch (err) {
      console.warn('Rooftop pick failed', err);
      setResult(null);
      setError(err instanceof RooftopUnavailableError ? 'outside' : 'failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-1.5" aria-label={t('reach_roof')} data-testid="reach-rooftop">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold">{t('reach_roof')}</h3>
        <Button size="xs" variant="outline" onClick={run} disabled={busy}>
          {busy ? t('reach_roof_busy') : t('reach_roof_pick')}
        </Button>
      </div>
      {result && (
        <>
          <p className="text-xs" data-testid="reach-roof-result">
            {result.source === null
              ? t('reach_roof_none', { ground: num(result.groundM) })
              : t(result.source === 'bag3d' ? 'reach_roof_bag3d' : 'reach_roof_dsm', {
                  roof: num(result.roofM),
                  ground: num(result.groundM),
                })}
          </p>
          <div className="flex items-end gap-2">
            <label
              htmlFor="reach-mast"
              className="flex flex-col gap-0.5 text-xs text-muted-foreground"
            >
              <span>{t('reach_roof_mast')}</span>
              <Input
                id="reach-mast"
                type="number"
                inputMode="decimal"
                fieldSize="xs"
                min={0}
                max={MAX_MAST_M}
                step="any"
                value={mast}
                aria-invalid={!mastValid}
                onChange={(e) => {
                  setMast(e.target.value);
                  const v = Number(e.target.value);
                  if (
                    e.target.value.trim() !== '' &&
                    Number.isFinite(v) &&
                    v >= 0 &&
                    v <= MAX_MAST_M
                  )
                    onHeight(Math.round((result.roofM + v) * 10) / 10);
                }}
              />
            </label>
            {total !== null && (
              <p className="pb-1 text-xs text-muted-foreground">
                {total === txHeightM
                  ? t('reach_roof_total', { metres: num(total) })
                  : t('reach_roof_overridden')}
              </p>
            )}
          </div>
        </>
      )}
      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error === 'outside' ? t('reach_roof_outside') : t('reach_roof_failed')}
        </p>
      )}
      <p className="text-tiny text-muted-foreground">
        {t('reach_roof_note')} {BAG3D_CREDIT} · {AHN_ATTRIBUTION}
      </p>
    </section>
  );
}
