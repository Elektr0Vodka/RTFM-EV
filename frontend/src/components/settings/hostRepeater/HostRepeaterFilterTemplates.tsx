import { useEffect, useRef, useState } from 'react';
import {
  applyTemplate,
  defaultFilter,
  filterBlock,
  FLOW_DEFAULTS,
  loadTemplateUndo,
  ORDINARY_STOPPED,
  parseFilterTemplate,
  sameFilter,
  SPAM_TEMPLATES,
  storeTemplateUndo,
  templateText,
  type FilterBlock,
  type FilterTemplate,
  type TemplateUndo,
} from '../../../filterTemplates/filterTemplates';
import { useLocale, useT, type TFn } from '../../../i18n';
import type {
  HostRepeaterFlowClass,
  HostRepeaterSettings as Settings,
  HostRepeaterTypeLimits,
} from '../../../types';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { Label } from '../../ui/label';
import { Select } from '../../ui/select';

const FILE = 'file';
const FLOW_CLASSES = Object.keys(FLOW_DEFAULTS) as HostRepeaterFlowClass[];

interface Props {
  draft: Settings;
  /** The settings on the server, to tell a save from a discard. */
  saved: Settings;
  dirty: boolean;
  set: (patch: Partial<Settings>) => void;
}

interface Change {
  label: string;
  from: string;
  to: string;
}

/** What a filter change means, one line per setting that differs. */
function describeChanges(t: TFn, from: FilterBlock, to: FilterBlock): Change[] {
  const none = t('settings_host_repeater_template_none');
  const onOff = (v: boolean) =>
    t(v ? 'settings_host_repeater_template_on' : 'settings_host_repeater_template_off');
  const zeroOff = (v: number) => (v > 0 ? String(v) : onOff(false));
  const list = (v: string[]) => v.join(', ') || none;
  const channels = (v: FilterBlock['filter_channels']) =>
    list(
      v.map((c) =>
        c.hash_only
          ? `${c.name} (${t('settings_host_repeater_channel_hash_only')})`
          : c.name || c.hash
      )
    );
  const rules = (v: FilterBlock['filter_sender_rules']) =>
    list(
      v.map((r) => {
        const mode =
          r.secs > 0
            ? t('settings_host_repeater_filter_rule_throttle', { secs: r.secs })
            : t('settings_host_repeater_filter_rule_block');
        return `${r.pattern} (${r.prob < 100 ? `${mode} ${r.prob}%` : mode})`;
      })
    );
  const limits = (v: HostRepeaterTypeLimits | undefined) => {
    if (!v) return none;
    const hops = t('settings_host_repeater_template_hops', { hops: v.hops_max });
    if (v.rate_limit === 0) return `${hops}, ${t('settings_host_repeater_template_no_rate')}`;
    const rate = t('settings_host_repeater_template_rate', {
      limit: v.rate_limit,
      secs: v.rate_secs,
    });
    const soft =
      v.soft > 0 ? `, ${t('settings_host_repeater_template_soft', { soft: v.soft })}` : '';
    return `${hops}, ${rate}${soft}`;
  };

  const row = (key: string, show: (b: FilterBlock) => string): Change => ({
    label: t(`settings_host_repeater_${key}`),
    from: show(from),
    to: show(to),
  });
  return [
    row('filter_enabled', (b) => onOff(b.filter_enabled)),
    row('filter_dryrun', (b) => onOff(b.filter_dryrun)),
    row('min_hash', (b) => String(b.filter_min_hash_bytes)),
    row('malformed', (b) => onOff(b.filter_malformed)),
    row('filter_advert_hours', (b) => zeroOff(b.filter_advert_hours)),
    row('filter_age', (b) => zeroOff(b.filter_age_minutes)),
    row('filter_snr', (b) => (b.filter_snr_min === null ? onOff(false) : `${b.filter_snr_min}`)),
    row('filter_sender_heading', (b) => rules(b.filter_sender_rules)),
    row('filter_text_heading', (b) => rules(b.filter_text_rules)),
    row('channels_heading', (b) => channels(b.filter_channels)),
    row('filter_paths_heading', (b) => list(b.filter_paths)),
    row('filter_watch_heading', (b) => list(b.filter_watch)),
    row('filter_allow_heading', (b) => list(b.filter_allow.map((a) => a.pattern))),
    row('filter_path_first', (b) =>
      t(`settings_host_repeater_filter_path_first_${b.filter_path_first}`)
    ),
    row('filter_forged_heading', (b) => list(b.filter_forged_hops)),
    row('filter_forged_run', (b) => String(b.filter_forged_run)),
    row('filter_forged_dm', (b) => onOff(b.filter_forged_dm)),
    row('filter_air_gate', (b) => onOff(b.filter_air_gate)),
    row('filter_air_limit', (b) =>
      b.filter_air_limit > 0
        ? `${b.filter_air_limit}`
        : t('settings_host_repeater_filter_air_limit_auto')
    ),
    row('filter_key_heading', (b) =>
      list(
        b.filter_keys.map(
          (r) =>
            `${r.prefix} (${
              r.secs > 0
                ? t('settings_host_repeater_filter_key_every', { secs: r.secs })
                : t('settings_host_repeater_filter_rule_block')
            })`
        )
      )
    ),
    row('filter_flow', (b) => onOff(b.filter_flow)),
    ...FLOW_CLASSES.map((name) =>
      row(`filter_flow_${name}`, (b) => {
        const { burst, secs } = b.filter_flow_classes[name];
        return burst === 0
          ? onOff(false)
          : t('settings_host_repeater_filter_flow_budget', { burst, secs });
      })
    ),
    row('filter_flow_acl', (b) => String(b.filter_flow_acl)),
    row('filter_flow_direct', (b) => onOff(b.filter_flow_direct)),
    row('filter_sweep_targets', (b) => zeroOff(b.filter_sweep_targets)),
    row('filter_sweep_minutes', (b) => String(b.filter_sweep_minutes)),
    row('filter_dead_requests', (b) => zeroOff(b.filter_dead_requests)),
    row('filter_dead_minutes', (b) => String(b.filter_dead_minutes)),
    row('filter_loop_check', (b) => onOff(b.filter_loop_check)),
    row('filter_unscoped_heading', (b) =>
      list(
        Object.entries(b.filter_unscoped_hops).map(
          ([name, hops]) =>
            `${name} (${t('settings_host_repeater_filter_unscoped_from', { hops })})`
        )
      )
    ),
    row('filter_advert_time', (b) => onOff(b.filter_advert_time)),
    row('filter_advert_skew_minutes', (b) => String(b.filter_advert_skew_minutes)),
    row('filter_whitelist_enabled', (b) => onOff(b.filter_whitelist_enabled)),
    row('filter_whitelist_heading', (b) => channels(b.filter_whitelist)),
    row('filter_whitelist_limit', (b) => zeroOff(b.filter_whitelist_limit)),
    row('filter_whitelist_limit_hour', (b) => String(b.filter_whitelist_limit_hour)),
    ...Object.keys(to.filter_types).map((name) => ({
      label: name,
      from: limits(from.filter_types[name]),
      to: limits(to.filter_types[name]),
    })),
  ].filter((c) => c.from !== c.to);
}

