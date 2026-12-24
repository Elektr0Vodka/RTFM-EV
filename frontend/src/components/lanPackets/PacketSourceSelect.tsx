import { useT } from '../../i18n';
import type { PacketSource } from '../../utils/lanPackets';
import { Select } from '../ui/select';

/** Whose packets the Packets page shows. Always starts at our own radio. */
export function PacketSourceSelect({
  value,
  onChange,
}: {
  value: PacketSource;
  onChange: (source: PacketSource) => void;
}) {
  const t = useT();
  return (
    <Select
      fieldSize="xs"
      value={value}
      onChange={(event) => onChange(event.target.value as PacketSource)}
      aria-label={t('packet_source_label')}
      className="w-auto text-foreground"
    >
      <option value="radio">{t('packet_source_radio')}</option>
      <option value="lan">{t('packet_source_lan')}</option>
      <option value="both">{t('packet_source_both')}</option>
    </Select>
  );
}
