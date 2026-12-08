import { useT } from '../../i18n';

/** A card type this version does not know: kept, saved and exported unchanged. */
export function UnknownCard({ type }: { type: string }) {
  const t = useT();
  return <p className="text-sm text-muted-foreground">{t('dashboards_unknown_card', { type })}</p>;
}
