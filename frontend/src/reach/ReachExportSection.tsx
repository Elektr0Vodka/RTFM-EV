// Reach forecast panel: export what the map shows as GeoJSON or KML, copy a
// link with the inputs, copy the inputs as text, or paste inputs copied from
// another RTFM-EV. Everything stays in this browser; the link and the text
// hold the site's position, which the panel says before anything is copied.

import { useState } from 'react';
import { Button } from '../components/ui/button';
import { Textarea } from '../components/ui/textarea';
import { toast } from '../components/ui/sonner';
import { useT } from '../i18n';
import { copyText } from '../utils/clipboard';
import { downloadBlob } from '../utils/download';
import { bandsGeoJson, bandsKml, type ExportLayer, type ExportMeta } from './exportBands';
import { parseReachParamsText, reachLinkFor, reachParamsJson } from './shareParams';
import type { ReachInputs } from './studies';
import type { GridPlan } from './terrainGrid';

export interface ReachExportData {
  plan: GridPlan;
  cats: Uint8Array;
  layers: ExportLayer[];
  meta: ExportMeta;
}

export interface ReachExportSectionProps {
  inputs: ReachInputs;
  /** What the map shows, as categories; null while there is nothing to export. */
  exportData: () => ReachExportData | null;
  canExport: boolean;
  onPaste: (inputs: ReachInputs) => void;
}

function stamp(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export function ReachExportSection({
  inputs,
  exportData,
  canExport,
  onPaste,
}: ReachExportSectionProps) {
  const t = useT();
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const download = (kind: 'geojson' | 'kml') => {
    const data = exportData();
    if (!data) return;
    const name = `reach-forecast-${stamp()}`;
    if (kind === 'geojson') {
      const text = bandsGeoJson(data.plan, data.cats, data.layers, data.meta);
      downloadBlob(new Blob([text], { type: 'application/geo+json' }), `${name}.geojson`);
    } else {
      const text = bandsKml(data.plan, data.cats, data.layers, data.meta);
      downloadBlob(
        new Blob([text], { type: 'application/vnd.google-earth.kml+xml' }),
        `${name}.kml`
      );
    }
  };

  const copy = async (text: string | null, done: string) => {
    if (!text) return;
    try {
      await copyText(text);
      toast.success(done);
    } catch {
      toast.error(t('reach_copy_failed'));
    }
  };

  return (
    <section className="space-y-1.5" aria-label={t('reach_export')} data-testid="reach-export">
      <h3 className="text-xs font-semibold">{t('reach_export')}</h3>
      <div className="flex flex-wrap gap-1">
        <Button
          size="xs"
          variant="outline"
          disabled={!canExport}
          onClick={() => download('geojson')}
        >
          {t('reach_export_geojson')}
        </Button>
        <Button size="xs" variant="outline" disabled={!canExport} onClick={() => download('kml')}>
          {t('reach_export_kml')}
        </Button>
        <Button
          size="xs"
          variant="outline"
          disabled={!inputs.site}
          onClick={() => copy(reachLinkFor(inputs), t('reach_link_copied'))}
        >
          {t('reach_copy_link')}
        </Button>
        <Button
          size="xs"
          variant="outline"
          disabled={!inputs.site}
          onClick={() => copy(reachParamsJson(inputs), t('reach_params_copied'))}
        >
          {t('reach_copy_params')}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          aria-expanded={pasteOpen}
          onClick={() => setPasteOpen((o) => !o)}
        >
          {t('reach_paste_params')}
        </Button>
      </div>
      <p className="text-tiny text-muted-foreground">{t('reach_export_position_note')}</p>
      {pasteOpen && (
        <form
          className="space-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = parseReachParamsText(pasteText);
            if (!parsed) {
              toast.error(t('reach_paste_invalid'));
              return;
            }
            onPaste(parsed);
            setPasteText('');
            setPasteOpen(false);
            toast.success(t('reach_paste_applied'));
          }}
        >
          <Textarea
            fieldSize="xs"
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={t('reach_paste_placeholder')}
            aria-label={t('reach_paste_params')}
          />
          <Button type="submit" size="xs" variant="outline" disabled={!pasteText.trim()}>
            {t('reach_paste_apply')}
          </Button>
        </form>
      )}
    </section>
  );
}
