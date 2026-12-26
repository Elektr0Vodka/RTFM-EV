import { useState } from 'react';

import { useT } from '../i18n';
import { api } from '../api';
import {
  addSharedChannel,
  findNameClash,
  HASHTAG_KEY_MISMATCH,
  keyFingerprint,
  type ChannelShare,
} from '../utils/channelShare';
import { Button } from './ui/button';
import { useConfirm } from './ui/confirm-dialog';
import { toast } from './ui/sonner';

/**
 * A channel share link inside a message: the channel name and an "Add channel"
 * button that asks first. The key is not shown. The new channel reaches the
 * sidebar through the server's "channel" event.
 *
 * When the user already has a channel of that name with another key, the
 * question says so. The question also shows the start of the key, to compare
 * with the person who shared it.
 */
export function ChannelLinkToken({ share }: { share: ChannelShare }) {
  const t = useT();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);

  const handleAdd = async () => {
    // Read fresh: the list in the page may be older than the channels there are.
    let channels: Awaited<ReturnType<typeof api.getChannels>>;
    try {
      channels = await api.getChannels();
    } catch (err) {
      // Without the list the question could not say what the user already has.
      toast.error(t('channel_link_check_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
      return;
    }
    const same = channels.find((c) => c.key.toUpperCase() === share.key);
    if (same) {
      toast.success(t('channel_link_exists', { name: same.name }));
      return;
    }
    const clash = findNameClash(share, channels);
    const question = `${
      share.regionScope
        ? t('channel_link_confirm_region', { name: share.name, region: share.regionScope })
        : t('channel_link_confirm', { name: share.name })
    } ${t('channel_link_fingerprint', { fingerprint: keyFingerprint(share.key) })}`;
    const ok = await confirm({
      title: t(clash ? 'channel_link_confirm_title_clash' : 'channel_link_confirm_title'),
      description: clash
        ? `${t('channel_link_confirm_clash', { name: clash.name })} ${question}`
        : question,
      confirmLabel: t('channel_link_add'),
      destructive: clash !== null,
    });
    if (!ok) return;
    setAdding(true);
    try {
      // The question above named a clash when there is one, and the user said yes.
      const { channel, added } = await addSharedChannel(share, { allowNameClash: true });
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
