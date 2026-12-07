/**
 * Contact page > Node watch: watch this node, its rules, what it measures now
 * and its open alerts. Passive: checks stored data, never transmits.
 */
import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { api, isAbortError } from '../../api';
import { useT } from '../../i18n';
import type { NodeWatch, NodeWatchRules } from '../../types';
import { emitNodeWatchEvent, subscribeNodeWatchEvents } from '../../utils/nodeWatchEvents';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { OpenEventBadges, statusLines } from './nodeWatchShared';

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Text field contents of the rule editor (empty = not used, for battery). */
interface RuleDraft {
  silent: boolean;
  silentHours: string;
  battery: boolean;
  batteryPct: string;
  batteryVolts: string;
  snr: boolean;
  snrDrop: string;
  snrSamples: string;
}

function toDraft(watch: NodeWatch): RuleDraft {
  const r = watch.rules;
  return {
    silent: r.silent,
    silentHours: String(r.silent_hours ?? watch.silent_hours),
    battery: r.battery,
    batteryPct: r.battery_pct === null ? '' : String(r.battery_pct),
    batteryVolts: r.battery_volts === null ? '' : String(r.battery_volts),
    snr: r.snr,
    snrDrop: String(r.snr_drop_db),
    snrSamples: String(r.snr_min_samples),
  };
}

function optionalNumber(text: string): number | null {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : NaN;
}

/** Rules from the draft, or null when a field does not hold a number. */
export function draftToRules(draft: RuleDraft): NodeWatchRules | null {
  const silentHours = optionalNumber(draft.silentHours);
  const pct = optionalNumber(draft.batteryPct);
  const volts = optionalNumber(draft.batteryVolts);
  const drop = optionalNumber(draft.snrDrop);
  const samples = optionalNumber(draft.snrSamples);
  if ([silentHours, pct, volts, drop, samples].some((v) => Number.isNaN(v))) return null;
  if (silentHours === null || drop === null || samples === null) return null;
  return {
    silent: draft.silent,
    silent_hours: Math.round(silentHours),
    battery: draft.battery,
    battery_pct: pct === null ? null : Math.round(pct),
    battery_volts: volts,
    snr: draft.snr,
    snr_drop_db: drop,
    snr_min_samples: Math.round(samples),
  };
}

export function ContactNodeWatchSection({ publicKey }: { publicKey: string }) {
  const t = useT();
  // undefined = not loaded yet, null = not watched.
  const [watch, setWatch] = useState<NodeWatch | null | undefined>(undefined);
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    (signal?: AbortSignal) =>
      api
        .getNodeWatch(publicKey, signal)
        .then((loaded) => {
          setWatch(loaded);
          setDraft(loaded ? toDraft(loaded) : null);
        })
        .catch((err) => {
          if (!isAbortError(err)) setError(errorMessage(err));
        }),
    [publicKey]
  );

  useEffect(() => {
    setWatch(undefined);
    setError(null);
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  // A raised or cleared alert for this node (or a change in another tab).
  useEffect(
    () =>
      subscribeNodeWatchEvents((payload) => {
        if (payload === null || payload.event.public_key === publicKey) void load();
      }),
    [load, publicKey]
  );

  const run = async (action: () => Promise<NodeWatch | null>) => {
    setBusy(true);
    setError(null);
    try {
      const next = await action();
      setWatch(next);
      setDraft(next ? toDraft(next) : null);
      emitNodeWatchEvent(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!draft) return;
    const rules = draftToRules(draft);
    if (!rules) {
      setError(t('node_watch_invalid_number'));
      return;
    }
    void run(() => api.putNodeWatch(publicKey, rules));
  };

  if (watch === undefined && !error) return null;

  const update = (patch: Partial<RuleDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const fieldId = (name: string) => `node-watch-${name}-${publicKey.slice(0, 12)}`;

  return (
    <div className="space-y-2 border-b border-border px-5 py-3" data-testid="contact-node-watch">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {t('node_watch_title')}
      </p>
      {error && (
        <p className="text-xs text-destructive" role="alert">
          {t('node_watch_failed', { error })}
        </p>
      )}
      {watch === null && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t('node_watch_intro')}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 px-2 text-xs"
            data-testid="node-watch-start"
            disabled={busy}
            onClick={() => void run(() => api.putNodeWatch(publicKey))}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            {t('node_watch_watch')}
          </Button>
        </div>
      )}
      {watch && draft && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            <OpenEventBadges watch={watch} t={t} />
          </div>
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {statusLines(watch, t).map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>

          <div className="space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Checkbox
                id={fieldId('silent')}
                checked={draft.silent}
                onCheckedChange={(checked) => update({ silent: checked === true })}
              />
              <Label htmlFor={fieldId('silent')} className="text-xs">
                {t('node_watch_rule_silent')}
              </Label>
              <Input
                aria-label={t('node_watch_rule_silent')}
                inputMode="numeric"
                className="h-7 w-16 text-xs"
                value={draft.silentHours}
                onChange={(e) => update({ silentHours: e.target.value })}
              />
              <span>{t('node_watch_unit_hours')}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Checkbox
                id={fieldId('battery')}
                checked={draft.battery}
                onCheckedChange={(checked) => update({ battery: checked === true })}
              />
              <Label htmlFor={fieldId('battery')} className="text-xs">
                {t('node_watch_rule_battery')}
              </Label>
              <Input
                aria-label={t('node_watch_rule_battery_pct')}
                inputMode="numeric"
                className="h-7 w-14 text-xs"
                value={draft.batteryPct}
                onChange={(e) => update({ batteryPct: e.target.value })}
              />
              <span>{t('node_watch_unit_pct_or')}</span>
              <Input
                aria-label={t('node_watch_rule_battery_volts')}
                inputMode="decimal"
                className="h-7 w-16 text-xs"
                value={draft.batteryVolts}
                onChange={(e) => update({ batteryVolts: e.target.value })}
              />
              <span>{t('node_watch_unit_volts')}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Checkbox
                id={fieldId('snr')}
                checked={draft.snr}
                disabled={!watch.status.snr_available}
                onCheckedChange={(checked) => update({ snr: checked === true })}
              />
              <Label htmlFor={fieldId('snr')} className="text-xs">
                {t('node_watch_rule_snr')}
              </Label>
              <Input
                aria-label={t('node_watch_rule_snr')}
                inputMode="decimal"
                className="h-7 w-14 text-xs"
                disabled={!watch.status.snr_available}
                value={draft.snrDrop}
                onChange={(e) => update({ snrDrop: e.target.value })}
              />
              <span>{t('node_watch_unit_db_min')}</span>
              <Input
                aria-label={t('node_watch_rule_snr_samples')}
                inputMode="numeric"
                className="h-7 w-16 text-xs"
                disabled={!watch.status.snr_available}
                value={draft.snrSamples}
                onChange={(e) => update({ snrSamples: e.target.value })}
              />
              <span>{t('node_watch_unit_receptions')}</span>
            </div>
            <p className="text-muted-foreground">{t('node_watch_rules_hint')}</p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              className="h-7 px-2 text-xs"
              data-testid="node-watch-save"
              disabled={busy}
              onClick={save}
            >
              {t('node_watch_save')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 px-2 text-xs"
              data-testid="node-watch-stop"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api.deleteNodeWatch(publicKey);
                  return null;
                })
              }
            >
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              {t('node_watch_unwatch')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
