import { useT } from '../../i18n';
import {
  DEFAULT_PERFORMANCE,
  isDefaultPerformance,
  maxWorkers,
  resolveWorkers,
  type FinderEngineKind,
  type FinderGpuUse,
  type FinderIntensity,
  type FinderPerformance,
} from '../../lib/finderPerformance';
import { Button } from '../ui/button';
import { SegmentedControl } from '../ui/segmented';
import { Select } from '../ui/select';

/**
 * Channel Finder performance: GPU use, GPU intensity and the CPU worker count.
 * GPU use and workers are locked while the finder searches; the intensity is
 * read per packet, so a change applies from the next packet.
 */
export function FinderPerformancePanel({
  settings,
  onChange,
  running,
  gpuAvailable,
  engine,
  cores,
}: {
  settings: FinderPerformance;
  onChange: (next: FinderPerformance) => void;
  running: boolean;
  /** WebGPU present in this browser (null while unknown). */
  gpuAvailable: boolean | null;
  /** The engine the next search uses, null when neither can run. */
  engine: FinderEngineKind | null;
  cores: number;
}) {
  const t = useT();
  const autoWorkers = resolveWorkers('auto', cores);
  const workerOptions = Array.from({ length: maxWorkers(cores) }, (_, i) => i + 1);

  const engineText =
    engine === 'gpu'
      ? t('cracker_perf_engine_gpu')
      : engine === 'workers'
        ? t('cracker_perf_engine_workers', {
            count: resolveWorkers(settings.workers, cores),
          })
        : t('cracker_perf_engine_none');

  return (
    <div
      className="rounded border border-border bg-muted/40 p-3 space-y-3 text-sm"
      data-testid="finder-performance"
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-28 text-muted-foreground">{t('cracker_perf_gpu')}</span>
          <SegmentedControl<FinderGpuUse>
            aria-label={t('cracker_perf_gpu')}
            value={settings.gpu}
            disabled={running}
            onValueChange={(gpu) => onChange({ ...settings, gpu })}
            options={[
              { value: 'auto', label: t('cracker_perf_gpu_auto') },
              { value: 'off', label: t('cracker_perf_gpu_off') },
            ]}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {t('cracker_perf_gpu_help')}
          {gpuAvailable === false && ` ${t('cracker_perf_gpu_missing')}`}
        </p>
      </div>

      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-28 text-muted-foreground">{t('cracker_perf_intensity')}</span>
          <SegmentedControl<FinderIntensity>
            aria-label={t('cracker_perf_intensity')}
            value={settings.intensity}
            onValueChange={(intensity) => onChange({ ...settings, intensity })}
            options={[
              { value: 'light', label: t('cracker_perf_intensity_light') },
              { value: 'normal', label: t('cracker_perf_intensity_normal') },
              { value: 'turbo', label: t('cracker_perf_intensity_turbo') },
            ]}
          />
        </div>
        <p className="text-xs text-muted-foreground">{t('cracker_perf_intensity_help')}</p>
      </div>

      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="cracker-perf-workers" className="w-28 text-muted-foreground">
            {t('cracker_perf_workers')}
          </label>
          <Select
            id="cracker-perf-workers"
            fieldSize="xs"
            value={settings.workers === 'auto' ? 'auto' : String(settings.workers)}
            disabled={running}
            onChange={(e) =>
              onChange({
                ...settings,
                workers: e.target.value === 'auto' ? 'auto' : Number(e.target.value),
              })
            }
            className="bg-muted h-7 w-auto"
          >
            <option value="auto">{t('cracker_perf_workers_auto', { count: autoWorkers })}</option>
            {workerOptions.map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </Select>
        </div>
        <p className="text-xs text-muted-foreground">
          {t('cracker_perf_workers_help', { cores })}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-muted-foreground" data-testid="finder-performance-engine">
          {t('cracker_perf_engine_label')} {engineText}
        </span>
        <Button
          variant="outline"
          size="2xs"
          type="button"
          disabled={running || isDefaultPerformance(settings)}
          onClick={() => onChange({ ...DEFAULT_PERFORMANCE })}
        >
          {t('cracker_perf_reset')}
        </Button>
      </div>
      {running && <p className="text-xs text-muted-foreground">{t('cracker_perf_running_note')}</p>}
    </div>
  );
}