function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('unreadable'));
    reader.readAsText(file);
  });
}

/**
 * Filter templates: pick one (or load a toolbox template file), read what it changes,
 * put it in the form. Nothing is in use until the operator saves. Undo puts the filter
 * back as it was before the template, also after a save and a reload.
 */
export function HostRepeaterFilterTemplates({ draft, saved, dirty, set }: Props) {
  const t = useT();
  const { locale } = useLocale();
  const fileRef = useRef<HTMLInputElement>(null);
  const [choice, setChoice] = useState('');
  const [loaded, setLoaded] = useState<FilterTemplate | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [dryRun, setDryRun] = useState(true);
  // `pending`: applied to the form, not saved yet. `stored`: the last saved one.
  const [pending, setPending] = useState<TemplateUndo | null>(null);
  const [stored, setStored] = useState<TemplateUndo | null>(loadTemplateUndo);

  useEffect(() => {
    if (!pending || dirty) return;
    // The form is clean again: saved, unless the filter is back as it was.
    if (!sameFilter(filterBlock(saved), pending.before)) {
      storeTemplateUndo(pending);
      setStored(pending);
    }
    setPending(null);
  }, [pending, dirty, saved]);

  const current = filterBlock(draft);
  const template =
    choice === FILE ? loaded : (SPAM_TEMPLATES.find((item) => item.id === choice) ?? null);
  const next = template ? applyTemplate(template, current, dryRun) : null;
  const changes = next ? describeChanges(t, current, next) : [];
  const undo = pending ?? stored;
  const canUndo = undo !== null && !sameFilter(current, undo.before);

  const apply = () => {
    if (!template || !next) return;
    set(next);
    setPending({ name: template.name, before: current });
    setChoice('');
  };

  const defaults = defaultFilter(current);
  const reset = () => {
    set(defaults);
    setPending({ name: t('settings_host_repeater_filter_reset_name'), before: current });
    setChoice('');
  };

  const revert = () => {
    if (!undo) return;
    // A private channel removed since has lost its key, and cannot be watched without.
    const watch = undo.before.filter_watch.filter(
      (name) => name.startsWith('#') || name in draft.filter_watch_keys
    );
    set({ ...undo.before, filter_watch: watch });
    setPending(null);
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    const result = await readText(file).then(parseFilterTemplate, () => ({
      template: null,
      problems: ['JSON'],
    }));
    setProblems(result.problems);
    setLoaded(result.template);
    setChoice(result.template ? FILE : '');
    setDryRun(true);
  };

  // The locale's decimal sign; the toolbox texts exist in the same three languages.
  const share = (id: string) => {
    const [low, high] = ORDINARY_STOPPED[id];
    const shown = [...new Set([low, high])].map((n) => n.toLocaleString(locale));
    return shown.join('-');
  };

  return (
    <div className="space-y-3 rounded border border-input p-3">
      <div>
        <p className="text-sm font-medium">{t('settings_host_repeater_template_heading')}</p>
        <p className="text-xs text-muted-foreground">{t('settings_host_repeater_template_desc')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          className="w-full sm:w-auto"
          aria-label={t('settings_host_repeater_template_heading')}
          value={choice}
          onChange={(e) => {
            setChoice(e.target.value);
            setProblems([]);
            setDryRun(true);
          }}
        >
          <option value="">{t('settings_host_repeater_template_choose')}</option>
          {SPAM_TEMPLATES.map((item) => (
            <option key={item.id} value={item.id}>
              {templateText(item.name, locale)}
            </option>
          ))}
          {loaded && <option value={FILE}>{templateText(loaded.name, locale)}</option>}
        </Select>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          aria-label={t('settings_host_repeater_template_load')}
          onChange={(e) => {
            void pickFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
          {t('settings_host_repeater_template_load')}
        </Button>
      </div>
      {problems.length > 0 && (
        <p className="text-sm text-destructive" role="alert">
          {t('settings_host_repeater_template_bad_file', { fields: problems.join(', ') })}
        </p>
      )}

      {template && (
        <div className="space-y-3">
          <p className="text-sm">{templateText(template.description, locale)}</p>
          {choice !== FILE && template.id in ORDINARY_STOPPED && (
            <p className="text-xs text-warning-text">
              {t('settings_host_repeater_template_ordinary', { share: share(template.id) })}
              {template.settings.loopCheck && ` ${t('settings_host_repeater_template_loop')}`}
            </p>
          )}
          {template.unsupported.length > 0 && (
            <p className="text-xs text-warning-text">
              {t('settings_host_repeater_template_unsupported', {
                list: template.unsupported.join(', '),
              })}
            </p>
          )}
          <div className="flex items-start gap-2">
            <Checkbox
              id="hr-template-dryrun"
              className="mt-0.5"
              checked={dryRun}
              onCheckedChange={(c) => setDryRun(c === true)}
            />
            <div className="flex-1">
              <Label htmlFor="hr-template-dryrun">
                {t('settings_host_repeater_template_dryrun')}
              </Label>
              <p className="text-xs text-muted-foreground">
                {t('settings_host_repeater_template_dryrun_desc')}
              </p>
            </div>
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium">{t('settings_host_repeater_template_changes')}</p>
            {changes.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t('settings_host_repeater_template_no_changes')}
              </p>
            ) : (
              <ul
                className="space-y-1 text-xs"
                aria-label={t('settings_host_repeater_template_changes')}
              >
                {changes.map((c) => (
                  <li key={c.label} className="break-words">
                    <span className="font-medium">{c.label}:</span>{' '}
                    {t('settings_host_repeater_template_change', { from: c.from, to: c.to })}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">
              {t('settings_host_repeater_template_kept')}
            </p>
          </div>
          <Button type="button" disabled={changes.length === 0} onClick={apply}>
            {t('settings_host_repeater_template_apply')}
          </Button>
        </div>
      )}

      {!template && !sameFilter(current, defaults) && (
        <div className="space-y-1">
          <Button type="button" variant="outline" onClick={reset}>
            {t('settings_host_repeater_filter_reset')}
          </Button>
          <p className="text-xs text-muted-foreground">
            {t('settings_host_repeater_filter_reset_desc')}
          </p>
        </div>
      )}

      {canUndo && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground" role="status">
            {t(
              pending
                ? 'settings_host_repeater_template_applied'
                : 'settings_host_repeater_template_undo_desc',
              { name: templateText(undo.name, locale) }
            )}
          </p>
          <Button type="button" variant="outline" onClick={revert}>
            {t('settings_host_repeater_template_undo')}
          </Button>
        </div>
      )}
    </div>
  );
}
