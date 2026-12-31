import { useT } from '../../i18n';
import { Select } from '../ui/select';

const WEEK_SECONDS = 7 * 86400;

/** How long a block you make yourself lasts. */
export type BlockLasts = 'default' | 'week' | 'keep';

/** The choice as arguments of a block action. */
export function lastsArgs(lasts: BlockLasts): { ttl_seconds?: number; keep?: true } {
  if (lasts === 'week') return { ttl_seconds: WEEK_SECONDS };
  return lasts === 'keep' ? { keep: true } : {};
}

export function BlockLastsSelect({
  value,
  onChange,
  label,
  className = 'w-auto max-w-full',
}: {
  value: BlockLasts;
  onChange: (value: BlockLasts) => void;
  /** Accessible name; a form with one kind of block can say which. */
  label?: string;
  className?: string;
}) {
  const t = useT();
  return (
    <Select
      fieldSize="sm"
      aria-label={label ?? t('spam_lasts_label')}
      className={className}
      value={value}
      onChange={(e) => onChange(e.target.value as BlockLasts)}
    >
      <option value="default">{t('spam_pattern_lasts_default')}</option>
      <option value="week">{t('spam_pattern_lasts_week')}</option>
      <option value="keep">{t('spam_pattern_lasts_keep')}</option>
    </Select>
  );
}
