import { useT } from '../../../../i18n';
import { Loading } from '../../../ui/loading';

export function CardLoading() {
  return <Loading />;
}

export function CardError() {
  const t = useT();
  return <p className="text-sm text-destructive">{t('dashboards_card_error')}</p>;
}

/** A muted one-line message; `text` defaults to "No data yet". */
export function CardEmpty({ text }: { text?: string }) {
  const t = useT();
  return <p className="text-sm text-muted-foreground">{text ?? t('dashboards_card_no_data')}</p>;
}
