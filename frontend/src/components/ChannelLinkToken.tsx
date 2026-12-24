import { useState } from 'react';

import { useT } from '../i18n';
import { addSharedChannel, HASHTAG_KEY_MISMATCH, type ChannelShare } from '../utils/channelShare';
import { Button } from './ui/button';
import { useConfirm } from './ui/confirm-dialog';
import { toast } from './ui/sonner';

/**
 * A channel share link inside a message: the channel name and an "Add channel"
 * button that asks first. The key is not shown. The new channel reaches the
 * sidebar through the server's "channel" event.
 */
export function ChannelLinkToken({ share }: { share: ChannelShare }) {
  const t = useT();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);

  const handleAdd = async () => {
    const ok = await confirm({
      title: t('channel_link_confirm_title'),
      description: share.regionScope
        ? t('channel_link_confirm_region', { name: share.name, region: share.regionScope })
        : t('channel_link_confirm', { name: share.name }),
      confirmLabel: t('channel_link_add'),
    });
    if (!ok) return;
    setAdding(true);
    try {
      const { channel, added } = await addSharedChannel(share);
      toast.success(
        added
          ? t('channel_link_added', { name: channel.name })
          : t('channel_link_exists', { name: channel.name })
      );
    } catch (err) {
      const mismatch = err instanceof Error && err.message === HASHTAG_KEY_MISMATCH;
      toast.error(t('channel_link_failed'), {
        description: mismatch
          ? t('channel_link_key_mismatch')
          : err instanceof Error
            ? err.message
            : undefined,
      });
    } finally {
      setAdding(false);
    }
  };

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-1.5 py-0.5 align-baseline text-compact"
      data-testid="channel-link"
    >
      <span className="font-medium">{share.name}</span>
      <span className="text-muted-foreground">{t('channel_link_chip')}</span>
      <Button
        type="button"
        variant="outline"
        size="2xs"
        disabled={adding}
        onClick={() => void handleAdd()}
      >
        {t('channel_link_add')}
      </Button>
    </span>
  );
}
