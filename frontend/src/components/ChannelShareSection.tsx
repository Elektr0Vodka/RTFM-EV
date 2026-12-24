import { useState } from 'react';
import { Copy, Download, QrCode } from 'lucide-react';

import { useT } from '../i18n';
import type { Channel } from '../types';
import { buildChannelShareLink, channelShareName } from '../utils/channelShare';
import { copyText } from '../utils/clipboard';
import { qrSvgDataUrl, renderQrPng } from '../utils/communityQr';
import { downloadBlob } from '../utils/download';
import { isPublicChannelKey } from '../utils/publicChannel';
import { Button } from './ui/button';
import { toast } from './ui/sonner';

/**
 * QR code and link for one channel. Both are built in the browser; the channel
 * key goes nowhere else and nothing is transmitted. A private channel's code
 * stays hidden until asked for, like its key in the pane header.
 */
export function ChannelShareSection({ channel }: { channel: Channel }) {
  const t = useT();
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  const name = channelShareName(channel);
  const link = buildChannelShareLink(channel);
  const visible =
    channel.is_hashtag || isPublicChannelKey(channel.key) || revealedKey === channel.key;

  const handleCopy = () => {
    copyText(link).then(
      () => toast.success(t('channel_share_link_copied')),
      () => toast.error(t('channel_share_copy_failed'))
    );
  };

  const handleSave = () => {
    const safe = name.replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '') || 'channel';
    renderQrPng(link).then(
      (blob) => downloadBlob(blob, `${safe}-qr.png`),
      () => toast.error(t('channel_share_save_failed'))
    );
  };

  return (
    <div className="px-5 py-3 border-b border-border">
      <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-2">
        {t('channel_share_title')}
      </h3>
      <div className="flex flex-wrap gap-3">
        {visible ? (
          <img
            src={qrSvgDataUrl(link)}
            alt={t('channel_share_qr_alt', { name })}
            className="h-32 w-32 shrink-0 rounded-md"
          />
        ) : (
          <Button
            type="button"
            variant="outline"
            className="h-32 w-32 shrink-0 flex-col gap-2 whitespace-normal border-dashed text-xs text-muted-foreground"
            onClick={() => setRevealedKey(channel.key)}
          >
            <QrCode className="h-8 w-8" aria-hidden="true" />
            {t('channel_share_show_qr')}
          </Button>
        )}
        <div className="min-w-[11rem] flex-1 space-y-2">
          <p className="text-sm">{t('channel_share_scan', { name })}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleCopy}>
              <Copy className="h-4 w-4 mr-1.5" aria-hidden="true" />
              {t('channel_share_copy')}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={handleSave}>
              <Download className="h-4 w-4 mr-1.5" aria-hidden="true" />
              {t('channel_share_save_qr')}
            </Button>
          </div>
          {visible && <p className="truncate font-mono text-xs text-muted-foreground">{link}</p>}
          <p className="text-xs text-muted-foreground">{t('channel_share_warning')}</p>
        </div>
      </div>
    </div>
  );
}
