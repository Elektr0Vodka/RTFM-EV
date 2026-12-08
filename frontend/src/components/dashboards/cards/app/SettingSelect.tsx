import { useId } from 'react';
import { useT } from '../../../../i18n';
import { CARD_WINDOW_OPTIONS } from './cardWindow';

/** A labelled `<select>` for card settings. */
export function SettingSelect<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V;
  options: { value: V; label: string }[];
  onChange: (value: V) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as V)}
        className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Chart card time window: the dashboard's range (null) or one of its own. */
export function ChartWindowSetting({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const t = useT();
  return (
    <SettingSelect
      label={t('dashboards_app_window_label')}
      value={value ?? ''}
      options={[
        { value: '', label: t('dashboards_app_window_dashboard') },
        ...CARD_WINDOW_OPTIONS.map((r) => ({ value: r.id, label: t(r.labelKey) })),
      ]}
      onChange={(v) => onChange(v === '' ? null : v)}
    />
  );
}
