import type { TFn } from '../../i18n';
import type { ChannelPutBackResult } from '../../types';
import { toast } from '../ui/sonner';

/** After a disconnect: how many channels are on the radio again, and which are not. */
export function toastChannelsPutBack(result: ChannelPutBackResult | null | undefined, t: TFn) {
  if (!result) return;
  if (result.failed.length > 0) {
    const names = result.failed
      .map((item) => `${item.name}: ${t(`channels_put_back_reason_${item.reason}`)}`)
      .join(', ');
    toast.warning(
      t('channels_put_back_partly', { count: result.restored, failed: result.failed.length }),
      { description: `${names}. ${t('channels_put_back_kept')}` }
    );
  } else if (result.restored > 0) {
    toast.success(t('channels_put_back_done', { count: result.restored }));
  }
}
