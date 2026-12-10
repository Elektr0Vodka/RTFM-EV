import type { RadioIdentityList, RadioStatFilter } from '../../types';
import { useT } from '../../i18n';
import { useRadioLabel } from '../RadioIdentityPrompt';
import { Select } from '../ui/select';

/** Plan 18: pick whose samples the battery, noise-floor and airtime charts read. */
export function RadioStatPicker({
  list,
  value,
  onChange,
}: {
  list: RadioIdentityList;
  value: RadioStatFilter;
  onChange: (next: RadioStatFilter) => void;
}) {
  const t = useT();
  const radioLabel = useRadioLabel();
  const selected =
    value === null ? '' : 'unassigned' in value ? 'unassigned' : String(value.radioId);
  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      {t('node_radio_picker_label')}
      <Select
        fieldSize="xs"
        value={selected}
        onChange={(e) => {
          const v = e.target.value;
          onChange(
            v === '' ? null : v === 'unassigned' ? { unassigned: true } : { radioId: Number(v) }
          );
        }}
        className="text-foreground h-7 w-auto"
      >
        <option value="">{t('node_radio_picker_current')}</option>
        {list.radios.map((r) => (
          <option key={r.id} value={String(r.id)}>
            {radioLabel(r)}
          </option>
        ))}
        {list.has_unassigned_history && (
          <option value="unassigned">{t('node_radio_picker_unassigned')}</option>
        )}
      </Select>
    </label>
  );
}
